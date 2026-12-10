/**
 * Audit dashboard API: Admin and Auditor only (permission matrix), role read live.
 */
const express = require("express");
const { ethers } = require("ethers");
const { Role, AUDIT_ACTIONS } = require("../chain");

const MAX_LIMIT = 500;

function buildFilter(query) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace("?", `$${params.length}`));
  };

  if (query.action !== undefined && query.action !== "") {
    const n = /^\d+$/.test(query.action) ? Number(query.action) : AUDIT_ACTIONS.indexOf(String(query.action).toUpperCase());
    if (n < 0) throw Object.assign(new Error("unknown action"), { status: 400 });
    add("action = ?", n);
  }
  if (query.address) {
    if (!ethers.isAddress(query.address)) throw Object.assign(new Error("bad address"), { status: 400 });
    const a = query.address.toLowerCase();
    params.push(a);
    where.push(`(actor = $${params.length} OR subject = $${params.length})`);
  }
  if (query.tokenId !== undefined && query.tokenId !== "") {
    if (!/^\d+$/.test(query.tokenId)) throw Object.assign(new Error("bad tokenId"), { status: 400 });
    add("token_id = ?", query.tokenId);
  }
  if (query.q) {
    params.push(`%${String(query.q).slice(0, 100)}%`);
    const p = `$${params.length}`;
    where.push(`(did ILIKE ${p} OR details ILIKE ${p} OR action_name ILIKE ${p})`);
  }
  if (query.confirmed === "true") where.push("confirmed = true");
  return { where: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
}

function toEntry(row) {
  return {
    entryId: Number(row.entry_id),
    action: Number(row.action),
    actionName: row.action_name,
    actor: ethers.getAddress(row.actor),
    subject: ethers.getAddress(row.subject),
    tokenId: row.token_id,
    did: row.did,
    details: row.details,
    timestamp: Number(row.ts),
    blockNumber: Number(row.block_number),
    txHash: row.tx_hash,
    logIndex: Number(row.log_index),
    confirmed: row.confirmed
  };
}

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote everything; neutralise spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

module.exports = function auditRoutes({ db, auth, indexer }) {
  const r = express.Router();
  const gate = auth.requireRole([Role.ADMIN, Role.AUDITOR]);

  r.get("/", gate, async (req, res, next) => {
    try {
      const { where, params } = buildFilter(req.query);
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), MAX_LIMIT);
      const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
      const [{ rows }, count] = await Promise.all([
        db.query(
          `SELECT * FROM audit_entries ${where}
           ORDER BY block_number DESC, log_index DESC LIMIT ${limit} OFFSET ${offset}`,
          params
        ),
        db.query(`SELECT count(*)::int AS n FROM audit_entries ${where}`, params)
      ]);
      res.json({
        total: Number(count.rows[0].n),
        limit,
        offset,
        entries: rows.map(toEntry),
        indexer: await indexer.status()
      });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  });

  r.get("/export.csv", gate, async (req, res, next) => {
    try {
      const { where, params } = buildFilter(req.query);
      const { rows } = await db.query(
        `SELECT * FROM audit_entries ${where} ORDER BY block_number ASC, log_index ASC`,
        params
      );
      const header = ["entryId", "action", "actor", "subject", "tokenId", "did", "details", "timestamp", "block", "txHash", "confirmed"];
      const lines = rows.map(toEntry).map((e) =>
        [e.entryId, e.actionName, e.actor, e.subject, e.tokenId, e.did, e.details, new Date(e.timestamp * 1000).toISOString(), e.blockNumber, e.txHash, e.confirmed]
          .map(csvCell)
          .join(",")
      );
      res.type("text/csv").attachment("blockid-audit.csv").send([header.join(","), ...lines].join("\n") + "\n");
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  });

  r.get("/stats", gate, async (req, res, next) => {
    try {
      const { rows } = await db.query(
        "SELECT action_name, count(*)::int AS n FROM audit_entries GROUP BY action_name ORDER BY n DESC"
      );
      res.json({ byAction: rows.map((x) => ({ action: x.action_name, count: Number(x.n) })), indexer: await indexer.status() });
    } catch (e) {
      next(e);
    }
  });

  // Off-chain vault access log (who read, wrote or erased which record). No contents.
  r.get("/vault-log", gate, async (req, res, next) => {
    try {
      const { rows } = await db.query("SELECT * FROM vault_access_log ORDER BY id DESC LIMIT 200");
      res.json({
        entries: rows.map((x) => ({
          recordId: x.record_id,
          subject: ethers.getAddress(x.subject),
          actor: ethers.getAddress(x.actor),
          action: x.action,
          at: x.at
        }))
      });
    } catch (e) {
      next(e);
    }
  });

  return r;
};

module.exports.buildFilter = buildFilter;
