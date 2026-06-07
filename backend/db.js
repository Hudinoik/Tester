// SQLite setup + tiny promise wrapper. One place owns the schema.
const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data.sqlite");
const db = new sqlite3.Database(DB_PATH);

// Promise helpers — `run` resolves with {id, changes}; `get`/`all` with rows.
const run = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    })
  );
const get = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)))
  );
const all = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])))
  );

async function init() {
  await run(`CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    role TEXT NOT NULL DEFAULT 'seller' CHECK(role IN ('seller','admin')),
    createdAt TEXT DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS properties(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL,
    title TEXT DEFAULT '',
    propertyType TEXT DEFAULT 'House',
    address TEXT DEFAULT '',
    suburb TEXT DEFAULT '',
    city TEXT DEFAULT '',
    province TEXT DEFAULT '',
    postalCode TEXT DEFAULT '',
    bedrooms REAL DEFAULT 0,
    bathrooms REAL DEFAULT 0,
    garages REAL DEFAULT 0,
    erfSize REAL DEFAULT 0,
    floorSize REAL DEFAULT 0,
    price REAL DEFAULT 0,
    description TEXT DEFAULT '',
    features TEXT DEFAULT '[]',           -- JSON array of strings
    images TEXT DEFAULT '[]',             -- JSON array of image URLs
    status TEXT NOT NULL DEFAULT 'draft', -- draft|submitted|live|sold|withdrawn
    p24Reference TEXT DEFAULT '',
    p24Url TEXT DEFAULT '',
    p24Feed TEXT DEFAULT '',              -- last generated Property24 payload
    mandateAcceptedAt TEXT DEFAULT '',
    mandateSigner TEXT DEFAULT '',
    salePrice REAL DEFAULT 0,
    commissionRate REAL DEFAULT 1.0,      -- percent
    createdAt TEXT DEFAULT (datetime('now')),
    updatedAt TEXT DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS inquiries(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    propertyId INTEGER NOT NULL,
    name TEXT DEFAULT '',
    email TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    message TEXT DEFAULT '',
    source TEXT DEFAULT 'website',        -- website|property24
    createdAt TEXT DEFAULT (datetime('now'))
  )`);

  return { run, get, all };
}

module.exports = { db, run, get, all, init };
