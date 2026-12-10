const { expect } = require("chai");
const { ethers } = require("hardhat");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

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

describe("DIDRegistry: network-qualified DIDs (F14)", function () {
  it("names DIDs did:ethr:<hex chain id>:<address> on a non-mainnet, non-Sepolia chain", async function () {
    const [owner] = await ethers.getSigners();
    const registry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
    await registry.registerDID("0xkey", "");
    expect(await registry.didPrefix()).to.equal("did:ethr:0x7a69:");
    expect((await registry.getDIDDocument(owner.address)).did).to.equal(
      `did:ethr:0x7a69:${owner.address.toLowerCase()}`
    );
  });
});

describe("DIDRegistry: key rotation", function () {
  let registry, owner, newKey, other;

  beforeEach(async function () {
    [owner, newKey, other] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
    await registry.registerDID("0xoldkey", "https://svc");
  });

  it("moves control to the new address and keeps the DID name", async function () {
    const did = (await registry.getDIDDocument(owner.address)).did;
    await expect(registry.rotateKey(newKey.address, "0xnewkey"))
      .to.emit(registry, "KeyRotated")
      .withArgs(owner.address, owner.address, newKey.address, did, anyValue);

    const doc = await registry.getDIDDocument(newKey.address);
    expect(doc.did).to.equal(did);
    expect(doc.publicKey).to.equal("0xnewkey");
    expect(doc.controller).to.equal(newKey.address);
    expect(doc.identity).to.equal(owner.address);
    expect(await registry.hasDID(newKey.address)).to.be.true;
    expect(await registry.controllerOf(owner.address)).to.equal(newKey.address);
    const [resolved] = await registry.resolveDID(did);
    expect(resolved).to.equal(newKey.address);
  });

  it("retires the old address for good", async function () {
    await registry.rotateKey(newKey.address, "0xnewkey");
    expect(await registry.hasDID(owner.address)).to.be.false;
    expect(await registry.isRetired(owner.address)).to.be.true;
    expect(await registry.retiredFrom(owner.address)).to.equal(owner.address);
    await expect(registry.updateDID("0xhijack", "")).to.be.revertedWith("DIDRegistry: no active DID");
    await expect(registry.registerDID("0xagain", "")).to.be.revertedWith("DIDRegistry: address is retired");
  });

  it("the new controller can rotate again, and update or revoke the DID", async function () {
    await registry.rotateKey(newKey.address, "0xk2");
    await registry.connect(newKey).rotateKey(other.address, "0xk3");
    expect(await registry.isRetired(newKey.address)).to.be.true;
    await registry.connect(other).updateDID("0xk4", "https://new");
    expect((await registry.getDIDDocument(other.address)).publicKey).to.equal("0xk4");
    await registry.connect(other).revokeDID();
    expect(await registry.hasDID(other.address)).to.be.false;
  });

  it("rejects a new controller that already has a DID, or the zero address", async function () {
    await registry.connect(other).registerDID("0xotherkey", "");
    await expect(registry.rotateKey(other.address, "0xk")).to.be.revertedWith(
      "DIDRegistry: new controller already has a DID"
    );
    await expect(registry.rotateKey(ethers.ZeroAddress, "0xk")).to.be.revertedWith(
      "DIDRegistry: zero controller"
    );
  });

  it("only an active controller can rotate", async function () {
    await expect(registry.connect(other).rotateKey(other.address, "0xk")).to.be.revertedWith(
      "DIDRegistry: no active DID"
    );
    await registry.revokeDID();
    await expect(registry.rotateKey(newKey.address, "0xk")).to.be.revertedWith(
      "DIDRegistry: no active DID"
    );
  });
});

