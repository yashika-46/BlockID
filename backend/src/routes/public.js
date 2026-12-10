/**
 * Public verifier API: no login.
 *  - GET  /tokens/:id              a token's type, owner DID, revoked status, metadata
 *                                  (checked against the on-chain hash) and full history.
 *  - POST /credentials/verify      checks a W3C Verifiable Credential someone presents:
 *                                  format, EIP-712 signature, anchored hash, issuer and
 *                                  holder DIDs, revocation and validity period.
 *  - GET  /credentials/:hash       status of a credential by its hash (no claims), with
 *                                  its audit history.
 * Live state comes from the chain; history comes from the indexer.
 */
const express = require("express");
const { ethers } = require("ethers");
const { loadMetadata } = require("./metadata");
const { verifyCredential } = require("../vc");
const { AUDIT_ACTIONS } = require("../chain");

const TOKEN_TYPE = ["CREDENTIAL", "ASSET"];

module.exports = function publicRoutes({ db, chain, indexer, config }) {
  const r = express.Router();

  r.get("/tokens/:id", async (req, res, next) => {
    try {
      if (!/^\d{1,30}$/.test(req.params.id)) return res.status(400).json({ error: "token ID must be a number" });
      const id = BigInt(req.params.id);

      let info, owner;
      try {
        [info, owner] = await Promise.all([chain.assetNFT.getTokenInfo(id), chain.assetNFT.ownerOf(id)]);
      } catch {
        return res.status(404).json({ error: `token #${id} does not exist` });
      }
      const [ownerDID, locked, pendingTo] = await Promise.all([
        chain.platformCore.ownerDIDOf(id),
        chain.assetNFT.locked(id),
        chain.assetNFT.pendingTransfer(id)
      ]);

      const body = await loadMetadata(db, config, info.cid);
      let metadata = null;
      let metadataStatus = "unavailable";
      if (body !== null) {
        metadataStatus = ethers.keccak256(ethers.toUtf8Bytes(body)) === info.contentHash ? "verified" : "tampered";
        try {
          metadata = JSON.parse(body);
        } catch {
          metadata = null;
        }
      }

      const tokenId = id.toString();
      const [audit, transfers] = await Promise.all([
        db.query(
          "SELECT * FROM audit_entries WHERE token_id = $1 ORDER BY block_number ASC, log_index ASC",
          [tokenId]
        ),
        db.query(
          "SELECT * FROM token_transfers WHERE token_id = $1 ORDER BY block_number ASC, log_index ASC",
          [tokenId]
        )
      ]);

      res.json({
        tokenId,
        tokenType: TOKEN_TYPE[Number(info.tokenType)] || String(info.tokenType),
        owner,
        ownerDID,
        revoked: info.revoked,
        soulbound: locked,
        pendingTransferTo: pendingTo === ethers.ZeroAddress ? null : pendingTo,
        mintedAt: Number(info.mintedAt),
        mintedBy: info.mintedBy,
        cid: info.cid,
        contentHash: info.contentHash,
        metadata,
        metadataStatus,
        history: audit.rows.map((row) => ({
          action: row.action_name,
          actor: ethers.getAddress(row.actor),
          subject: ethers.getAddress(row.subject),
          did: row.did,
          details: row.details,
          timestamp: Number(row.ts),
          blockNumber: Number(row.block_number),
          txHash: row.tx_hash,
          confirmed: row.confirmed
        })),
        transfers: transfers.rows.map((row) => ({
          from: ethers.getAddress(row.from_address),
          to: ethers.getAddress(row.to_address),
          blockNumber: Number(row.block_number),
          txHash: row.tx_hash,
          confirmed: row.confirmed
        })),
        indexer: await indexer.status()
      });
    } catch (e) {
      next(e);
    }
  });

  const vcHistory = async (hash) => {
    const { rows } = await db.query(
      `SELECT * FROM audit_entries WHERE details = $1 AND action IN ($2, $3)
       ORDER BY block_number ASC, log_index ASC`,
      [hash, AUDIT_ACTIONS.indexOf("VC_ANCHORED"), AUDIT_ACTIONS.indexOf("VC_REVOKED")]
    );
    return rows.map((row) => ({
      action: row.action_name,
      actor: ethers.getAddress(row.actor),
      subject: ethers.getAddress(row.subject),
      did: row.did,
      timestamp: Number(row.ts),
      blockNumber: Number(row.block_number),
      txHash: row.tx_hash,
      confirmed: row.confirmed
    }));
  };

  r.post("/credentials/verify", async (req, res, next) => {
    try {
      const credential = req.body?.credential;
      if (!credential || typeof credential !== "object") {
        return res.status(400).json({ error: "send { credential: <the VC JSON> }" });
      }
      const result = await verifyCredential(credential, { chain, now: await chain.now() });
      const history = result.credentialHash ? await vcHistory(result.credentialHash) : [];
      res.json({ ...result, history, indexer: await indexer.status() });
    } catch (e) {
      next(e);
    }
  });

  r.get("/credentials/:hash", async (req, res, next) => {
    try {
      const hash = String(req.params.hash).toLowerCase();
      if (!/^0x[0-9a-f]{64}$/.test(hash)) return res.status(400).json({ error: "credential hash must be 0x and 64 hex digits" });
      const rec = await chain.credentialRegistry.getRecord(hash);
      if (rec.anchoredAt === 0n) return res.status(404).json({ error: "no credential with this hash was issued here" });
      const prefix = await chain.didRegistry.didPrefix();
      res.json({
        credentialHash: hash,
        status: rec.revokedAt > 0n ? "revoked" : "anchored",
        issuer: `${prefix}${rec.issuer.toLowerCase()}`,
        issuerKey: rec.issuerKey,
        subject: `${prefix}${rec.subject.toLowerCase()}`,
        anchoredAt: Number(rec.anchoredAt),
        revokedAt: Number(rec.revokedAt) || null,
        revokedBy: rec.revokedAt > 0n ? rec.revokedBy : null,
        history: await vcHistory(hash),
        indexer: await indexer.status()
      });
    } catch (e) {
      next(e);
    }
  });

  r.get("/status", async (req, res, next) => {
    try {
      res.json({ chainId: await chain.chainId(), addresses: chain.addresses, indexer: await indexer.status() });
    } catch (e) {
      next(e);
    }
  });

  return r;
};
