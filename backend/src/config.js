/**
 * Backend settings, from environment variables (see backend/.env.example). Everything has
 * a local default, so `npm run backend` works with no setup. Secrets that are not given
 * are generated once and kept in backend/data/, which is gitignored.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = path.join(__dirname, "../data");

function secretFile(name, bytes) {
  const file = path.join(DATA_DIR, name);
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8").trim();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const value = crypto.randomBytes(bytes).toString("hex");
  fs.writeFileSync(file, value + "\n", { mode: 0o600 });
  return value;
}

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number, got "${raw}"`);
  return n;
}

function loadConfig() {
  return {
    port: intEnv("BACKEND_PORT", 4000),
    host: process.env.BACKEND_HOST || "127.0.0.1",
    rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
    databaseUrl: process.env.DATABASE_URL || "",
    pgliteDir: process.env.PGLITE_DIR || path.join(DATA_DIR, "pglite"),
    // The frontend origin(s) users sign in from (EIP-4361 domain = host[:port]).
    siweDomains: (process.env.SIWE_DOMAINS || "localhost:3000,127.0.0.1:3000")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    jwtSecret: process.env.JWT_SECRET || secretFile("jwt-secret", 32),
    vaultMasterKey: process.env.VAULT_MASTER_KEY || secretFile("vault-master.key", 32),
    sessionTtlSeconds: intEnv("SESSION_TTL_SECONDS", 15 * 60),
    nonceTtlSeconds: intEnv("NONCE_TTL_SECONDS", 5 * 60),
    confirmations: intEnv("INDEXER_CONFIRMATIONS", 5),
    pollMs: intEnv("INDEXER_POLL_MS", 2000),
    secureCookies: process.env.SECURE_COOKIES === "true",
    seedIpfsDir: path.join(__dirname, "../../frontend/public/ipfs")
  };
}

module.exports = { loadConfig, DATA_DIR };
