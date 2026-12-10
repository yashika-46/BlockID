/**
 * Personal-data vault API.
 *
 * Permission matrix ("Read own private vault record": Admin, Manager, User yes; Auditor no):
 *  - Create a record for an employee: Manager or Admin. The employee must have an active DID.
 *  - List records (labels and commitments only, never contents): the subject, or a Manager
 *    or Admin for any subject.
 *  - Read (decrypt) a record: only its subject, and only while holding Admin, Manager or
 *    User. Managers can write HR records but cannot read other people's.
 *  - Erase a record: its subject, or a Manager or Admin. Erasure is crypto-shredding.
 * Every read, write and erase is written to vault_access_log.
 */
const crypto = require("crypto");
const express = require("express");
const { ethers } = require("ethers");
const { Role } = require("../chain");

const MAX_DATA_BYTES = 16 * 1024;
const STAFF = [Role.ADMIN, Role.MANAGER];
const CAN_READ_OWN = [Role.ADMIN, Role.MANAGER, Role.USER];
const ANY_ROLE = [Role.ADMIN, Role.MANAGER, Role.AUDITOR, Role.USER];

function summary(row) {
  return {
    id: row.id,
    subject: ethers.getAddress(row.subject),
    label: row.label,
    commitment: row.commitment,
    createdBy: ethers.getAddress(row.created_by),
    createdAt: row.created_at,
    erased: Boolean(row.erased_at),
    erasedAt: row.erased_at || null
  };
}

module.exports = function vaultRoutes({ db, auth, chain, vault }) {
  const r = express.Router();

  const logAccess = (recordId, subject, actor, action) =>
    db.query("INSERT INTO vault_access_log (record_id, subject, actor, action) VALUES ($1,$2,$3,$4)", [
      recordId,
      subject.toLowerCase(),
      actor.toLowerCase(),
      action
    ]);

  const load = async (id) => {
    const { rows } = await db.query("SELECT * FROM vault_records WHERE id = $1", [String(id)]);
    return rows[0] || null;
  };

  r.post("/records", auth.requireRole(STAFF), async (req, res, next) => {
    try {
      const { subject, label, data } = req.body || {};
      if (!ethers.isAddress(subject)) return res.status(400).json({ error: "subject must be an address" });
      if (typeof label !== "string" || !label.trim() || label.length > 100) {
        return res.status(400).json({ error: "label is required (max 100 characters)" });
      }
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        return res.status(400).json({ error: "data must be a JSON object" });
      }
      if (Buffer.byteLength(JSON.stringify(data)) > MAX_DATA_BYTES) {
        return res.status(413).json({ error: "record too large" });
      }
      const who = ethers.getAddress(subject);
      if (!(await chain.didRegistry.hasDID(who))) {
        return res.status(400).json({ error: "subject has no active DID" });
      }
      const id = crypto.randomUUID();
      const sealed = vault.encrypt({ id, subject: who, data });
      await db.query(
        `INSERT INTO vault_records (id, subject, label, commitment, ciphertext, iv, auth_tag, wrapped_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, who.toLowerCase(), label.trim(), sealed.commitment, sealed.ciphertext, sealed.iv, sealed.authTag, sealed.wrappedKey, req.user.address.toLowerCase()]
      );
      await logAccess(id, who, req.user.address, "create");
      res.status(201).json(summary(await load(id)));
    } catch (e) {
      next(e);
    }
  });

  r.get("/records", auth.requireRole(ANY_ROLE), async (req, res, next) => {
    try {
      const me = req.user.address;
      const subject = req.query.subject ? String(req.query.subject) : me;
      if (!ethers.isAddress(subject)) return res.status(400).json({ error: "bad subject" });
      const isSelf = ethers.getAddress(subject) === me;
      if (!isSelf && !STAFF.includes(req.standing.role)) {
        return res.status(403).json({ error: "you can only list your own records" });
      }
      const { rows } = await db.query(
        "SELECT * FROM vault_records WHERE subject = $1 ORDER BY created_at DESC",
        [subject.toLowerCase()]
      );
      res.json({ records: rows.map(summary) });
    } catch (e) {
      next(e);
    }
  });

  r.get("/records/:id", auth.requireRole(CAN_READ_OWN), async (req, res, next) => {
    try {
      const row = await load(req.params.id);
      // Same answer for "missing" and "not yours", so ids cannot be probed.
      if (!row || ethers.getAddress(row.subject) !== req.user.address) {
        return res.status(404).json({ error: "record not found" });
      }
      if (row.erased_at) return res.status(410).json({ error: "record was erased", ...summary(row) });
      const { salt, data } = vault.decrypt(row);
      await logAccess(row.id, row.subject, req.user.address, "read");
      res.json({ ...summary(row), salt, data });
    } catch (e) {
      next(e);
    }
  });

  r.delete("/records/:id", auth.requireRole(ANY_ROLE), async (req, res, next) => {
    try {
      const row = await load(req.params.id);
      const isSelf = row && ethers.getAddress(row.subject) === req.user.address;
      if (!row || (!isSelf && !STAFF.includes(req.standing.role))) {
        return res.status(404).json({ error: "record not found" });
      }
      if (row.erased_at) return res.json(summary(row));
      await db.query(
        `UPDATE vault_records
         SET ciphertext = NULL, iv = NULL, auth_tag = NULL, wrapped_key = NULL,
             erased_at = now(), erased_by = $2
         WHERE id = $1`,
        [row.id, req.user.address.toLowerCase()]
      );
      await logAccess(row.id, row.subject, req.user.address, "erase");
      res.json(summary(await load(row.id)));
    } catch (e) {
      next(e);
    }
  });

  return r;
};
