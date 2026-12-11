const { expect } = require("chai");
const { ethers } = require("hardhat");
const request = require("supertest");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { seededPlatform, Role } = require("../helpers/fixtures");
const { closeBackends, startBackend, signIn, siweMessage, didOf } = require("./helpers");

describe("Backend: SIWE login (Phase 3)", function () {
  afterEach(closeBackends);

  // The chain is reset by loadFixture; each test also gets a fresh in-memory database.
  async function fixture() {
    const ctx = await loadFixture(seededPlatform);
    return { ...ctx, ...(await startBackend(ctx)) };
  }

  it("signs in a DID holder and reports the role read live from the chain", async function () {
    const { app, manager } = await fixture();
    const { agent, res } = await signIn(app, manager);
    expect(res.status).to.equal(200);
    expect(res.headers["set-cookie"][0]).to.match(/blockid_session=.*HttpOnly.*SameSite=Strict/i);
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.address).to.equal(manager.address);
    expect(me.body.roleName).to.equal("MANAGER");
  });

  it("gate: a replayed SIWE message is rejected (single-use nonce)", async function () {
    const { app, user } = await fixture();
    const { res, message, signature } = await signIn(app, user);
    expect(res.status).to.equal(200);
    const replay = await request(app).post("/api/auth/verify").send({ message, signature });
    expect(replay.status).to.equal(401);
    expect(replay.body.error).to.match(/nonce/);
    expect(replay.headers["set-cookie"]).to.equal(undefined);
  });

  it("rejects a nonce the server never issued", async function () {
    const { app, user } = await fixture();
    const message = siweMessage(user.address, "madeUpNonce12345");
    const signature = await user.signMessage(message);
    const res = await request(app).post("/api/auth/verify").send({ message, signature });
    expect(res.status).to.equal(401);
  });

  it("rejects an expired nonce", async function () {
    const { app, db, user } = await fixture();
    const { body } = await request(app).get("/api/auth/nonce");
    await db.query("UPDATE siwe_nonces SET expires_at = now() - interval '1 second' WHERE nonce = $1", [body.nonce]);
    const message = siweMessage(user.address, body.nonce);
    const res = await request(app).post("/api/auth/verify").send({ message, signature: await user.signMessage(message) });
    expect(res.status).to.equal(401);
  });

  it("rejects a message for another domain (phishing site)", async function () {
    const { app, user } = await fixture();
    const { res } = await signIn(app, user, { domain: "evil.example", uri: "https://evil.example" });
    expect(res.status).to.equal(401);
    expect(res.body.error).to.match(/domain/);
  });

  it("rejects a message for another chain", async function () {
    const { app, user } = await fixture();
    const { res } = await signIn(app, user, { chainId: 11155111 });
    expect(res.status).to.equal(401);
    expect(res.body.error).to.match(/chain/);
  });

  it("rejects a message signed by someone else", async function () {
    const { app, user, other } = await fixture();
    const { body } = await request(app).get("/api/auth/nonce");
    const message = siweMessage(user.address, body.nonce);
    const res = await request(app).post("/api/auth/verify").send({ message, signature: await other.signMessage(message) });
    expect(res.status).to.equal(401);
  });

  it("rejects an expired SIWE message", async function () {
    const { app, user } = await fixture();
    const { res } = await signIn(app, user, { expirationTime: new Date(Date.now() - 1000).toISOString() });
    expect(res.status).to.equal(401);
  });

  it("refuses sign-in to an address with no DID", async function () {
    const { app, outsider } = await fixture();
    const { res } = await signIn(app, outsider);
    expect(res.status).to.equal(403);
    expect(res.body.error).to.match(/DID/);
  });

  it("reports the DID the session signed in with", async function () {
    const { app, manager } = await fixture();
    const { agent, res } = await signIn(app, manager);
    expect(res.body.did).to.equal(didOf(manager.address));
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.did).to.equal(didOf(manager.address));
  });

  it("accepts the DID in any letter case", async function () {
    const { app, user } = await fixture();
    const did = `did:ethr:0x7a69:${user.address}`; // checksummed hex
    const { res } = await signIn(app, user, { resources: [did] });
    expect(res.status).to.equal(200);
    expect(res.body.did).to.equal(didOf(user.address));
  });

  it("gate: refuses a login message that names no DID", async function () {
    const { app, user } = await fixture();
    const { res } = await signIn(app, user, { resources: undefined });
    expect(res.status).to.equal(400);
    expect(res.body.error).to.match(/must name the DID/);
  });

  it("gate: refuses someone else's DID, even with a valid signature of your own", async function () {
    const { app, user, manager } = await fixture();
    const { res } = await signIn(app, user, { resources: [didOf(manager.address)] });
    expect(res.status).to.equal(403);
    expect(res.body.error).to.match(/controlled by another account/);
  });

  it("gate: refuses a DID that is not registered", async function () {
    const { app, user, outsider } = await fixture();
    const { res } = await signIn(app, user, { resources: [didOf(outsider.address)] });
    expect(res.status).to.equal(403);
    expect(res.body.error).to.match(/not registered/);
  });

  it("gate: refuses a revoked DID", async function () {
    const { app, user, platformCore } = await fixture();
    await platformCore.connect(user).revokeIdentity();
    const { res } = await signIn(app, user);
    expect(res.status).to.equal(403);
    expect(res.body.error).to.match(/not registered or has been revoked/);
  });

  it("after a key rotation the DID signs in with its new controller, not the old key", async function () {
    const { app, user, outsider, platformCore } = await fixture();
    const did = didOf(user.address);
    await platformCore.connect(user).rotateKey(outsider.address, `0x${outsider.address.slice(2)}`);
    const old = await signIn(app, user, { resources: [did] });
    expect(old.res.status).to.equal(403);
    const fresh = await signIn(app, outsider, { resources: [did] });
    expect(fresh.res.status).to.equal(200);
    expect(fresh.res.body.did).to.equal(did);
  });

  it("gate: refuses naming two DIDs", async function () {
    const { app, user, manager } = await fixture();
    const { res } = await signIn(app, user, { resources: [didOf(user.address), didOf(manager.address)] });
    expect(res.status).to.equal(400);
  });

  it("protected routes need a valid session cookie", async function () {
    const { app } = await fixture();
    await request(app).get("/api/auth/me").expect(401);
    await request(app).get("/api/auth/me").set("Cookie", "blockid_session=not.a.jwt").expect(401);
  });

  it("a session signed with another secret is refused", async function () {
    const { app, user } = await fixture();
    const jwt = require("jsonwebtoken");
    const forged = jwt.sign({ sub: user.address }, "attacker-secret", { expiresIn: 900 });
    await request(app).get("/api/auth/me").set("Cookie", `blockid_session=${forged}`).expect(401);
  });

  it("roles are read live: revoking a role on-chain blocks an open session at once", async function () {
    const { app, platformCore, admin, rbacManager } = await fixture();
    const [, , , , , auditor] = await ethers.getSigners();
    await platformCore.connect(auditor).registerIdentity("0x01", "");
    await platformCore.connect(admin).assignRole(auditor.address, Role.AUDITOR);

    const { agent } = await signIn(app, auditor);
    await agent.get("/api/audit").expect(200);

    await platformCore.connect(admin).revokeRole(auditor.address);
    expect(await rbacManager.getRole(auditor.address)).to.equal(Role.NONE);
    await agent.get("/api/audit").expect(403);
  });

  it("logout clears the cookie", async function () {
    const { app, user } = await fixture();
    const { agent } = await signIn(app, user);
    await agent.post("/api/auth/logout").send({}).expect(200);
    await agent.get("/api/auth/me").expect(401);
  });

  it("state-changing API calls must be JSON (CSRF guard)", async function () {
    const { app } = await fixture();
    await request(app).post("/api/auth/verify").type("form").send("message=x&signature=y").expect(415);
  });
});
