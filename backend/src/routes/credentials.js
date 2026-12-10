/**
 * Verifiable Credential issuer API (Phase 4). The backend builds, checks, stores and serves
 * W3C VC 2.0 documents; it never holds a signing key and never sends a transaction.
 *
 * Issue flow (Manager or Admin, signed in with SIWE):
 *   1. POST /api/credentials               draft: the backend builds the VC for a holder with
 *                                          an active DID, with the caller's DID as issuer, and
 *                                          returns it with its EIP-712 typed data and hash.
 *   2. The issuer signs the typed data in MetaMask (eth_signTypedData_v4).
 *   3. POST /api/credentials/:hash/proof   the backend checks the signature recovers to the
 *                                          caller and attaches the proof.
 *   4. The issuer calls PlatformCore.anchorCredential(hash, holder) from MetaMask, which
 *      checks the role on-chain, anchors the hash in CredentialRegistry and writes the
 *      AuditEntry. Revocation is PlatformCore.revokeCredential(hash), also from MetaMask.
 *
 * Reading:
 *   GET /api/credentials/mine     the holder's own signed credentials, in full, with live
 *                                 on-chain status (to download and present to anyone).
 *   GET /api/credentials/issued   Manager or Admin: every credential, summary only (no
 *                                 claims), with live status, to find one to revoke.
 *
 * Documents are stored encrypted with the Phase 3 vault scheme, because claims are
 * personal data. Public verification is in routes/public.js.
 */
const express = require("express");
const { ethers } = require("ethers");
const { Role } = require("../chain");
const vc = require("../vc");

const STAFF = [Role.ADMIN, Role.MANAGER];
const ANY_ROLE = [Role.ADMIN, Role.MANAGER, Role.AUDITOR, Role.USER];
const HASH = /^0x[0-9a-f]{64}$/;

