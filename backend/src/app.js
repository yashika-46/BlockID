/**
 * Builds the Express app from its dependencies, so tests can pass an in-process chain and
 * an in-memory database.
 */
const express = require("express");
const cookieParser = require("cookie-parser");
const { createAuth } = require("./auth");

function createApp({ db, chain, indexer, vault, config, log = console.error }) {
  const app = express();
  const auth = createAuth({ db, chain, config });

  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store"
    });
    next();
  });
  app.use(express.json({ limit: "64kb" }));
  app.use(cookieParser());

  // State-changing API calls must be JSON. With the SameSite=Strict cookie this blocks
  // cross-site form posts (CSRF).
  app.use("/api", (req, res, next) => {
    if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
      return res.status(415).json({ error: "send JSON" });
    }
    next();
  });

  const deps = { db, chain, indexer, vault, config, auth };
  const metadata = require("./routes/metadata")(deps);

  app.get("/api/health", (req, res) => res.json({ ok: true, db: db.engine }));
  app.use("/api/auth", require("./routes/auth")(deps));
  app.use("/api/audit", require("./routes/audit")(deps));
  app.use("/api/vault", require("./routes/vault")(deps));
  app.use("/api/credentials", require("./routes/credentials")(deps));
  app.use("/api/metadata", metadata.api);
  app.use("/ipfs", metadata.ipfs);
  app.use("/api/public", require("./routes/public")(deps));

  app.use("/api", (req, res) => res.status(404).json({ error: "not found" }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "invalid JSON" });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "request too large" });
    log(err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}

module.exports = { createApp };
