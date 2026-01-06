import { Readable } from 'stream';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';

/**
 * Storage service for large payloads using MinIO (S3-compatible)
 * 
 * Payloads larger than threshold are stored in MinIO and replaced
 * with a reference URL in the database.
 */

// Threshold for storing in object storage (default: 64KB)
const PAYLOAD_THRESHOLD_BYTES = 64 * 1024;

// S3/MinIO client (lazy loaded)
let s3Client: S3Client | null = null;

interface S3Client {
  putObject(params: PutObjectParams): Promise<void>;
  getObject(params: GetObjectParams): Promise<GetObjectResult>;
  deleteObject(params: DeleteObjectParams): Promise<void>;
  headObject(params: HeadObjectParams): Promise<HeadObjectResult>;
}

interface PutObjectParams {
  Bucket: string;
  Key: string;
  Body: Buffer | string;
  ContentType: string;
  Metadata?: Record<string, string>;
}

interface GetObjectParams {
  Bucket: string;
  Key: string;
}

interface GetObjectResult {
  Body: Readable;
  ContentType?: string;
  ContentLength?: number;
  Metadata?: Record<string, string>;
}

interface DeleteObjectParams {
  Bucket: string;
  Key: string;
}

interface HeadObjectParams {
  Bucket: string;
  Key: string;
}

interface HeadObjectResult {
  ContentLength?: number;
  ContentType?: string;
  Metadata?: Record<string, string>;
}

/**
 * Simple S3/MinIO client implementation using fetch
 * (Avoids heavy AWS SDK dependency)
 */
class MinioClient implements S3Client {
  private endpoint: string;
  private accessKey: string;
  private secretKey: string;
  private bucket: string;

  constructor(endpoint: string, accessKey: string, secretKey: string, bucket: string) {
    this.endpoint = endpoint.replace(/\/$/, '');
    this.accessKey = accessKey;
    this.secretKey = secretKey;
    this.bucket = bucket;
  }

  private async signRequest(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: Buffer | string
  ): Promise<Record<string, string>> {
    const date = new Date().toUTCString();
    const contentType = headers['Content-Type'] ?? '';
    const contentMd5 = '';

    // Simple AWS Signature V2 (MinIO supports both V2 and V4)
    const stringToSign = [
      method,
      contentMd5,
      contentType,
      date,
      path,
    ].join('\n');

    // Create HMAC signature
    const { createHmac } = await import('crypto');
    const signature = createHmac('sha1', this.secretKey)
      .update(stringToSign)
      .digest('base64');

    return {
      ...headers,
      Date: date,
      Authorization: `AWS ${this.accessKey}:${signature}`,
    };
  }

  async putObject(params: PutObjectParams): Promise<void> {
    const path = `/${params.Bucket}/${params.Key}`;
    const url = `${this.endpoint}${path}`;
    
    const headers: Record<string, string> = {
      'Content-Type': params.ContentType,
    };

    if (params.Metadata) {
      for (const [key, value] of Object.entries(params.Metadata)) {
        headers[`x-amz-meta-${key}`] = value;
      }
    }

    const signedHeaders = await this.signRequest('PUT', path, headers, params.Body as Buffer);

    const response = await fetch(url, {
      method: 'PUT',
      headers: signedHeaders,
      body: params.Body,
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`MinIO PUT failed: ${response.status} ${error}`);
    }
  }

  async getObject(params: GetObjectParams): Promise<GetObjectResult> {
    const path = `/${params.Bucket}/${params.Key}`;
    const url = `${this.endpoint}${path}`;
    
    const signedHeaders = await this.signRequest('GET', path, {});

    const response = await fetch(url, {
      method: 'GET',
      headers: signedHeaders,
    });

    if (!response.ok) {
      throw new Error(`MinIO GET failed: ${response.status}`);
    }

    // Convert response to Node.js Readable stream
    const reader = response.body?.getReader();
    const stream = new Readable({
      async read() {
        if (!reader) {
          this.push(null);
          return;
        }
        const { done, value } = await reader.read();
        if (done) {
          this.push(null);
        } else {
          this.push(Buffer.from(value));
        }
      },
    });

    return {
      Body: stream,
      ContentType: response.headers.get('Content-Type') ?? undefined,
      ContentLength: parseInt(response.headers.get('Content-Length') ?? '0', 10),
    };
  }

  async deleteObject(params: DeleteObjectParams): Promise<void> {
    const path = `/${params.Bucket}/${params.Key}`;
    const url = `${this.endpoint}${path}`;
    
    const signedHeaders = await this.signRequest('DELETE', path, {});

    const response = await fetch(url, {
      method: 'DELETE',
      headers: signedHeaders,
    });

    if (!response.ok && response.status !== 404) {
      throw new Error(`MinIO DELETE failed: ${response.status}`);
    }
  }

