// Database connection + migration for the Contractor Intelligence Engine.
// Uses Node's built-in SQLite (node:sqlite, Node >= 22.5) so the engine runs
// with zero external dependencies and no install step.

import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = join(__dirname, 'schema.sql');

// Default DB lives at <project>/data/cie.db. Override with CIE_DB_PATH.
const DEFAULT_DB_PATH = resolve(__dirname, '..', '..', 'data', 'cie.db');

let _db = null;

/**
 * Open (and lazily migrate) the shared database connection.
 * @param {string} [dbPath]
 * @returns {DatabaseSync}
 */
export function getDb(dbPath = process.env.CIE_DB_PATH || DEFAULT_DB_PATH) {
  if (_db) return _db;

  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  const schema = readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schema);
  _db = db;
  return _db;
}

/** Close the shared connection (mostly for tests). */
export function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
  }
}

/**
 * Run a function inside a transaction. Rolls back on throw.
 * node:sqlite has no transaction helper, so we drive it manually.
 */
export function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
