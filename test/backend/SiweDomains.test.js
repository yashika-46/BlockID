const { expect } = require("chai");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { seededPlatform } = require("../helpers/fixtures");
const { closeBackends, startBackend, signIn } = require("./helpers");
const { parseSiweDomains, DEFAULT_SIWE_DOMAINS } = require("../../backend/src/config");

describe("Backend: SIWE domain allow-list", function () {
  describe("parseSiweDomains", function () {
    it("keeps exact entries and expands a port range into exact host:port entries", function () {
      expect(parseSiweDomains("blockid.example.org, localhost:3000-3002")).to.deep.equal([
        "blockid.example.org",
        "localhost:3000",
        "localhost:3001",
        "localhost:3002"
      ]);
    });

    it("the local default covers Vite's fallback ports on loopback only", function () {
      const d = parseSiweDomains(DEFAULT_SIWE_DOMAINS);
      for (const ok of ["localhost:3000", "localhost:3001", "127.0.0.1:3010", "localhost:5173", "localhost:4173"]) {
        expect(d, ok).to.include(ok);
      }
      for (const bad of ["localhost:3011", "localhost:4000", "localhost", "evil.example", "0.0.0.0:3000"]) {
        expect(d, bad).to.not.include(bad);
      }
      expect(d.every((x) => x.startsWith("localhost:") || x.startsWith("127.0.0.1:"))).to.equal(true);
    });

    it("refuses reversed, out-of-range or oversized port ranges and malformed entries", function () {
      expect(() => parseSiweDomains("localhost:3010-3000")).to.throw(/range/);
      expect(() => parseSiweDomains("localhost:65530-65540")).to.throw(/range/);
      expect(() => parseSiweDomains("localhost:1000-2000")).to.throw(/at most/);
      expect(() => parseSiweDomains("http://localhost:3000/")).to.throw(/host:port/);
    });
  });

  describe("login with the local default", function () {
    afterEach(closeBackends);

    async function fixture(siweDomains) {
      const ctx = await loadFixture(seededPlatform);
      return { ...ctx, ...(await startBackend(ctx, { config: { siweDomains } })) };
    }

    for (const host of ["localhost:3001", "127.0.0.1:3005", "localhost:5173"]) {
      it(`accepts a login from ${host} (Vite on another local port)`, async function () {
        const { app, admin } = await fixture(parseSiweDomains(DEFAULT_SIWE_DOMAINS));
        const { res } = await signIn(app, admin, { domain: host, uri: `http://${host}` });
        expect(res.status).to.equal(200);
      });
    }

    for (const host of ["localhost:3011", "evil.localhost:3001", "evil.example", "127.0.0.2:3000"]) {
      it(`still rejects ${host}`, async function () {
        const { app, user } = await fixture(parseSiweDomains(DEFAULT_SIWE_DOMAINS));
        const { res } = await signIn(app, user, { domain: host, uri: `http://${host}` });
        expect(res.status).to.equal(401);
        expect(res.body.error).to.match(/domain .* is not accepted/);
        expect(res.headers["set-cookie"]).to.equal(undefined);
      });
    }

    it("a production list (SIWE_DOMAINS set) accepts only the listed site, not localhost", async function () {
      const { app, user } = await fixture(parseSiweDomains("blockid.example.org"));
      const local = await signIn(app, user, { domain: "localhost:3001", uri: "http://localhost:3001" });
      expect(local.res.status).to.equal(401);
      const site = await signIn(app, user, { domain: "blockid.example.org", uri: "https://blockid.example.org" });
      expect(site.res.status).to.equal(200);
    });

    it("the error tells the developer how to allow the address", async function () {
      const { app, user } = await fixture(parseSiweDomains("blockid.example.org"));
      const { res } = await signIn(app, user, { domain: "localhost:3001", uri: "http://localhost:3001" });
      expect(res.body.error).to.match(/SIWE_DOMAINS/);
    });
  });
});
