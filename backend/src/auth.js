/**
 * Sign-In with Ethereum (EIP-4361) and the session cookie.
 *
 *  - GET  /api/auth/nonce   issues a random nonce, valid once, for 5 minutes.
 *  - POST /api/auth/verify  checks the signed message: signature, domain, chain ID,
 *    expiry, then consumes the nonce atomically (a replayed message finds it used), then
 *    requires an active DID (or the admin seat). On success it sets a 15-minute JWT in an
 *    httpOnly, SameSite=Strict cookie.
 *
 * The JWT only says who signed in. Roles are never taken from it: every protected route
 * reads the caller's role live from RBACManager (requireRole), so a revoked role or DID
 * stops working at once, not when the cookie expires.
 */
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { SiweMessage, generateNonce } = require("siwe");
const { ethers } = require("ethers");

const COOKIE = "blockid_session";

function createAuth({ db, chain, config }) {
  const nonceTtlMs = config.nonceTtlSeconds * 1000;
  const sessionTtl = config.sessionTtlSeconds;

  async function issueNonce() {
    const nonce = generateNonce();
    await db.query("INSERT INTO siwe_nonces (nonce, expires_at) VALUES ($1, $2)", [
      nonce,
      new Date(Date.now() + nonceTtlMs)
    ]);
    // Housekeeping: drop nonces that can no longer be used.
    await db.query("DELETE FROM siwe_nonces WHERE expires_at < now() - interval '1 day'");
    return nonce;
  }

  /** Marks the nonce used. True only for the first use of a live nonce. */
  async function consumeNonce(nonce) {
    const { rows } = await db.query(
      `UPDATE siwe_nonces SET used_at = now()
       WHERE nonce = $1 AND used_at IS NULL AND expires_at > now()
       RETURNING nonce`,
      [nonce]
    );
    return rows.length === 1;
  }

  /** Verifies a SIWE login. Returns { address } or throws an Error with .status. */
  async function verifyLogin(messageText, signature) {
    const fail = (status, message) => Object.assign(new Error(message), { status });
    if (typeof messageText !== "string" || typeof signature !== "string") {
      throw fail(400, "message and signature are required");
    }
    let message;
    try {
      message = new SiweMessage(messageText);
    } catch {
      throw fail(400, "not a valid EIP-4361 message");
    }
    if (!config.siweDomains.includes(String(message.domain).toLowerCase())) {
      throw fail(
        401,
        `domain ${message.domain} is not accepted. Open the app at an allowed address, or add ` +
          `${message.domain} to SIWE_DOMAINS in backend/.env and restart the backend`
      );
    }
    const chainId = await chain.chainId();
    if (Number(message.chainId) !== chainId) {
      throw fail(401, `wrong chain: expected ${chainId}`);
    }
    const result = await message.verify(
      { signature, domain: message.domain, nonce: message.nonce },
      { suppressExceptions: true }
    );
    if (!result.success) {
      throw fail(401, `signature check failed: ${result.error?.type || "invalid"}`);
    }
    // Only after the signature is good, so nobody can burn other people's nonces.
    if (!(await consumeNonce(message.nonce))) {
      throw fail(401, "nonce is unknown, expired or already used");
    }
    const address = ethers.getAddress(message.address);
    const standing = await chain.standingOf(address);
    if (!standing.hasDID && !standing.isAdmin) {
      throw fail(403, "register a DID before signing in");
    }
    return { address, standing };
  }

  function issueSession(res, address) {
    const token = jwt.sign({ sub: address }, config.jwtSecret, {
      algorithm: "HS256",
      expiresIn: sessionTtl,
      jwtid: crypto.randomUUID()
    });
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: config.secureCookies,
      maxAge: sessionTtl * 1000,
      path: "/"
    });
  }

  function clearSession(res) {
    res.clearCookie(COOKIE, { path: "/", httpOnly: true, sameSite: "strict", secure: config.secureCookies });
  }

  /** Middleware: requires a valid session; sets req.user = { address }. */
  function authenticate(req, res, next) {
    const token = req.cookies?.[COOKIE];
    if (!token) return res.status(401).json({ error: "sign in first" });
    try {
      const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
      req.user = { address: ethers.getAddress(payload.sub) };
      next();
    } catch {
      clearSession(res);
      res.status(401).json({ error: "session expired; sign in again" });
    }
  }

  /**
   * Middleware: requires one of `roles`, read live from the chain. Deny by default.
   * Sets req.standing.
   */
  function requireRole(roles) {
    return [
      authenticate,
      async (req, res, next) => {
        try {
          const standing = await chain.standingOf(req.user.address);
          req.standing = standing;
          if (!roles.includes(standing.role)) {
            return res.status(403).json({ error: "your role does not allow this" });
          }
          next();
        } catch (e) {
          next(e);
        }
      }
    ];
  }

  return { issueNonce, verifyLogin, issueSession, clearSession, authenticate, requireRole, COOKIE };
}

module.exports = { createAuth, COOKIE };
