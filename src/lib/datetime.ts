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

/**
 * Parse a ClickHouse datetime string as UTC.
 * ClickHouse returns "YYYY-MM-DD HH:MM:SS.sss..." with no timezone; we store UTC.
 * JavaScript's new Date("...") parses that as local time, which breaks "Started X ago" and duration.
 * @param str - Value from ClickHouse (e.g. "2025-02-05 12:00:00.123000000")
 * @returns Date interpreted as UTC
 */
export function fromClickHouseDateTime(str: string): Date {
  if (!str || typeof str !== 'string') return new Date(NaN);
  const s = str.trim();
  // Already has Z or timezone offset → use as-is
  if (s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s)) return new Date(s);
  // "YYYY-MM-DD HH:MM:SS..." → treat as UTC
  const iso = s.replace(' ', 'T') + 'Z';
  return new Date(iso);
}












