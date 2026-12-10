const { expect } = require("chai");
const { ethers } = require("hardhat");
const crypto = require("crypto");
const request = require("supertest");
const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { seededPlatform, Role } = require("../helpers/fixtures");
const { closeBackends, startBackend, signIn } = require("./helpers");
const { createVault, commitmentFor } = require("../../backend/src/vault");

const HR = { fullName: "Asha Verma", employeeId: "EMP-0042", department: "Finance", dateOfBirth: "1999-04-12" };

describe("Backend: encrypted personal-data vault (Phase 3)", function () {
  afterEach(closeBackends);

  async function fixture() {
    const ctx = await loadFixture(seededPlatform);
    const backend = await startBackend(ctx);
    const [, , , , , auditor] = await ethers.getSigners();
    await ctx.platformCore.connect(auditor).registerIdentity("0x01", "");
    await ctx.platformCore.connect(ctx.admin).assignRole(auditor.address, Role.AUDITOR);
    return { ...ctx, ...backend, auditor };
  }

  async function createRecord(app, manager, subject, data = HR) {
    const { agent } = await signIn(app, manager);
    const res = await agent.post("/api/vault/records").send({ subject, label: "HR record", data });
    expect(res.status).to.equal(201);
    return { agent, record: res.body };
  }

  it("a Manager stores an HR record; only its subject can decrypt it", async function () {
    const { app, manager, user } = await fixture();
    const { agent: managerAgent, record } = await createRecord(app, manager, user.address);
    expect(record.subject).to.equal(user.address);
    expect(record.commitment).to.match(/^0x[0-9a-f]{64}$/);

    const { agent: userAgent } = await signIn(app, user);
    const read = await userAgent.get(`/api/vault/records/${record.id}`).expect(200);
    expect(read.body.data).to.deep.equal(HR);
    // The subject can prove the commitment: keccak256(salt || canonical JSON).
    expect(commitmentFor(read.body.salt, read.body.data)).to.equal(record.commitment);

    // Least privilege: the Manager who wrote it cannot read it back.
    await managerAgent.get(`/api/vault/records/${record.id}`).expect(404);
  });

  it("stores no plaintext in the database", async function () {
    const { app, db, manager, user } = await fixture();
    const { record } = await createRecord(app, manager, user.address);
    const { rows } = await db.query("SELECT * FROM vault_records WHERE id = $1", [record.id]);
    const dump = JSON.stringify(rows[0]);
    for (const value of Object.values(HR)) expect(dump).to.not.include(value);
  });

  it("other users, and Auditors even for their own record, cannot read", async function () {
    const { app, manager, user, other, auditor } = await fixture();
    const { record } = await createRecord(app, manager, user.address);
    const { agent: otherAgent } = await signIn(app, other);
    await otherAgent.get(`/api/vault/records/${record.id}`).expect(404);
    await otherAgent.get(`/api/vault/records?subject=${user.address}`).expect(403);

    const { record: auditorRecord } = await createRecord(app, manager, auditor.address);
    const { agent: auditorAgent } = await signIn(app, auditor);
    await auditorAgent.get(`/api/vault/records/${auditorRecord.id}`).expect(403);

    await request(app).get(`/api/vault/records/${record.id}`).expect(401);
  });

  it("only Managers and the Admin can create records, and only for a DID holder", async function () {
    const { app, manager, user, outsider } = await fixture();
    const { agent: userAgent } = await signIn(app, user);
    await userAgent
      .post("/api/vault/records")
      .send({ subject: user.address, label: "x", data: { a: 1 } })
      .expect(403);
    const { agent } = await signIn(app, manager);
    const res = await agent.post("/api/vault/records").send({ subject: outsider.address, label: "x", data: { a: 1 } });
    expect(res.status).to.equal(400);
    expect(res.body.error).to.match(/DID/);
  });

  it("a Manager lists a subject's records (labels and commitments, never contents)", async function () {
    const { app, manager, user } = await fixture();
    const { agent } = await createRecord(app, manager, user.address);
    const list = await agent.get(`/api/vault/records?subject=${user.address}`).expect(200);
    expect(list.body.records).to.have.length(1);
    expect(list.body.records[0]).to.not.have.property("data");
    expect(JSON.stringify(list.body)).to.not.include(HR.fullName);
  });

  it("erasure shreds the key: the record can never be read again, the commitment stays", async function () {
    const { app, db, manager, user } = await fixture();
    const { record } = await createRecord(app, manager, user.address);
    const { agent } = await signIn(app, user);
    const erased = await agent.delete(`/api/vault/records/${record.id}`).expect(200);
    expect(erased.body.erased).to.equal(true);
    expect(erased.body.commitment).to.equal(record.commitment);

    const { rows } = await db.query("SELECT * FROM vault_records WHERE id = $1", [record.id]);
    expect(rows[0].wrapped_key).to.equal(null);
    expect(rows[0].ciphertext).to.equal(null);
    await agent.get(`/api/vault/records/${record.id}`).expect(410);
  });

  it("logs every create, read and erase for Auditors (no contents)", async function () {
    const { app, manager, user, auditor } = await fixture();
    const { record } = await createRecord(app, manager, user.address);
    const { agent } = await signIn(app, user);
    await agent.get(`/api/vault/records/${record.id}`).expect(200);
    await agent.delete(`/api/vault/records/${record.id}`).expect(200);

    const { agent: auditorAgent } = await signIn(app, auditor);
    const log = await auditorAgent.get("/api/audit/vault-log").expect(200);
    expect(log.body.entries.map((e) => e.action)).to.deep.equal(["erase", "read", "create"]);
    expect(JSON.stringify(log.body)).to.not.include(HR.fullName);
  });

  describe("crypto", function () {
    const vault = createVault(crypto.randomBytes(32));
    const row = (id, subject, sealed) => ({
      id,
      subject,
      ciphertext: sealed.ciphertext,
      iv: sealed.iv,
      auth_tag: sealed.authTag,
      wrapped_key: sealed.wrappedKey
    });
    const alice = "0x" + "a".repeat(40);
    const bob = "0x" + "b".repeat(40);

    it("round-trips and uses a fresh key and salt per record", function () {
      const a = vault.encrypt({ id: "1", subject: alice, data: HR });
      const b = vault.encrypt({ id: "2", subject: alice, data: HR });
      expect(a.wrappedKey).to.not.equal(b.wrappedKey);
      expect(a.commitment).to.not.equal(b.commitment); // salted: same data, different hash
      expect(vault.decrypt(row("1", alice, a)).data).to.deep.equal(HR);
    });

    it("detects a tampered ciphertext", function () {
      const a = vault.encrypt({ id: "1", subject: alice, data: HR });
      const bytes = Buffer.from(a.ciphertext, "base64");
      bytes[0] ^= 1;
      expect(() => vault.decrypt(row("1", alice, { ...a, ciphertext: bytes.toString("base64") }))).to.throw();
    });

    it("a ciphertext moved to another person's row does not decrypt", function () {
      const a = vault.encrypt({ id: "1", subject: alice, data: HR });
      expect(() => vault.decrypt(row("1", bob, a))).to.throw();
      expect(() => vault.decrypt(row("2", alice, a))).to.throw();
    });

    it("another master key cannot unwrap the data key", function () {
      const a = vault.encrypt({ id: "1", subject: alice, data: HR });
      expect(() => createVault(crypto.randomBytes(32)).decrypt(row("1", alice, a))).to.throw();
    });

    it("the commitment does not depend on key order", function () {
      const salt = "0x" + "11".repeat(32);
      expect(commitmentFor(salt, { a: 1, b: 2 })).to.equal(commitmentFor(salt, { b: 2, a: 1 }));
    });
  });
});
