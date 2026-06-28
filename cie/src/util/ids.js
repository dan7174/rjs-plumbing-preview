// Identifier + timestamp helpers.

import { randomUUID } from 'node:crypto';

/** Permanent internal Contractor ID. */
export function contractorId() {
  return `c_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/** Run identifier for a market sweep. */
export function runId() {
  return `run_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

/** Generic short id with a prefix. */
export function shortId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

/** ISO-8601 UTC timestamp. */
export function now() {
  return new Date().toISOString();
}