describe("DIDRegistry: 2-of-3 guardian recovery", function () {
  let registry, user, g1, g2, g3, newWallet, attacker;

  beforeEach(async function () {
    [user, g1, g2, g3, newWallet, attacker] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
    await registry.connect(user).registerDID("0xuserkey", "");
    await registry.connect(user).setGuardians([g1.address, g2.address, g3.address]);
  });

  it("stores exactly three guardians", async function () {
    expect(await registry.getGuardians(user.address)).to.deep.equal([g1.address, g2.address, g3.address]);
  });

  it("rejects a wrong number, duplicates, zero or the controller as guardian", async function () {
    await expect(registry.connect(user).setGuardians([g1.address, g2.address])).to.be.revertedWith(
      "DIDRegistry: need exactly 3 guardians"
    );
    await expect(
      registry.connect(user).setGuardians([g1.address, g1.address, g3.address])
    ).to.be.revertedWith("DIDRegistry: duplicate guardian");
    await expect(
      registry.connect(user).setGuardians([g1.address, ethers.ZeroAddress, g3.address])
    ).to.be.revertedWith("DIDRegistry: zero guardian");
    await expect(
      registry.connect(user).setGuardians([g1.address, user.address, g3.address])
    ).to.be.revertedWith("DIDRegistry: controller cannot be a guardian");
  });

  it("one guardian approval is not enough", async function () {
    await expect(registry.connect(g1).approveRecovery(user.address, newWallet.address))
      .to.emit(registry, "RecoveryApproved")
      .withArgs(user.address, g1.address, newWallet.address, 1, anyValue);
    expect(await registry.hasDID(user.address)).to.be.true;
    expect(await registry.hasDID(newWallet.address)).to.be.false;
  });

  it("two guardian approvals move control to the new wallet", async function () {
    const did = (await registry.getDIDDocument(user.address)).did;
    await registry.connect(g1).approveRecovery(user.address, newWallet.address);
    await expect(registry.connect(g3).approveRecovery(user.address, newWallet.address))
      .to.emit(registry, "DIDRecovered")
      .withArgs(user.address, user.address, newWallet.address, did, anyValue);

    expect(await registry.hasDID(newWallet.address)).to.be.true;
    expect((await registry.getDIDDocument(newWallet.address)).did).to.equal(did);
    expect(await registry.hasDID(user.address)).to.be.false;
    expect(await registry.isRetired(user.address)).to.be.true;
    // Guardians carry over, so the DID stays recoverable.
    expect(await registry.getGuardians(user.address)).to.deep.equal([g1.address, g2.address, g3.address]);
  });

  it("approvals for different new wallets do not add up", async function () {
    await registry.connect(g1).approveRecovery(user.address, newWallet.address);
    await registry.connect(g2).approveRecovery(user.address, attacker.address);
    expect(await registry.hasDID(user.address)).to.be.true;
    expect(await registry.hasDID(attacker.address)).to.be.false;
  });

  it("a guardian cannot approve twice", async function () {
    await registry.connect(g1).approveRecovery(user.address, newWallet.address);
    await expect(
      registry.connect(g1).approveRecovery(user.address, newWallet.address)
    ).to.be.revertedWith("DIDRegistry: already approved");
  });

  it("non-guardians cannot approve", async function () {
    await expect(
      registry.connect(attacker).approveRecovery(user.address, attacker.address)
    ).to.be.revertedWith("DIDRegistry: caller is not a guardian");
  });

  it("a guardian cannot become the controller", async function () {
    await registry.connect(g1).approveRecovery(user.address, g2.address);
    await expect(
      registry.connect(g3).approveRecovery(user.address, g2.address)
    ).to.be.revertedWith("DIDRegistry: guardian cannot be controller");
  });

  it("replacing the guardians cancels pending approvals", async function () {
    await registry.connect(g1).approveRecovery(user.address, newWallet.address);
    await registry.connect(user).setGuardians([g1.address, g2.address, attacker.address]);
    expect(await registry.recoveryApprovals(user.address, newWallet.address)).to.equal(0);
    await registry.connect(g2).approveRecovery(user.address, newWallet.address);
    expect(await registry.hasDID(newWallet.address)).to.be.false;
  });

  it("a revoked DID cannot be recovered", async function () {
    await registry.connect(user).revokeDID();
    await expect(
      registry.connect(g1).approveRecovery(user.address, newWallet.address)
    ).to.be.revertedWith("DIDRegistry: DID not active");
  });

  it("after recovery the old key cannot change guardians or rotate", async function () {
    await registry.connect(g1).approveRecovery(user.address, newWallet.address);
    await registry.connect(g2).approveRecovery(user.address, newWallet.address);
    await expect(
      registry.connect(user).setGuardians([attacker.address, g2.address, g3.address])
    ).to.be.revertedWith("DIDRegistry: no active DID");
    await expect(registry.connect(user).rotateKey(attacker.address, "0xk")).to.be.revertedWith(
      "DIDRegistry: no active DID"
    );
  });
});
