/**
 * Phase 4: W3C Verifiable Credentials end to end. A Manager drafts a VC 2.0 credential
 * through the API, signs its EIP-712 typed data with a real key, anchors the hash through
 * PlatformCore, the holder downloads it, and anyone verifies it on the public API.
 */
const { expect } = require("chai");
const { ethers } = require("hardhat");
const request = require("supertest");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { seededPlatform, Role } = require("../helpers/fixtures");
const { closeBackends, startBackend, signIn } = require("./helpers");
const vc = require("../../backend/src/vc");

const CLAIMS = { employeeName: "Asha Rao", department: "Security Operations", clearanceLevel: 2 };

/** Signs the typed data returned by the API, the way MetaMask's eth_signTypedData_v4 does. */
async function signTyped(signer, typedData) {
  // eslint-disable-next-line no-unused-vars
  const { EIP712Domain, ...types } = typedData.types;
  return signer.signTypedData(typedData.domain, types, typedData.message);
}

describe("Backend: Verifiable Credentials (Phase 4)", function () {
  afterEach(closeBackends);

  async function fixture() {
    const ctx = await loadFixture(seededPlatform);
    const backend = await startBackend(ctx);
    const [, , , , , auditor] = await ethers.getSigners();
    await ctx.platformCore.connect(auditor).registerIdentity("0x01", "");
    await ctx.platformCore.connect(ctx.admin).assignRole(auditor.address, Role.AUDITOR);
    return { ...ctx, ...backend, auditor };
  }

  /** Draft, sign, attach proof, anchor. Returns { credential, hash, manager agent }. */
  async function issue(ctx, { issuer = ctx.manager, holder = ctx.user, body = {} } = {}) {
    const { agent } = await signIn(ctx.app, issuer);
    const draft = await agent
      .post("/api/credentials")
      .send({ subject: holder.address, credentialType: "SecurityClearanceCredential", claims: CLAIMS, ...body })
      .expect(201);
    const { credentialHash: hash, typedData } = draft.body;
    const signature = await signTyped(issuer, typedData);
    const signed = await agent.post(`/api/credentials/${hash}/proof`).send({ signature }).expect(200);
    expect(signed.body.anchored).to.equal(false);
    await ctx.platformCore.connect(issuer).anchorCredential(hash, holder.address);
    return { credential: signed.body.credential, hash, agent, draft: draft.body };
  }

  const verify = (app, credential) => request(app).post("/api/public/credentials/verify").send({ credential }).expect(200);

  it("issues a VC 2.0 credential that verifies publicly", async function () {
    const ctx = await fixture();
    const { credential, hash, draft } = await issue(ctx);

    const issuerDid = (await ctx.didRegistry.getDIDDocument(ctx.manager.address)).did;
    const holderDid = (await ctx.didRegistry.getDIDDocument(ctx.user.address)).did;
    expect(credential["@context"][0]).to.equal("https://www.w3.org/ns/credentials/v2");
    expect(credential.type).to.deep.equal(["VerifiableCredential", "SecurityClearanceCredential"]);
    expect(credential.issuer).to.equal(issuerDid);
    expect(credential.credentialSubject).to.deep.equal({ id: holderDid, ...CLAIMS });
    expect(credential.id).to.match(/^urn:uuid:/);
    expect(credential.proof.type).to.equal(vc.PROOF_TYPE);
    expect(credential.proof.verificationMethod).to.equal(`${issuerDid}#controller`);
    expect(credential.proof.eip712.domain.verifyingContract).to.equal(await ctx.credentialRegistry.getAddress());
    expect(vc.credentialHash(credential)).to.equal(hash);
    // The wallet shows readable fields, not just a hash.
    expect(draft.typedData.message).to.include({ issuer: issuerDid, subject: holderDid, credentialType: "SecurityClearanceCredential" });

    await ctx.indexer.poll();
    const res = await verify(ctx.app, credential);
    expect(res.body.status).to.equal("valid");
    expect(res.body.valid).to.equal(true);
    expect(res.body.checks.every((c) => c.ok)).to.equal(true);
    expect(res.body.signer).to.equal(ctx.manager.address);
    expect(res.body.issuerDidActive).to.equal(true);
    expect(res.body.history.map((h) => h.action)).to.deep.equal(["VC_ANCHORED"]);

    const status = await request(ctx.app).get(`/api/public/credentials/${hash}`).expect(200);
    expect(status.body).to.include({ status: "anchored", issuer: issuerDid, subject: holderDid });
    expect(JSON.stringify(status.body)).to.not.include("Asha");
  });

  it("the holder downloads it; staff see a summary without claims", async function () {
    const ctx = await fixture();
    const { hash } = await issue(ctx);
    const { agent: holder } = await signIn(ctx.app, ctx.user);
    const mine = await holder.get("/api/credentials/mine").expect(200);
    expect(mine.body.credentials).to.have.length(1);
    expect(mine.body.credentials[0]).to.include({ credentialHash: hash, anchored: true, revoked: false });
    expect(mine.body.credentials[0].credential.credentialSubject.employeeName).to.equal("Asha Rao");

    const { agent: other } = await signIn(ctx.app, ctx.other);
    expect((await other.get("/api/credentials/mine").expect(200)).body.credentials).to.have.length(0);

    const { agent: admin } = await signIn(ctx.app, ctx.admin);
    const issued = await admin.get("/api/credentials/issued").expect(200);
    expect(issued.body.credentials[0]).to.include({ credentialHash: hash, anchored: true, issuedBy: ctx.manager.address });
    expect(JSON.stringify(issued.body)).to.not.include("Asha");

    const { agent: user } = await signIn(ctx.app, ctx.user);
    await user.get("/api/credentials/issued").expect(403);
  });

  it("stores the document encrypted, never the claims in plain text", async function () {
    const ctx = await fixture();
    await issue(ctx);
    const { rows } = await ctx.db.query("SELECT * FROM vc_credentials");
    expect(rows).to.have.length(1);
    expect(JSON.stringify(rows)).to.not.include("Asha");
    expect(JSON.stringify(rows)).to.not.include("Security Operations");
  });

  it("a changed claim no longer verifies", async function () {
    const ctx = await fixture();
    const { credential } = await issue(ctx);
    const forged = structuredClone(credential);
    forged.credentialSubject.clearanceLevel = 5;
    const res = await verify(ctx.app, forged);
    expect(res.body.valid).to.equal(false);
    expect(res.body.status).to.equal("not-anchored");
  });

  it("a proof signed by another key is rejected, even for an anchored hash", async function () {
    const ctx = await fixture();
    const { credential, draft } = await issue(ctx);
    const forged = structuredClone(credential);
    forged.proof.proofValue = await signTyped(ctx.other, draft.typedData);
    const res = await verify(ctx.app, forged);
    expect(res.body.status).to.equal("invalid");
    expect(res.body.checks.find((c) => c.id === "issuer-key").ok).to.equal(false);
  });

  it("a proof for another chain or registry is rejected", async function () {
    const ctx = await fixture();
    const { credential } = await issue(ctx);
    const forged = structuredClone(credential);
    forged.proof.eip712.domain.verifyingContract = ctx.other.address;
    const res = await verify(ctx.app, forged);
    expect(res.body.status).to.equal("invalid");
    expect(res.body.checks.find((c) => c.id === "proof-domain").ok).to.equal(false);
  });

  it("revocation on-chain shows at once, for the verifier and the holder", async function () {
    const ctx = await fixture();
    const { credential, hash } = await issue(ctx);
    await ctx.platformCore.connect(ctx.admin).revokeCredential(hash);
    await ctx.indexer.poll();

    const res = await verify(ctx.app, credential);
    expect(res.body.status).to.equal("revoked");
    expect(res.body.valid).to.equal(false);
    expect(res.body.onChain.revokedBy).to.equal(ctx.admin.address);
    expect(res.body.history.map((h) => h.action)).to.deep.equal(["VC_ANCHORED", "VC_REVOKED"]);

    const { agent } = await signIn(ctx.app, ctx.user);
    const mine = await agent.get("/api/credentials/mine").expect(200);
    expect(mine.body.credentials[0].revoked).to.equal(true);
  });

  it("an expired credential is reported as expired", async function () {
    const ctx = await fixture();
    const validUntil = new Date((await time.latest()) * 1000 + 3600 * 1000).toISOString();
    const { credential } = await issue(ctx, { body: { validUntil } });
    expect((await verify(ctx.app, credential)).body.status).to.equal("valid");
    await time.increase(2 * 3600);
    const res = await verify(ctx.app, credential);
    expect(res.body.status).to.equal("expired");
  });

  it("a signed but never anchored credential does not verify", async function () {
    const ctx = await fixture();
    const { agent } = await signIn(ctx.app, ctx.manager);
    const draft = await agent
      .post("/api/credentials")
      .send({ subject: ctx.user.address, credentialType: "EmploymentCredential", claims: CLAIMS })
      .expect(201);
    const signature = await signTyped(ctx.manager, draft.body.typedData);
    const signed = await agent.post(`/api/credentials/${draft.body.credentialHash}/proof`).send({ signature }).expect(200);
    const res = await verify(ctx.app, signed.body.credential);
    expect(res.body.status).to.equal("not-anchored");
  });

  it("only Managers and the Admin draft, only for a DID holder, with valid claims", async function () {
    const ctx = await fixture();
    const body = { subject: ctx.user.address, credentialType: "EmploymentCredential", claims: CLAIMS };
    for (const s of [ctx.user, ctx.auditor]) {
      const { agent } = await signIn(ctx.app, s);
      await agent.post("/api/credentials").send(body).expect(403);
    }
    await request(ctx.app).post("/api/credentials").send(body).expect(401);

    const { agent } = await signIn(ctx.app, ctx.manager);
    await agent.post("/api/credentials").send({ ...body, subject: ctx.outsider.address }).expect(400);
    await agent.post("/api/credentials").send({ ...body, credentialType: "Nope" }).expect(400);
    await agent.post("/api/credentials").send({ ...body, claims: {} }).expect(400);
    await agent.post("/api/credentials").send({ ...body, claims: { id: "did:evil" } }).expect(400);
    await agent.post("/api/credentials").send({ ...body, claims: { nested: { a: 1 } } }).expect(400);
    await agent.post("/api/credentials").send({ ...body, validUntil: "2000-01-01T00:00:00Z" }).expect(400);
  });

  it("only the drafting issuer can attach a proof, and only with their own key", async function () {
    const ctx = await fixture();
    const { agent } = await signIn(ctx.app, ctx.manager);
    const draft = await agent
      .post("/api/credentials")
      .send({ subject: ctx.user.address, credentialType: "EmploymentCredential", claims: CLAIMS })
      .expect(201);
    const hash = draft.body.credentialHash;

    // Signed by someone else.
    const wrong = await signTyped(ctx.other, draft.body.typedData);
    await agent.post(`/api/credentials/${hash}/proof`).send({ signature: wrong }).expect(400);

    // The Admin cannot sign the Manager's draft.
    const { agent: admin } = await signIn(ctx.app, ctx.admin);
    const adminSig = await signTyped(ctx.admin, draft.body.typedData);
    await admin.post(`/api/credentials/${hash}/proof`).send({ signature: adminSig }).expect(404);

    await agent.post(`/api/credentials/${hash}/proof`).send({ signature: "0x1234" }).expect(400);
    await agent.post("/api/credentials/0xabc/proof").send({ signature: wrong }).expect(400);
  });

  it("rejects input that is not a credential", async function () {
    const ctx = await fixture();
    await request(ctx.app).post("/api/public/credentials/verify").send({}).expect(400);
    const res = await verify(ctx.app, { hello: "world" });
    expect(res.body.status).to.equal("invalid");
    await request(ctx.app).get("/api/public/credentials/0x1234").expect(400);
    await request(ctx.app).get(`/api/public/credentials/${ethers.id("unknown")}`).expect(404);
  });

  describe("vc library", function () {
    it("canonicalizes per RFC 8785: key order never changes the hash, the proof is excluded", function () {
      expect(vc.canonicalize({ b: 1, a: [true, null, "x"], c: { z: 1.5, y: "é" } })).to.equal(
        '{"a":[true,null,"x"],"b":1,"c":{"y":"é","z":1.5}}'
      );
      const a = { id: "1", type: ["VerifiableCredential"], credentialSubject: { id: "d", x: 1 } };
      const b = { credentialSubject: { x: 1, id: "d" }, type: ["VerifiableCredential"], id: "1", proof: { any: 1 } };
      expect(vc.credentialHash(a)).to.equal(vc.credentialHash(b));
      expect(() => vc.canonicalize({ n: Infinity })).to.throw();
    });
  });
});
