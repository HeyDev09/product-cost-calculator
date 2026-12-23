// Database layer: opens a SQLite database (using sql.js, SQLite compiled to WebAssembly),
// creates the tables, and offers small helper functions to run SQL.
import fs from "node:fs";
import path from "node:path";
import initSqlJs, { Database, SqlValue } from "sql.js";
import { seedDatabase } from "./seed";

let db: Database | null = null;
let dbFilePath: string | null = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS parts (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('assembly', 'purchased')),
  material_cost  REAL NOT NULL DEFAULT 0 CHECK (material_cost >= 0),
  labour_minutes REAL NOT NULL DEFAULT 0 CHECK (labour_minutes >= 0),
  selling_price  REAL CHECK (selling_price IS NULL OR selling_price >= 0)
);

CREATE TABLE IF NOT EXISTS bom_items (
  parent_id TEXT NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
  child_id  TEXT NOT NULL REFERENCES parts(id),
  quantity  REAL NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (parent_id, child_id),
  CHECK (parent_id <> child_id)
);

CREATE TABLE IF NOT EXISTS settings (
  id                   INTEGER PRIMARY KEY CHECK (id = 1),
  labour_rate_per_hour REAL NOT NULL CHECK (labour_rate_per_hour >= 0),
  overhead_pct         REAL NOT NULL CHECK (overhead_pct >= 0)
);

CREATE INDEX IF NOT EXISTS idx_bom_parent ON bom_items(parent_id);
CREATE INDEX IF NOT EXISTS idx_bom_child  ON bom_items(child_id);
`;

/**
 * Opens the database. If `filePath` is given and the file exists, it is loaded;
 * otherwise a new database is created and filled with sample data.
 * Pass `null` to use a throw-away in-memory database (used by the tests).
 */
export async function initDb(filePath: string | null): Promise<Database> {
  const SQL = await initSqlJs();
  dbFilePath = filePath;

  if (filePath && fs.existsSync(filePath)) {
    db = new SQL.Database(fs.readFileSync(filePath));
  } else {
    db = new SQL.Database();
    db.exec(SCHEMA);
    seedDatabase();
    saveDb();
  }
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
}

export function getDb(): Database {
  if (!db) throw new Error("Database not initialised. Call initDb() first.");
  return db;
}

/** Writes the in-memory database to disk (sql.js keeps everything in memory). */
export function saveDb(): void {
  if (!db || !dbFilePath) return;
  fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
  fs.writeFileSync(dbFilePath, Buffer.from(db.export()));
}

/** Runs a SELECT and returns every row as a plain object. Params use :name placeholders. */
export function queryAll<T>(sql: string, params: Record<string, SqlValue> = {}): T[] {
  const stmt = getDb().prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) rows.push(stmt.getAsObject() as T);
    return rows;
  } finally {
    stmt.free();
  }
}

/** Runs a SELECT and returns the first row, or undefined if there is none. */
export function queryOne<T>(sql: string, params: Record<string, SqlValue> = {}): T | undefined {
  return queryAll<T>(sql, params)[0];
}

/** Runs an INSERT / UPDATE / DELETE and returns how many rows it changed. */
export function execute(sql: string, params: Record<string, SqlValue> = {}): number {
  const d = getDb();
  d.run(sql, params);
  return d.getRowsModified();
}

/**
 * Runs `work` inside a transaction. If `work` throws, every change is undone (ROLLBACK).
 * If it succeeds the changes are kept (COMMIT) and the file is saved.
 */
export function inTransaction<T>(work: () => T): T {
  const d = getDb();
  d.exec("BEGIN");
  try {
    const result = work();
    d.exec("COMMIT");
    saveDb();
    return result;
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  }
}

/**
 * Runs `work` and then ALWAYS undoes its changes, even when it succeeds.
 * This is how the what-if simulation works: apply the changes, calculate, roll back.
 */
export function inRolledBackTransaction<T>(work: () => T): T {
  const d = getDb();
  d.exec("SAVEPOINT what_if");
  try {
    return work();
  } finally {
    d.exec("ROLLBACK TO what_if");
    d.exec("RELEASE what_if");
  }
}
