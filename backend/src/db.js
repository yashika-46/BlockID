/**
 * Database access. Two interchangeable engines behind one small interface:
 *
 *  - PostgreSQL (the target in the architecture): used when DATABASE_URL is set.
 *  - PGlite: real PostgreSQL compiled to WebAssembly, running inside the Node process.
 *    Used when DATABASE_URL is empty, so the demo needs no database install on Windows.
 *    Data is kept in `dataDir`, or in memory when dataDir is ":memory:".
 *
 * Both run the same SQL (schema.sql). The interface is:
 *   query(sql, params) -> { rows }
 *   transaction(async (tx) => { await tx.query(...) })
 *   close()
 */
const fs = require("fs");
const path = require("path");

const SCHEMA = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");

async function openPostgres(databaseUrl) {
  const { Pool } = require("pg");
  const pool = new Pool({ connectionString: databaseUrl, max: 10 });
  return {
    engine: "postgres",
    query: (sql, params = []) => pool.query(sql, params),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn({ query: (sql, params = []) => client.query(sql, params) });
        await client.query("COMMIT");
        return result;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
    exec: (sql) => pool.query(sql),
    close: () => pool.end()
  };
}

async function openPglite(dataDir) {
  const { PGlite } = require("@electric-sql/pglite");
  let db;
  if (!dataDir || dataDir === ":memory:") {
    db = new PGlite();
  } else {
    fs.mkdirSync(dataDir, { recursive: true });
    db = new PGlite(dataDir);
  }
  await db.waitReady;
  return {
    engine: "pglite",
    query: (sql, params = []) => db.query(sql, params),
    transaction: (fn) => db.transaction((tx) => fn({ query: (sql, params = []) => tx.query(sql, params) })),
    exec: (sql) => db.exec(sql),
    close: () => db.close()
  };
}

/** Opens the database and applies the schema. */
async function openDb({ databaseUrl, dataDir } = {}) {
  const db = databaseUrl ? await openPostgres(databaseUrl) : await openPglite(dataDir);
  await db.exec(SCHEMA);
  return db;
}

module.exports = { openDb };
