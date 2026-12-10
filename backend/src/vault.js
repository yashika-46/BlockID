/**
 * Encrypted personal-data vault (envelope encryption with crypto-shredding).
 *
 *  - Each record gets a fresh random 256-bit data key (DEK). The record is encrypted with
 *    AES-256-GCM under that DEK; the record id and subject are bound in as associated data,
 *    so a ciphertext cannot be moved to another row or person.
 *  - The DEK is stored only wrapped (AES-256-GCM) by the master key (KEK), which lives
 *    outside the database (VAULT_MASTER_KEY, or backend/data/vault-master.key).
 *  - A random salt is stored inside the encrypted payload. commitment =
 *    keccak256(salt || canonical JSON) is the only value meant to be shared or anchored.
 *  - Erasure deletes the ciphertext, the wrapped DEK and therefore the salt. The commitment
 *    stays for the record but can no longer be linked to any readable data, even by
 *    guessing the plaintext, because the salt is gone.
 */
const crypto = require("crypto");
const { ethers } = require("ethers");

const ALG = "aes-256-gcm";

function aad(id, subject) {
  return Buffer.from(`blockid-vault:v1:${id}:${subject.toLowerCase()}`, "utf8");
}

function seal(key, plaintext, associated) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  if (associated) cipher.setAAD(associated);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { iv, ct, tag: cipher.getAuthTag() };
}

function open(key, { iv, ct, tag }, associated) {
  const decipher = crypto.createDecipheriv(ALG, key, iv);
  if (associated) decipher.setAAD(associated);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/** Canonical JSON: object keys sorted at every level, no whitespace. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function commitmentFor(saltHex, data) {
  return ethers.keccak256(
    ethers.concat([ethers.getBytes(saltHex), ethers.toUtf8Bytes(canonicalJson(data))])
  );
}

function parseMasterKey(hex) {
  const key = Buffer.from(String(hex).replace(/^0x/, ""), "hex");
  if (key.length !== 32) throw new Error("VAULT_MASTER_KEY must be 32 bytes of hex (64 characters)");
  return key;
}

function createVault(masterKey) {
  const kek = Buffer.isBuffer(masterKey) ? masterKey : parseMasterKey(masterKey);
  if (kek.length !== 32) throw new Error("vault master key must be 32 bytes");

  /** Returns the columns to store for a new record. */
  function encrypt({ id, subject, data }) {
    const dek = crypto.randomBytes(32);
    const salt = ethers.hexlify(crypto.randomBytes(32));
    const payload = Buffer.from(JSON.stringify({ salt, data }), "utf8");
    const body = seal(dek, payload, aad(id, subject));
    const wrapped = seal(kek, dek, aad(id, subject));
    dek.fill(0);
    return {
      commitment: commitmentFor(salt, data),
      ciphertext: body.ct.toString("base64"),
      iv: body.iv.toString("base64"),
      authTag: body.tag.toString("base64"),
      wrappedKey: [wrapped.iv, wrapped.tag, wrapped.ct].map((b) => b.toString("base64")).join(".")
    };
  }

  /** Decrypts a stored row; throws if it was erased or tampered with. */
  function decrypt(row) {
    if (!row.wrapped_key || !row.ciphertext) throw new Error("record erased");
    const [wiv, wtag, wct] = row.wrapped_key.split(".").map((s) => Buffer.from(s, "base64"));
    const dek = open(kek, { iv: wiv, tag: wtag, ct: wct }, aad(row.id, row.subject));
    try {
      const payload = open(
        dek,
        {
          iv: Buffer.from(row.iv, "base64"),
          tag: Buffer.from(row.auth_tag, "base64"),
          ct: Buffer.from(row.ciphertext, "base64")
        },
        aad(row.id, row.subject)
      );
      const { salt, data } = JSON.parse(payload.toString("utf8"));
      return { salt, data };
    } finally {
      dek.fill(0);
    }
  }

  return { encrypt, decrypt };
}

module.exports = { createVault, commitmentFor, canonicalJson, parseMasterKey };
