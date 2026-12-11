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

// Local development: the Vite dev server starts on 3000 but moves to 3001, 3002, ... when
// that port is busy, and `vite preview` uses 4173/5173. Only loopback hosts are listed, so
// a page on any other site still cannot reuse a login message (EIP-4361 domain binding).
const DEFAULT_SIWE_DOMAINS =
  "localhost:3000-3010,127.0.0.1:3000-3010,localhost:5173,127.0.0.1:5173,localhost:4173,127.0.0.1:4173";

const MAX_PORT_RANGE = 100;

/**
 * Parses SIWE_DOMAINS: a comma-separated list of host[:port] entries, where the port may be
 * a range such as localhost:3000-3010. Ranges are expanded into exact entries, so the login
 * check stays an exact match on host:port.
 */
function parseSiweDomains(raw) {
  const out = [];
  for (const entry of String(raw).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    const range = /^(.+):(\d+)-(\d+)$/.exec(entry);
    if (!range) {
      if (/[\s/]/.test(entry)) throw new Error(`SIWE_DOMAINS entry "${entry}" must be host or host:port`);
      out.push(entry);
      continue;
    }
    const [, host, from, to] = range;
    const lo = Number(from);
    const hi = Number(to);
    if (lo < 1 || hi > 65535 || lo > hi || hi - lo >= MAX_PORT_RANGE) {
      throw new Error(`SIWE_DOMAINS range "${entry}" must be low-high, at most ${MAX_PORT_RANGE} ports`);
    }
    for (let port = lo; port <= hi; port++) out.push(`${host}:${port}`);
  }
  return [...new Set(out)];
}

function loadConfig() {
  return {
    port: intEnv("BACKEND_PORT", 4000),
    host: process.env.BACKEND_HOST || "127.0.0.1",
    rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
    databaseUrl: process.env.DATABASE_URL || "",
    pgliteDir: process.env.PGLITE_DIR || path.join(DATA_DIR, "pglite"),
    // The frontend origin(s) users sign in from (EIP-4361 domain = host[:port]). Set it to
    // the real site (for example blockid.example.org) for anything that is not a local demo.
    siweDomains: parseSiweDomains(process.env.SIWE_DOMAINS || DEFAULT_SIWE_DOMAINS),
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

module.exports = { loadConfig, parseSiweDomains, DEFAULT_SIWE_DOMAINS, DATA_DIR };
