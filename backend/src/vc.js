/**
 * W3C Verifiable Credentials (VC Data Model 2.0) for BlockID, Phase 4.
 *
 * Lightweight on purpose: built on ethers (already a dependency) instead of Veramo, which
 * would pull in a large plugin stack, a TypeORM database and a DID resolver network setup
 * for what is here one credential format, one signature suite and one status registry.
 *
 * A credential is a plain VC 2.0 JSON document:
 *
 *   {
 *     "@context": ["https://www.w3.org/ns/credentials/v2", BLOCKID_CONTEXT],
 *     "id": "urn:uuid:…",
 *     "type": ["VerifiableCredential", "EmploymentCredential"],
 *     "issuer": "did:ethr:0x7a69:0x…",           (a Manager's or the Admin's DID)
 *     "validFrom": "2026-12-10T20:00:00Z",
 *     "validUntil": "2027-12-10T20:00:00Z",       (optional)
 *     "credentialSubject": { "id": "did:ethr:0x7a69:0x…", …claims },
 *     "credentialStatus": { "type": "BlockIDCredentialRegistry", "registry": "eip155:31337:0x…" },
 *     "proof": { … }
 *   }
 *
 * credentialHash = keccak256(RFC 8785 canonical JSON of the document without `proof`).
 * That hash is what CredentialRegistry anchors and revokes, and what the EIP-712 signature
 * covers, so changing any claim breaks both.
 *
 * Proof: the issuer signs EIP-712 typed data (eth_signTypedData_v4 in MetaMask) whose
 * message repeats the fields a person should see before signing (who, what, when) and the
 * credentialHash, under a domain bound to this chain and this CredentialRegistry. The proof
 * object follows the shape of the W3C CCG EthereumEip712Signature2021 suite (domain, types
 * and primaryType travel inside it, so any EIP-712 library can check the signature), but
 * the signed message is BlockID's fixed summary struct rather than the whole document, so
 * it carries its own type name, BlockIDEip712Signature2026.
 */
const crypto = require("crypto");
const { ethers } = require("ethers");

const VC_CONTEXT_V2 = "https://www.w3.org/ns/credentials/v2";
// Vocabulary for BlockID's own credential and claim names (resolves nowhere on purpose;
// a JSON-LD processor would need it hosted, the JSON verifier here does not).
const BLOCKID_CONTEXT = "https://blockid.local/credentials/v1";
const PROOF_TYPE = "BlockIDEip712Signature2026";
const STATUS_TYPE = "BlockIDCredentialRegistry";

const CREDENTIAL_TYPES = [
  "EmploymentCredential",
  "SecurityClearanceCredential",
  "TrainingCertificateCredential",
  "AccessBadgeCredential"
];

const EIP712_TYPES = {
  VerifiableCredential: [
    { name: "id", type: "string" },
    { name: "issuer", type: "string" },
    { name: "subject", type: "string" },
    { name: "credentialType", type: "string" },
    { name: "validFrom", type: "string" },
    { name: "validUntil", type: "string" },
    { name: "credentialHash", type: "bytes32" }
  ]
};
const EIP712_DOMAIN_TYPE = [
  { name: "name", type: "string" },
  { name: "version", type: "string" },
  { name: "chainId", type: "uint256" },
  { name: "verifyingContract", type: "address" }
];

const MAX_CLAIMS = 20;
const MAX_CLAIM_LENGTH = 500;
const CLAIM_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const RESERVED_CLAIMS = new Set(["id", "type"]);
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/**
 * RFC 8785 JSON Canonicalization Scheme for JSON values: object keys sorted by UTF-16 code
 * units at every level, no whitespace, numbers and strings as ECMAScript serialises them
 * (which is what RFC 8785 specifies).
 */
