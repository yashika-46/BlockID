/**
 * Token metadata, kept off-chain (finding F9). On-chain AssetNFT stores only the IPFS CID
 * of the metadata JSON and its keccak256 hash.
 *
 * The CID is computed locally the way IPFS does for a small raw file (CIDv1, raw codec,
 * sha2-256, base32), so no IPFS node, Pinata account or API key is needed to mint. On the
 * local demo the JSON is served from frontend/public/ipfs/<cid>.json; Phase 3 pins it to
 * IPFS, and the same CID then resolves there.
 *
 * frontend/src/utils/metadata.js is the browser copy of this logic; keep them in step.
 */
const crypto = require("crypto");
const { ethers } = require("ethers");

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

function base32(bytes) {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** Canonical JSON for a token's public metadata (fixed key order, no whitespace). */
function buildMetadata({ name, description = "", category = "", tokenType }) {
  if (!name) throw new Error("metadata: name is required");
  return JSON.stringify({ name, description, category, tokenType });
}

/** CIDv1 (raw, sha2-256) of `bytes`, base32-encoded with the "b" multibase prefix. */
function cidFor(bytes) {
  const digest = crypto.createHash("sha256").update(bytes).digest();
  const cidBytes = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), digest]);
  return "b" + base32(cidBytes);
}

/** { json, cid, contentHash } for the given fields, ready for mintCredential / mintAsset. */
function prepareMetadata(fields) {
  const json = buildMetadata(fields);
  const bytes = Buffer.from(json, "utf8");
  return { json, cid: cidFor(bytes), contentHash: ethers.keccak256(bytes) };
}

module.exports = { buildMetadata, cidFor, prepareMetadata };
