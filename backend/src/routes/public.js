/**
 * Public verifier API: no login. Given a token ID, returns its type, owner DID, revoked
 * status, metadata (checked against the on-chain hash) and full history.
 * Live state comes from the chain; history comes from the indexer.
 */
const express = require("express");
const { ethers } = require("ethers");
const { loadMetadata } = require("./metadata");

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

  r.get("/status", async (req, res, next) => {
    try {
      res.json({ chainId: await chain.chainId(), addresses: chain.addresses, indexer: await indexer.status() });
    } catch (e) {
      next(e);
    }
  });

  return r;
};
