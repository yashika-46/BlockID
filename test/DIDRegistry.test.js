const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DIDRegistry", function () {
  let registry, owner, other;

  beforeEach(async function () {
    [owner, other] = await ethers.getSigners();
    const DIDRegistry = await ethers.getContractFactory("DIDRegistry");
    registry = await DIDRegistry.deploy();
  });

  it("registers a DID for an address", async function () {
    await registry.registerDID("0xpublickey", "https://example.com");
    const doc = await registry.getDIDDocument(owner.address);
    expect(doc.active).to.be.true;
    expect(doc.did).to.include("did:ethr:");
  });

  it("reverts on duplicate registration", async function () {
    await registry.registerDID("0xpublickey", "");
    await expect(registry.registerDID("0xpublickey", "")).to.be.revertedWith(
      "DIDRegistry: DID already registered"
    );
  });

  it("updates a DID document", async function () {
    await registry.registerDID("0xpublickey1", "");
    await registry.updateDID("0xpublickey2", "https://updated.com");
    const doc = await registry.getDIDDocument(owner.address);
    expect(doc.publicKey).to.equal("0xpublickey2");
  });

  it("revokes a DID", async function () {
    await registry.registerDID("0xpublickey", "");
    await registry.revokeDID();
    const doc = await registry.getDIDDocument(owner.address);
    expect(doc.active).to.be.false;
  });

  it("resolves DID to owner", async function () {
    await registry.registerDID("0xpublickey", "");
    const doc = await registry.getDIDDocument(owner.address);
    const [resolvedOwner] = await registry.resolveDID(doc.did);
    expect(resolvedOwner).to.equal(owner.address);
  });
});