function canonicalize(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("canonicalize: numbers must be finite");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(",")}}`;
  }
  throw new Error(`canonicalize: unsupported ${typeof value}`);
}

function withoutProof(credential) {
  // eslint-disable-next-line no-unused-vars
  const { proof, ...rest } = credential;
  return rest;
}

/** keccak256 of the canonical document without its proof: the anchored value. */
function credentialHash(credential) {
  return ethers.keccak256(ethers.toUtf8Bytes(canonicalize(withoutProof(credential))));
}

function isoSeconds(date) {
  return new Date(Math.floor(date.getTime() / 1000) * 1000).toISOString().replace(".000Z", "Z");
}

/** The credential's own type (the one after VerifiableCredential). */
function credentialTypeOf(credential) {
  const types = Array.isArray(credential.type) ? credential.type : [credential.type];
  return types.find((t) => t !== "VerifiableCredential") || "VerifiableCredential";
}

function issuerIdOf(credential) {
  return typeof credential.issuer === "string" ? credential.issuer : credential.issuer?.id;
}

/** Throws an Error with .status 400 when `claims` is not a small flat object of scalars. */
function validateClaims(claims) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) throw bad("claims must be a JSON object");
  const keys = Object.keys(claims);
  if (keys.length === 0) throw bad("add at least one claim");
  if (keys.length > MAX_CLAIMS) throw bad(`at most ${MAX_CLAIMS} claims`);
  for (const k of keys) {
    if (!CLAIM_KEY.test(k)) throw bad(`claim name "${k}" must be letters, digits or _ (max 40)`);
    if (RESERVED_CLAIMS.has(k)) throw bad(`claim name "${k}" is reserved`);
    const v = claims[k];
    if (typeof v === "string") {
      if (v.length > MAX_CLAIM_LENGTH) throw bad(`claim "${k}" is longer than ${MAX_CLAIM_LENGTH} characters`);
    } else if (typeof v === "number") {
      if (!Number.isFinite(v)) throw bad(`claim "${k}" must be a finite number`);
    } else if (typeof v !== "boolean") {
      throw bad(`claim "${k}" must be text, a number or true/false`);
    }
  }
}

/**
 * Builds an unsigned credential.
 * @param registry { chainId, address } of the CredentialRegistry that will anchor it
 */
function buildCredential({
  issuerDid,
  subjectDid,
  credentialType,
  claims,
  validFrom = new Date(),
  validUntil = null,
  registry,
  id = `urn:uuid:${crypto.randomUUID()}`
}) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (!CREDENTIAL_TYPES.includes(credentialType)) {
    throw bad(`credentialType must be one of ${CREDENTIAL_TYPES.join(", ")}`);
  }
  validateClaims(claims);
  const from = validFrom instanceof Date ? validFrom : new Date(validFrom);
  let until = null;
  if (validUntil !== null && validUntil !== undefined && validUntil !== "") {
    until = validUntil instanceof Date ? validUntil : new Date(validUntil);
    if (Number.isNaN(until.getTime())) throw bad("validUntil must be a date");
    if (until <= from) throw bad("validUntil must be after validFrom");
  }
  const credential = {
    "@context": [VC_CONTEXT_V2, BLOCKID_CONTEXT],
    id,
    type: ["VerifiableCredential", credentialType],
    issuer: issuerDid,
    validFrom: isoSeconds(from),
    ...(until ? { validUntil: isoSeconds(until) } : {}),
    credentialSubject: { id: subjectDid, ...claims },
    credentialStatus: {
      type: STATUS_TYPE,
      registry: `eip155:${registry.chainId}:${ethers.getAddress(registry.address)}`
    }
  };
  return credential;
}

function eip712Domain({ chainId, address }) {
  return {
    name: "BlockID Verifiable Credential",
    version: "1",
    chainId: Number(chainId),
    verifyingContract: ethers.getAddress(address)
  };
}

/** The EIP-712 message for `credential` (with or without a proof). */
function eip712Message(credential) {
  return {
    id: credential.id,
    issuer: issuerIdOf(credential),
    subject: credential.credentialSubject?.id,
    credentialType: credentialTypeOf(credential),
    validFrom: credential.validFrom,
    validUntil: credential.validUntil || "",
    credentialHash: credentialHash(credential)
  };
}

/**
 * Full typed data, in the shape eth_signTypedData_v4 expects (EIP712Domain included).
 * ethers' signer.signTypedData takes domain, types (without EIP712Domain) and message.
 */
function typedDataFor(credential, registry) {
  return {
    domain: eip712Domain(registry),
    types: { EIP712Domain: EIP712_DOMAIN_TYPE, ...EIP712_TYPES },
    primaryType: "VerifiableCredential",
    message: eip712Message(credential)
  };
}

/** Returns the credential with its proof attached. Does not check the signature. */
function attachProof(credential, signature, registry, created = new Date()) {
  return {
    ...withoutProof(credential),
    proof: {
      type: PROOF_TYPE,
      created: isoSeconds(created),
      proofPurpose: "assertionMethod",
      verificationMethod: `${issuerIdOf(credential)}#controller`,
      proofValue: signature,
      eip712: {
        domain: eip712Domain(registry),
        types: EIP712_TYPES,
        primaryType: "VerifiableCredential"
      }
    }
  };
}

