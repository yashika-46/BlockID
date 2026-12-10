const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const { loadFixture, mine } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { seededPlatform } = require("../helpers/fixtures");
const { prepareMetadata } = require("../../scripts/lib/metadata");
const { closeBackends, startBackend } = require("./helpers");

async function auditRows(db) {
  const { rows } = await db.query("SELECT * FROM audit_entries ORDER BY block_number, log_index");
  return rows;
}

describe("Backend: event indexer (Phase 3)", function () {
  afterEach(closeBackends);

  async function fixture(confirmations) {
    const ctx = await loadFixture(seededPlatform);
    return { ...ctx, ...(await startBackend(ctx, { confirmations })) };
  }

  it("copies every AuditEntry and ERC-721 Transfer event from the deploy block on", async function () {
    const { db, indexer, platformCore, manager, user } = await fixture(0);
    const meta = prepareMetadata({ name: "Badge", tokenType: "CREDENTIAL" });
    await platformCore.connect(manager).mintCredential(user.address, meta.cid, meta.contentHash);

    await indexer.poll();
    const rows = await auditRows(db);
    const onChain = await platformCore.queryFilter(platformCore.filters.AuditEntry());
    expect(rows.length).to.equal(onChain.length);
    expect(rows.map((r) => Number(r.entry_id))).to.deep.equal(onChain.map((e) => Number(e.args.entryId)));
    expect(rows.at(-1).action_name).to.equal("CREDENTIAL_MINTED");
    expect(rows.at(-1).token_id).to.equal("0");
    expect(rows[0].token_id).to.equal(null); // identity actions carry no token

    const { rows: transfers } = await db.query("SELECT * FROM token_transfers");
    expect(transfers).to.have.length(1);
    expect(transfers[0].from_address).to.equal(ethers.ZeroAddress);
    expect(transfers[0].to_address).to.equal(user.address.toLowerCase());
  });

  it("is idempotent: polling again adds nothing", async function () {
    const { db, indexer } = await fixture(0);
    await indexer.poll();
    const first = (await auditRows(db)).length;
    await indexer.poll();
    await indexer.poll();
    expect((await auditRows(db)).length).to.equal(first);
  });

  it("marks events confirmed only once they are 5 blocks deep", async function () {
    const { db, indexer, platformCore, admin } = await fixture(5);
    await indexer.poll();
    await platformCore.connect(admin).pause();
    await indexer.poll();
    let last = (await auditRows(db)).at(-1);
    expect(last.action_name).to.equal("PLATFORM_PAUSED");
    expect(last.confirmed).to.equal(false);

    await mine(4);
    await indexer.poll();
    expect((await auditRows(db)).at(-1).confirmed).to.equal(false);

    await mine(1);
    await indexer.poll();
    last = (await auditRows(db)).at(-1);
    expect(last.confirmed).to.equal(true);
    expect((await indexer.status()).confirmedBlock).to.equal(await ethers.provider.getBlockNumber() - 5);
  });

  it("a reorg inside the confirmation window replaces the dropped events", async function () {
    const { db, indexer, platformCore, admin } = await fixture(5);
    await indexer.poll();
    const snapshot = await network.provider.send("evm_snapshot");

    // Branch A: the admin pauses. The indexer sees it, unconfirmed.
    await platformCore.connect(admin).pause();
    await indexer.poll();
    expect((await auditRows(db)).at(-1).action_name).to.equal("PLATFORM_PAUSED");

    // The chain reorganises onto branch B, where the pause never happened.
    await network.provider.send("evm_revert", [snapshot]);
    const [, , , , , newcomer] = await ethers.getSigners();
    await platformCore.connect(newcomer).registerIdentity("0x01", "");
    await indexer.poll();

    const names = (await auditRows(db)).map((r) => r.action_name);
    expect(names).to.not.include("PLATFORM_PAUSED");
    expect(names.at(-1)).to.equal("DID_REGISTERED");
    const onChain = await platformCore.queryFilter(platformCore.filters.AuditEntry());
    expect(names.length).to.equal(onChain.length);
  });

  it("rebuilds from the deploy block if a confirmed block disappears (node restart)", async function () {
    const { db, indexer, platformCore, admin } = await fixture(1);
    const snapshot = await network.provider.send("evm_snapshot");
    await platformCore.connect(admin).pause();
    await mine(3);
    await indexer.poll();
    expect((await auditRows(db)).find((r) => r.action_name === "PLATFORM_PAUSED").confirmed).to.equal(true);

    // Deeper than the window: the confirmed cursor block changes hash.
    await network.provider.send("evm_revert", [snapshot]);
    await mine(5);
    await indexer.poll();

    const names = (await auditRows(db)).map((r) => r.action_name);
    expect(names).to.not.include("PLATFORM_PAUSED");
    const onChain = await platformCore.queryFilter(platformCore.filters.AuditEntry());
    expect(names.length).to.equal(onChain.length);
  });

  it("concurrent polls share one pass and never duplicate rows", async function () {
    const { db, indexer } = await fixture(0);
    await Promise.all([indexer.poll(), indexer.poll(), indexer.poll()]);
    const rows = await auditRows(db);
    const keys = new Set(rows.map((r) => `${r.tx_hash}:${r.log_index}`));
    expect(keys.size).to.equal(rows.length);
  });
});
