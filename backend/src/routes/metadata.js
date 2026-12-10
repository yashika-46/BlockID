/**
 * Public token metadata, content-addressed by IPFS CID.
 *
 * Stands in for a paid pinning service (Pinata): the CID is computed exactly as IPFS would
 * for the same bytes (CIDv1, raw, sha2-256), so the same JSON can be pinned to IPFS later
 * and the on-chain CID still resolves. The keccak256 hash minted on-chain detects any change.
 */
const fs = require("fs");
const path = require("path");
const express = require("express");
const { ethers } = require("ethers");
const { Role } = require("../chain");
const { cidFor } = require("../../../scripts/lib/metadata");

const MAX_BYTES = 8 * 1024;
const CID_RE = /^b[a-z2-7]{58}$/;

module.exports = function metadataRoutes({ db, auth, config }) {
  const api = express.Router();
  const ipfs = express.Router();

  // Upload: Managers and the Admin, who are the ones who mint.
  api.post("/", auth.requireRole([Role.ADMIN, Role.MANAGER]), async (req, res, next) => {
    try {
      const json = req.body?.json;
      if (typeof json !== "string" || !json) return res.status(400).json({ error: "json (string) is required" });
      const bytes = Buffer.from(json, "utf8");
      if (bytes.length > MAX_BYTES) return res.status(413).json({ error: "metadata too large" });
      try {
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      } catch {
        return res.status(400).json({ error: "json must be a JSON object" });
      }
      const cid = cidFor(bytes);
      const contentHash = ethers.keccak256(bytes);
      await db.query(
        `INSERT INTO metadata_objects (cid, content_hash, body, uploaded_by) VALUES ($1,$2,$3,$4)
         ON CONFLICT (cid) DO NOTHING`,
        [cid, contentHash, json, req.user.address.toLowerCase()]
      );
      res.status(201).json({ cid, contentHash, uri: `ipfs://${cid}` });
    } catch (e) {
      next(e);
    }
  });

  // Read: public, like an IPFS gateway. /ipfs/<cid> or /ipfs/<cid>.json
  ipfs.get("/:file", async (req, res, next) => {
    try {
      const cid = req.params.file.replace(/\.json$/, "");
      if (!CID_RE.test(cid)) return res.status(400).json({ error: "bad CID" });
      const body = await loadMetadata(db, config, cid);
      if (body === null) return res.status(404).json({ error: "not found" });
      res.type("application/json").set("Cache-Control", "public, max-age=31536000, immutable").send(body);
    } catch (e) {
      next(e);
    }
  });

  return { api, ipfs };
};

/** Body for a CID from the store, else from the seed folder; null if neither has it. */
async function loadMetadata(db, config, cid) {
  const { rows } = await db.query("SELECT body FROM metadata_objects WHERE cid = $1", [cid]);
  if (rows[0]) return rows[0].body;
  if (config.seedIpfsDir) {
    const file = path.join(config.seedIpfsDir, `${cid}.json`);
    if (fs.existsSync(file)) {
      const body = fs.readFileSync(file, "utf8");
      // A file is served only if it really has this CID.
      if (cidFor(Buffer.from(body, "utf8")) === cid) return body;
    }
  }
  return null;
}

module.exports.loadMetadata = loadMetadata;