/** Address that produced `signature` over the credential's typed data. */
function recoverIssuerKey(credential, signature, registry) {
  return ethers.verifyTypedData(eip712Domain(registry), EIP712_TYPES, eip712Message(credential), signature);
}

/**
 * Verifies a credential against the chain. Never throws for a bad credential: returns
 *   { valid, status, credentialHash, checks: [{ id, label, ok, detail }], … }
 * status is one of: valid, revoked, expired, not-yet-valid, not-anchored, invalid.
 *
 * @param chain from createChain (needs credentialRegistry and didRegistry)
 * @param now   Date to judge validFrom / validUntil against (the chain's latest block time)
 */
async function verifyCredential(credential, { chain, now }) {
  const checks = [];
  const check = (id, label, ok, detail = "") => {
    checks.push({ id, label, ok: Boolean(ok), detail });
    return Boolean(ok);
  };
  const result = (status, extra = {}) => ({
    valid: status === "valid",
    status,
    checks,
    ...extra
  });

  // 1. Shape (VC Data Model 2.0).
  if (!credential || typeof credential !== "object" || Array.isArray(credential)) {
    check("format", "Is a VC 2.0 JSON document", false, "not a JSON object");
    return result("invalid");
  }
  const ctx = credential["@context"];
  const types = credential.type;
  const issuer = issuerIdOf(credential);
  const subject = credential.credentialSubject?.id;
  const formatOk =
    Array.isArray(ctx) &&
    ctx[0] === VC_CONTEXT_V2 &&
    Array.isArray(types) &&
    types.includes("VerifiableCredential") &&
    typeof credential.id === "string" &&
    typeof issuer === "string" &&
    typeof subject === "string" &&
    typeof credential.validFrom === "string" &&
    ISO_UTC.test(credential.validFrom) &&
    (credential.validUntil === undefined || ISO_UTC.test(credential.validUntil));
  if (!check("format", "Is a VC 2.0 JSON document", formatOk, formatOk ? "" : "missing or malformed VC 2.0 fields")) {
    return result("invalid");
  }

  let hash;
  try {
    hash = credentialHash(credential);
  } catch (e) {
    check("format", "Is a VC 2.0 JSON document", false, e.message);
    return result("invalid");
  }
  const base = { credentialHash: hash, issuer, subject, credentialType: credentialTypeOf(credential) };

  // 2. Proof: this deployment's domain, and a signature over this exact document.
  const registryAddress = chain.addresses.CredentialRegistry;
  const registry = { chainId: await chain.chainId(), address: registryAddress };
  const proof = credential.proof;
  const expectedDomain = eip712Domain(registry);
  const domain = proof?.eip712?.domain || {};
  const domainOk =
    proof?.type === PROOF_TYPE &&
    proof?.eip712?.primaryType === "VerifiableCredential" &&
    domain.name === expectedDomain.name &&
    domain.version === expectedDomain.version &&
    Number(domain.chainId) === expectedDomain.chainId &&
    typeof domain.verifyingContract === "string" &&
    domain.verifyingContract.toLowerCase() === registryAddress.toLowerCase();
  if (
    !check(
      "proof-domain",
      "Proof was made for this BlockID deployment",
      domainOk,
      domainOk ? `chain ${expectedDomain.chainId}, registry ${expectedDomain.verifyingContract}` : "missing proof, or a proof for another chain or registry"
    )
  ) {
    return result("invalid", base);
  }

  let signer = null;
  try {
    signer = recoverIssuerKey(credential, proof.proofValue, registry);
  } catch {
    signer = null;
  }
  check("signature", "EIP-712 signature is well formed", signer !== null, signer ? `signed by ${signer}` : "signature does not parse");
  if (!signer) return result("invalid", base);

  // 3. The chain: anchored hash, matching issuer key and DIDs, revoked flag.
  const record = await chain.credentialRegistry.getRecord(hash);
  const anchored = record.anchoredAt > 0n;
  if (
    !check(
      "anchored",
      "Hash is anchored in CredentialRegistry",
      anchored,
      anchored ? `anchored ${new Date(Number(record.anchoredAt) * 1000).toISOString()}` : "no credential with this hash was issued here (or a claim was changed)"
    )
  ) {
    return result("not-anchored", { ...base, signer });
  }

  const prefix = await chain.didRegistry.didPrefix();
  const didOf = (identity) => `${prefix}${identity.toLowerCase()}`;
  const issuerKeyOk = signer.toLowerCase() === record.issuerKey.toLowerCase();
  check(
    "issuer-key",
    "Signer is the key that anchored the credential",
    issuerKeyOk,
    issuerKeyOk ? record.issuerKey : `signed by ${signer}, anchored by ${record.issuerKey}`
  );
  const issuerOk = issuer === didOf(record.issuer);
  check("issuer-did", "Issuer DID matches the on-chain record", issuerOk, issuerOk ? issuer : `document says ${issuer}, chain says ${didOf(record.issuer)}`);
  const subjectOk = subject === didOf(record.subject);
  check("subject-did", "Holder DID matches the on-chain record", subjectOk, subjectOk ? subject : `document says ${subject}, chain says ${didOf(record.subject)}`);

  const onChain = {
    anchoredAt: Number(record.anchoredAt),
    revokedAt: Number(record.revokedAt) || null,
    revokedBy: record.revokedAt > 0n ? record.revokedBy : null,
    issuerKey: record.issuerKey
  };
  if (!issuerKeyOk || !issuerOk || !subjectOk) return result("invalid", { ...base, signer, onChain });

  const revoked = record.revokedAt > 0n;
  check(
    "not-revoked",
    "Not revoked",
    !revoked,
    revoked ? `revoked ${new Date(Number(record.revokedAt) * 1000).toISOString()} by ${record.revokedBy}` : ""
  );

  // 4. Validity period.
  const t = now.getTime();
  const started = Date.parse(credential.validFrom) <= t;
  const notExpired = !credential.validUntil || Date.parse(credential.validUntil) > t;
  check(
    "validity-period",
    "Inside its validity period",
    started && notExpired,
    `${credential.validFrom} to ${credential.validUntil || "no end date"}`
  );

  // Informational: the issuer's DID today (a later revocation does not void past credentials).
  const issuerController = await chain.didRegistry.controllerOf(record.issuer);
  const issuerActive = issuerController !== ethers.ZeroAddress && (await chain.didRegistry.hasDID(issuerController));

  let status = "valid";
  if (revoked) status = "revoked";
  else if (!started) status = "not-yet-valid";
  else if (!notExpired) status = "expired";
  return result(status, { ...base, signer, onChain, issuerDidActive: issuerActive });
}

module.exports = {
  VC_CONTEXT_V2,
  BLOCKID_CONTEXT,
  PROOF_TYPE,
  STATUS_TYPE,
  CREDENTIAL_TYPES,
  EIP712_TYPES,
  canonicalize,
  credentialHash,
  credentialTypeOf,
  validateClaims,
  buildCredential,
  eip712Domain,
  eip712Message,
  typedDataFor,
  attachProof,
  recoverIssuerKey,
  verifyCredential
};
