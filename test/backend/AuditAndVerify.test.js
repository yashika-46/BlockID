const { expect } = require("chai");
const { ethers } = require("hardhat");
const request = require("supertest");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { seededPlatform, Role } = require("../helpers/fixtures");
const { prepareMetadata } = require("../../scripts/lib/metadata");
const { closeBackends, startBackend, signIn } = require("./helpers");

describe("Backend: audit dashboard, metadata store and public verifier (Phase 3)", function () {
  afterEach(closeBackends);

  async function fixture() {
    const ctx = await loadFixture(seededPlatform);
    const backend = await startBackend(ctx);
    const [, , , , , auditor] = await ethers.getSigners();
    await ctx.platformCore.connect(auditor).registerIdentity("0x01", "");
    await ctx.platformCore.connect(ctx.admin).assignRole(auditor.address, Role.AUDITOR);
    return { ...ctx, ...backend, auditor };
  }

  /** Mints an asset to `user`, moves it to `other` with Manager approval, then indexes. */
  async function assetWithHistory(ctx) {
    const { app, platformCore, manager, user, other, indexer } = ctx;
    const meta = prepareMetadata({ name: "Laptop BLK-0042", category: "Hardware", tokenType: "ASSET" });
    const { agent } = await signIn(app, manager);
    const upload = await agent.post("/api/metadata").send({ json: meta.json }).expect(201);
    expect(upload.body.cid).to.equal(meta.cid);
    expect(upload.body.contentHash).to.equal(meta.contentHash);

    await platformCore.connect(manager).mintAsset(user.address, meta.cid, meta.contentHash);
    await platformCore.connect(user).requestTransfer(0, other.address);
    await platformCore.connect(manager).approveTransfer(0);
    await indexer.poll();
    return meta;
  }

  describe("audit dashboard API", function () {
    it("Admin and Auditor can read it; Manager and User cannot", async function () {
      const { app, indexer, admin, auditor, manager, user } = await fixture();
      await indexer.poll();
      for (const s of [admin, auditor]) {
        const { agent } = await signIn(app, s);
        const res = await agent.get("/api/audit").expect(200);
        expect(res.body.total).to.be.greaterThan(0);
        expect(res.body.indexer.confirmations).to.equal(0);
      }
      for (const s of [manager, user]) {
        const { agent } = await signIn(app, s);
        await agent.get("/api/audit").expect(403);
      }
      await request(app).get("/api/audit").expect(401);
    });

    it("filters by action, address and token, newest first", async function () {
      const ctx = await fixture();
      await assetWithHistory(ctx);
      const { agent } = await signIn(ctx.app, ctx.auditor);

      const roles = await agent.get("/api/audit?action=ROLE_ASSIGNED").expect(200);
      expect(roles.body.entries.every((e) => e.actionName === "ROLE_ASSIGNED")).to.equal(true);
      expect(roles.body.total).to.equal(4);

      const token = await agent.get("/api/audit?tokenId=0").expect(200);
      expect(token.body.entries.map((e) => e.actionName)).to.deep.equal([
        "TRANSFER_APPROVED",
        "TRANSFER_REQUESTED",
        "ASSET_MINTED"
      ]);

      const byUser = await agent.get(`/api/audit?address=${ctx.user.address}`).expect(200);
      expect(byUser.body.entries.every((e) => e.actor === ctx.user.address || e.subject === ctx.user.address)).to.equal(true);

      await agent.get("/api/audit?action=NOT_AN_ACTION").expect(400);
      await agent.get("/api/audit?address=0x123").expect(400);
    });

    it("exports CSV with spreadsheet formulas neutralised", async function () {
      const { app, indexer, platformCore, manager, user, auditor } = await fixture();
      // The CID is free text chosen by the minter and lands in AuditEntry.details.
      await platformCore.connect(manager).mintAsset(user.address, '=HYPERLINK("http://evil")', ethers.id("x"));
      await indexer.poll();
      const { agent } = await signIn(app, auditor);
      const res = await agent.get("/api/audit/export.csv").expect(200);
      expect(res.headers["content-type"]).to.match(/text\/csv/);
      const lines = res.text.trim().split("\n");
      expect(lines[0]).to.match(/^entryId,action/);
      expect(lines.at(-1)).to.include("ASSET_MINTED");
      expect(lines.at(-1)).to.include(`"'=HYPERLINK(""http://evil"")"`);
    });
  });

  describe("metadata store", function () {
    it("serves uploaded metadata by CID, publicly, like an IPFS gateway", async function () {
      const ctx = await fixture();
      const meta = await assetWithHistory(ctx);
      const res = await request(ctx.app).get(`/ipfs/${meta.cid}.json`).expect(200);
      expect(res.text).to.equal(meta.json);
      await request(ctx.app).get(`/ipfs/${"b" + "a".repeat(58)}`).expect(404);
      await request(ctx.app).get("/ipfs/not-a-cid").expect(400);
    });

    it("only Managers and the Admin can upload", async function () {
      const { app, user } = await fixture();
      const { agent } = await signIn(app, user);
      await agent.post("/api/metadata").send({ json: "{}" }).expect(403);
    });
  });

  describe("public verifier", function () {
    it("gate: shows a token's owner DID, status and full history with no login", async function () {
      const ctx = await fixture();
      await assetWithHistory(ctx);
      const res = await request(ctx.app).get("/api/public/tokens/0").expect(200);
      expect(res.body.tokenType).to.equal("ASSET");
      expect(res.body.owner).to.equal(ctx.other.address);
      expect(res.body.ownerDID).to.equal((await ctx.didRegistry.getDIDDocument(ctx.other.address)).did);
      expect(res.body.revoked).to.equal(false);
      expect(res.body.metadataStatus).to.equal("verified");
      expect(res.body.metadata.name).to.equal("Laptop BLK-0042");
      expect(res.body.history.map((h) => h.action)).to.deep.equal([
        "ASSET_MINTED",
        "TRANSFER_REQUESTED",
        "TRANSFER_APPROVED"
      ]);
      expect(res.body.transfers.map((t) => t.to)).to.deep.equal([ctx.user.address, ctx.other.address]);
    });

    it("shows a revoked, soulbound credential as such", async function () {
      const { app, indexer, platformCore, manager, user } = await fixture();
      const meta = prepareMetadata({ name: "Clearance", tokenType: "CREDENTIAL" });
      await platformCore.connect(manager).mintCredential(user.address, meta.cid, meta.contentHash);
      await platformCore.connect(manager).revokeToken(0);
      await indexer.poll();
      const res = await request(app).get("/api/public/tokens/0").expect(200);
      expect(res.body.tokenType).to.equal("CREDENTIAL");
      expect(res.body.soulbound).to.equal(true);
      expect(res.body.revoked).to.equal(true);
      expect(res.body.metadataStatus).to.equal("unavailable"); // never uploaded
      expect(res.body.history.at(-1).action).to.equal("TOKEN_REVOKED");
    });

    it("answers 404 for a token that does not exist and 400 for junk", async function () {
      const { app } = await fixture();
      await request(app).get("/api/public/tokens/999").expect(404);
      await request(app).get("/api/public/tokens/abc").expect(400);
    });
  });
});
