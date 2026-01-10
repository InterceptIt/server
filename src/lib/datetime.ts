/**
 * DateTime utilities for ClickHouse compatibility
 * 
 * ClickHouse DateTime64(9) expects format: 'YYYY-MM-DD HH:MM:SS.sssssssss'
 * JavaScript's toISOString() produces: '2024-01-01T00:00:00.000Z'
 * 
 * This module provides conversion functions to ensure compatibility.
 */

/**
 * Convert a Date or ISO string to ClickHouse DateTime64(9) format
 * @param date - Date object or ISO string
 * @returns ClickHouse-compatible datetime string
 */
export function toClickHouseDateTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hours = String(d.getUTCHours()).padStart(2, '0');
  const minutes = String(d.getUTCMinutes()).padStart(2, '0');
  const seconds = String(d.getUTCSeconds()).padStart(2, '0');
  // Pad milliseconds to 9 digits for nanosecond precision
  const ms = String(d.getUTCMilliseconds()).padStart(3, '0');
  const nanos = ms + '000000'; // Convert ms to ns (add 6 zeros)
  
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}.${nanos}`;
}

/**
 * Get the current time in ClickHouse DateTime64(9) format
 * @returns ClickHouse-compatible datetime string
 */
export function nowClickHouse(): string {
  return toClickHouseDateTime(new Date());
}