module.exports = function credentialRoutes({ db, auth, chain, vault }) {
  const r = express.Router();

  const registryOf = async () => ({ chainId: await chain.chainId(), address: chain.addresses.CredentialRegistry });

  const load = async (hash) => {
    const { rows } = await db.query("SELECT * FROM vc_credentials WHERE id = $1", [hash]);
    return rows[0] || null;
  };

  const documentOf = (row) => vault.decrypt(row).data;

  /** Live status from CredentialRegistry. */
  async function liveStatus(hash) {
    const rec = await chain.credentialRegistry.getRecord(hash);
    if (rec.anchoredAt === 0n) return { anchored: false, revoked: false, anchoredAt: null, revokedAt: null };
    return {
      anchored: true,
      revoked: rec.revokedAt > 0n,
      anchoredAt: Number(rec.anchoredAt),
      revokedAt: Number(rec.revokedAt) || null
    };
  }

  function summary(row, status) {
    return {
      credentialHash: row.id,
      id: row.vc_id,
      credentialType: row.credential_type,
      issuer: row.issuer_did,
      issuedBy: ethers.getAddress(row.created_by),
      subject: row.subject_did,
      subjectAddress: ethers.getAddress(row.subject),
      validFrom: row.valid_from,
      validUntil: row.valid_until,
      signed: row.signed,
      createdAt: row.created_at,
      ...status
    };
  }

  // 1. Draft
  r.post("/", auth.requireRole(STAFF), async (req, res, next) => {
    try {
      const { subject, credentialType, claims, validUntil } = req.body || {};
      if (!ethers.isAddress(subject)) return res.status(400).json({ error: "subject must be an address" });
      const holder = ethers.getAddress(subject);
      const issuerKey = req.user.address;
      const [issuerHasDID, holderHasDID] = await Promise.all([
        chain.didRegistry.hasDID(issuerKey),
        chain.didRegistry.hasDID(holder)
      ]);
      if (!issuerHasDID) return res.status(400).json({ error: "register your own DID before issuing" });
      if (!holderHasDID) return res.status(400).json({ error: "holder has no active DID" });

      const [issuerDoc, holderDoc] = await Promise.all([
        chain.didRegistry.getDIDDocument(issuerKey),
        chain.didRegistry.getDIDDocument(holder)
      ]);
      const registry = await registryOf();
      let credential;
      try {
        credential = vc.buildCredential({
          issuerDid: issuerDoc.did,
          subjectDid: holderDoc.did,
          credentialType,
          claims,
          validFrom: await chain.now(),
          validUntil,
          registry
        });
      } catch (e) {
        if (e.status === 400) return res.status(400).json({ error: e.message });
        throw e;
      }
      const hash = vc.credentialHash(credential);
      const subjectIdentity = holderDoc.identity.toLowerCase();
      const sealed = vault.encrypt({ id: hash, subject: subjectIdentity, data: credential });
      await db.query(
        `INSERT INTO vc_credentials (id, vc_id, subject, subject_did, issuer_did, credential_type, valid_from,
           valid_until, commitment, ciphertext, iv, auth_tag, wrapped_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          hash,
          credential.id,
          subjectIdentity,
          holderDoc.did,
          issuerDoc.did,
          credentialType,
          credential.validFrom,
          credential.validUntil || null,
          sealed.commitment,
          sealed.ciphertext,
          sealed.iv,
          sealed.authTag,
          sealed.wrappedKey,
          issuerKey.toLowerCase()
        ]
      );
      res.status(201).json({
        credentialHash: hash,
        credential,
        typedData: vc.typedDataFor(credential, registry),
        holder
      });
    } catch (e) {
      next(e);
    }
  });

  // 3. Attach the issuer's signature
  r.post("/:hash/proof", auth.requireRole(STAFF), async (req, res, next) => {
    try {
      const hash = String(req.params.hash).toLowerCase();
      const { signature } = req.body || {};
      if (!HASH.test(hash)) return res.status(400).json({ error: "bad credential hash" });
      if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
        return res.status(400).json({ error: "signature must be a 65-byte hex string" });
      }
      const row = await load(hash);
      // Only the issuer who drafted it can sign it; same answer for missing and not yours.
      if (!row || row.created_by !== req.user.address.toLowerCase()) {
        return res.status(404).json({ error: "draft not found" });
      }
      const credential = documentOf(row);
      const registry = await registryOf();
      let signer;
      try {
        signer = vc.recoverIssuerKey(credential, signature, registry);
      } catch {
        return res.status(400).json({ error: "signature does not parse" });
      }
      if (signer !== req.user.address) {
        return res.status(400).json({ error: `signature is from ${signer}, not from you` });
      }
      const signed = vc.attachProof(credential, signature, registry, await chain.now());
      const sealed = vault.encrypt({ id: hash, subject: row.subject, data: signed });
      await db.query(
        `UPDATE vc_credentials SET commitment = $2, ciphertext = $3, iv = $4, auth_tag = $5, wrapped_key = $6,
           signed = true, signed_at = now()
         WHERE id = $1`,
        [hash, sealed.commitment, sealed.ciphertext, sealed.iv, sealed.authTag, sealed.wrappedKey]
      );
      res.json({ credentialHash: hash, credential: signed, ...(await liveStatus(hash)) });
    } catch (e) {
      next(e);
    }
  });

  r.get("/mine", auth.requireRole(ANY_ROLE), async (req, res, next) => {
    try {
      const identity = (await chain.didRegistry.identityOf(req.user.address)).toLowerCase();
      if (identity === ethers.ZeroAddress) return res.json({ credentials: [] });
      const { rows } = await db.query(
        "SELECT * FROM vc_credentials WHERE subject = $1 AND signed = true ORDER BY created_at DESC",
        [identity]
      );
      const credentials = [];
      for (const row of rows) {
        credentials.push({ ...summary(row, await liveStatus(row.id)), credential: documentOf(row) });
      }
      res.json({ credentials });
    } catch (e) {
      next(e);
    }
  });

  r.get("/issued", auth.requireRole(STAFF), async (req, res, next) => {
    try {
      const { rows } = await db.query("SELECT * FROM vc_credentials ORDER BY created_at DESC LIMIT 200");
      const credentials = [];
      for (const row of rows) credentials.push(summary(row, await liveStatus(row.id)));
      res.json({ credentials });
    } catch (e) {
      next(e);
    }
  });

  return r;
};