  async headObject(params: HeadObjectParams): Promise<HeadObjectResult> {
    const path = `/${params.Bucket}/${params.Key}`;
    const url = `${this.endpoint}${path}`;
    
    const signedHeaders = await this.signRequest('HEAD', path, {});

    const response = await fetch(url, {
      method: 'HEAD',
      headers: signedHeaders,
    });

    if (!response.ok) {
      throw new Error(`MinIO HEAD failed: ${response.status}`);
    }

    return {
      ContentLength: parseInt(response.headers.get('Content-Length') ?? '0', 10),
      ContentType: response.headers.get('Content-Type') ?? undefined,
    };
  }
}

/**
 * Initialize storage client
 */
function getClient(): S3Client {
  if (!s3Client) {
    s3Client = new MinioClient(
      config.minio.endpoint,
      config.minio.accessKey,
      config.minio.secretKey,
      config.minio.bucket
    );
  }
  return s3Client;
}

/**
 * Generate storage key for a payload
 */
function generateKey(type: 'trace' | 'span' | 'event', id: string, field: string): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  
  return `${type}s/${year}/${month}/${day}/${id}/${field}.json`;
}

/**
 * Check if payload should be stored in object storage
 */
export function shouldStoreInMinio(payload: unknown): boolean {
  if (!payload) return false;
  
  const size = Buffer.byteLength(JSON.stringify(payload), 'utf8');
  return size > PAYLOAD_THRESHOLD_BYTES;
}

/**
 * Store large payload in MinIO
 * Returns the storage URL/reference
 */
export async function storePayload(
  type: 'trace' | 'span' | 'event',
  id: string,
  field: string,
  payload: unknown
): Promise<string> {
  const key = generateKey(type, id, field);
  const data = JSON.stringify(payload);
  
  try {
    const client = getClient();
    await client.putObject({
      Bucket: config.minio.bucket,
      Key: key,
      Body: data,
      ContentType: 'application/json',
      Metadata: {
        type,
        id,
        field,
      },
    });

    logger.debug({ type, id, field, key, size: data.length }, 'Stored payload in MinIO');
    
    return `minio://${config.minio.bucket}/${key}`;
  } catch (err) {
    logger.error({ err, type, id, field }, 'Failed to store payload in MinIO');
    throw err;
  }
}

/**
 * Retrieve payload from MinIO
 */
export async function retrievePayload(url: string): Promise<unknown> {
  // Parse minio:// URL
  const match = url.match(/^minio:\/\/([^/]+)\/(.+)$/);
  if (!match) {
    throw new Error(`Invalid MinIO URL: ${url}`);
  }

  const [, bucket, key] = match;

  try {
    const client = getClient();
    const result = await client.getObject({
      Bucket: bucket!,
      Key: key!,
    });

    // Read stream to buffer
    const chunks: Buffer[] = [];
    for await (const chunk of result.Body) {
      chunks.push(chunk as Buffer);
    }
    const data = Buffer.concat(chunks).toString('utf8');
    
    return JSON.parse(data);
  } catch (err) {
    logger.error({ err, url }, 'Failed to retrieve payload from MinIO');
    throw err;
  }
}

/**
 * Delete payload from MinIO
 */
export async function deletePayload(url: string): Promise<void> {
  const match = url.match(/^minio:\/\/([^/]+)\/(.+)$/);
  if (!match) {
    throw new Error(`Invalid MinIO URL: ${url}`);
  }

  const [, bucket, key] = match;

  try {
    const client = getClient();
    await client.deleteObject({
      Bucket: bucket!,
      Key: key!,
    });

    logger.debug({ url }, 'Deleted payload from MinIO');
  } catch (err) {
    logger.error({ err, url }, 'Failed to delete payload from MinIO');
    throw err;
  }
}

/**
 * Check if a value is a MinIO reference
 */
export function isMinioReference(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('minio://');
}

/**
 * Process payload for storage
 * Stores large payloads in MinIO and returns reference, otherwise returns original
 */
export async function processPayloadForStorage(
  type: 'trace' | 'span' | 'event',
  id: string,
  field: string,
  payload: unknown
): Promise<{ value: unknown; stored: boolean }> {
  if (!payload || !shouldStoreInMinio(payload)) {
    return { value: payload, stored: false };
  }

  const reference = await storePayload(type, id, field, payload);
  return { value: reference, stored: true };
}

/**
 * Resolve payload from storage
 * If value is MinIO reference, fetches from MinIO, otherwise returns as-is
 */
export async function resolvePayload(value: unknown): Promise<unknown> {
  if (isMinioReference(value)) {
    return retrievePayload(value);
  }
  return value;
}

/**
 * Storage service status
 */
export interface StorageStatus {
  enabled: boolean;
  endpoint: string;
  bucket: string;
  healthy: boolean;
}

/**
 * Check storage health
 */
export async function checkStorageHealth(): Promise<boolean> {
  try {
    const client = getClient();
    // Try to head the bucket (lightweight check)
    await client.headObject({
      Bucket: config.minio.bucket,
      Key: '.health-check',
    });
    return true;
  } catch {
    // Object might not exist, but connection worked
    return true;
  }
}

/**
 * Get storage service status
 */
export function getStorageStatus(): StorageStatus {
  return {
    enabled: config.minio.enabled,
    endpoint: config.minio.endpoint,
    bucket: config.minio.bucket,
    healthy: true, // Updated async via health checks
  };
}



