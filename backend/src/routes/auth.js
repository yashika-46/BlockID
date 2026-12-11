const express = require("express");

module.exports = function authRoutes({ auth, chain }) {
  const r = express.Router();

  r.get("/nonce", async (req, res, next) => {
    try {
      res.json({ nonce: await auth.issueNonce() });
    } catch (e) {
      next(e);
    }
  });

  r.post("/verify", async (req, res, next) => {
    try {
      const { address, did, standing } = await auth.verifyLogin(req.body?.message, req.body?.signature);
      auth.issueSession(res, address);
      res.json({ address, did, role: standing.role, roleName: standing.roleName, hasDID: standing.hasDID });
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      next(e);
    }
  });

  r.post("/logout", (req, res) => {
    auth.clearSession(res);
    res.json({ ok: true });
  });

  r.get("/me", auth.authenticate, async (req, res, next) => {
    try {
      const [s, did] = await Promise.all([chain.standingOf(req.user.address), chain.didOf(req.user.address)]);
      res.json({ address: s.address, did, role: s.role, roleName: s.roleName, hasDID: s.hasDID });
    } catch (e) {
      next(e);
    }
  });

  return r;
};
