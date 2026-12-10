-- BlockID off-chain store (Phase 3). Runs unchanged on PostgreSQL 16 and on PGlite.
-- Every statement is idempotent, so the schema is applied on each start.

-- SIWE login nonces: single use, five-minute life.
CREATE TABLE IF NOT EXISTS siwe_nonces (
  nonce       TEXT PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);

-- Indexer cursor: the last block whose events are final (confirmed), and its hash, which
-- is checked on every poll to notice a chain reset or a reorg deeper than the window.
CREATE TABLE IF NOT EXISTS indexer_state (
  id               INTEGER PRIMARY KEY CHECK (id = 1),
  chain_id         BIGINT NOT NULL,
  core_address     TEXT NOT NULL,
  confirmed_block  BIGINT NOT NULL,
  confirmed_hash   TEXT,
  head_block       BIGINT NOT NULL DEFAULT 0,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- PlatformCore AuditEntry events. `confirmed` is false for rows in the reorg window;
-- those rows are rebuilt from the chain on every poll until they are deep enough.
CREATE TABLE IF NOT EXISTS audit_entries (
  tx_hash       TEXT NOT NULL,
  log_index     INTEGER NOT NULL,
  block_number  BIGINT NOT NULL,
  block_hash    TEXT NOT NULL,
  entry_id      BIGINT NOT NULL,
  action        INTEGER NOT NULL,
  action_name   TEXT NOT NULL,
  actor         TEXT NOT NULL,
  subject       TEXT NOT NULL,
  token_id      TEXT,
  did           TEXT NOT NULL,
  details       TEXT NOT NULL,
  ts            BIGINT NOT NULL,
  confirmed     BOOLEAN NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS audit_entries_block ON audit_entries (block_number DESC, log_index DESC);
CREATE INDEX IF NOT EXISTS audit_entries_actor ON audit_entries (actor);
CREATE INDEX IF NOT EXISTS audit_entries_subject ON audit_entries (subject);
CREATE INDEX IF NOT EXISTS audit_entries_token ON audit_entries (token_id);

-- AssetNFT ERC-721 Transfer events (mints and approved transfers).
CREATE TABLE IF NOT EXISTS token_transfers (
  tx_hash       TEXT NOT NULL,
  log_index     INTEGER NOT NULL,
  block_number  BIGINT NOT NULL,
  block_hash    TEXT NOT NULL,
  token_id      TEXT NOT NULL,
  from_address  TEXT NOT NULL,
  to_address    TEXT NOT NULL,
  confirmed     BOOLEAN NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS token_transfers_token ON token_transfers (token_id);
CREATE INDEX IF NOT EXISTS token_transfers_to ON token_transfers (to_address);

-- Public token metadata, addressed by its IPFS CID (replaces a paid pinning service).
CREATE TABLE IF NOT EXISTS metadata_objects (
  cid           TEXT PRIMARY KEY,
  content_hash  TEXT NOT NULL,
  body          TEXT NOT NULL,
  uploaded_by   TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Encrypted personal-data vault. Each record has its own AES-256-GCM data key, stored
-- wrapped by the master key. Erasure deletes the ciphertext, the wrapped key and the salt,
-- and keeps only the commitment hash, which can no longer be linked to any readable data.
CREATE TABLE IF NOT EXISTS vault_records (
  id            TEXT PRIMARY KEY,
  subject       TEXT NOT NULL,
  label         TEXT NOT NULL,
  commitment    TEXT NOT NULL,
  ciphertext    TEXT,
  iv            TEXT,
  auth_tag      TEXT,
  wrapped_key   TEXT,
  key_version   INTEGER NOT NULL DEFAULT 1,
  created_by    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  erased_at     TIMESTAMPTZ,
  erased_by     TEXT
);
CREATE INDEX IF NOT EXISTS vault_records_subject ON vault_records (subject);

-- Who touched which vault record, and how (append-only from the API).
CREATE TABLE IF NOT EXISTS vault_access_log (
  id          BIGSERIAL PRIMARY KEY,
  record_id   TEXT NOT NULL,
  subject     TEXT NOT NULL,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Phase 4: Verifiable Credentials issued through the backend. Only the hash is on-chain
-- (CredentialRegistry). The document itself holds personal claims, so it is stored
-- encrypted exactly like a vault record (per-row data key wrapped by the master key, bound
-- to id and subject). Status (anchored, revoked) is never cached here: it is read live
-- from the chain.
--   id          credential hash (0x…), the value anchored on-chain
--   subject     holder's DID identity address (stable across key rotation)
--   created_by  issuer's key (the Manager or Admin who drafted and signed it)
--   signed      false for a draft waiting for the issuer's EIP-712 signature
CREATE TABLE IF NOT EXISTS vc_credentials (
  id               TEXT PRIMARY KEY,
  vc_id            TEXT NOT NULL,
  subject          TEXT NOT NULL,
  subject_did      TEXT NOT NULL,
  issuer_did       TEXT NOT NULL,
  credential_type  TEXT NOT NULL,
  valid_from       TEXT NOT NULL,
  valid_until      TEXT,
  commitment       TEXT NOT NULL,
  ciphertext       TEXT NOT NULL,
  iv               TEXT NOT NULL,
  auth_tag         TEXT NOT NULL,
  wrapped_key      TEXT NOT NULL,
  signed           BOOLEAN NOT NULL DEFAULT false,
  created_by       TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  signed_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS vc_credentials_subject ON vc_credentials (subject);
CREATE INDEX IF NOT EXISTS vc_credentials_created_by ON vc_credentials (created_by);
