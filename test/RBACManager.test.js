const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

describe("RBACManager", function () {
  let didRegistry, rbac, admin, manager, user;

  beforeEach(async function () {
    [admin, manager, user] = await ethers.getSigners();
    const DIDRegistry = await ethers.getContractFactory("DIDRegistry");
    didRegistry = await DIDRegistry.deploy();
    const RBACManager = await ethers.getContractFactory("RBACManager");
    rbac = await RBACManager.deploy(await didRegistry.getAddress(), 3600);

    await didRegistry.connect(manager).registerDID("0xmanagerkey", "");
    await didRegistry.connect(user).registerDID("0xuserkey", "");
  });

  it("deployer has ADMIN role", async function () {
    expect(await rbac.isAdmin(admin.address)).to.be.true;
  });

  it("admin can assign MANAGER role", async function () {
    await rbac.assignRole(manager.address, 1);
    expect(await rbac.getRole(manager.address)).to.equal(1);
  });

  it("admin can assign USER role", async function () {
    await rbac.assignRole(user.address, 3);
    expect(await rbac.getRole(user.address)).to.equal(3);
  });

  it("non-admin cannot assign roles", async function () {
    await expect(
      rbac.connect(user).assignRole(manager.address, 1)
    ).to.be.revertedWith("RBACManager: caller is not an admin");
  });

  it("reverts assigning role to address without DID", async function () {
    const [, , , noDidAddr] = await ethers.getSigners();
    await expect(rbac.assignRole(noDidAddr.address, 3)).to.be.revertedWith(
      "RBACManager: subject must have a registered DID"
    );
  });

  it("admin can revoke role", async function () {
    await rbac.assignRole(manager.address, 1);
    await rbac.revokeRole(manager.address);
    expect(await rbac.getRole(manager.address)).to.equal(4);
  });
});

describe("RBACManager: single admin and two-step delayed handover (F7)", function () {
  const DELAY = 3600;
  let didRegistry, rbac, admin, manager, newAdmin, other;

  beforeEach(async function () {
    [admin, manager, newAdmin, other] = await ethers.getSigners();
    didRegistry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
    rbac = await (await ethers.getContractFactory("RBACManager")).deploy(
      await didRegistry.getAddress(),
      DELAY
    );
    await didRegistry.connect(manager).registerDID("0xm", "");
    await didRegistry.connect(newAdmin).registerDID("0xn", "");
    await rbac.assignRole(manager.address, 1);
  });

  it("starts with the deployer as the only admin", async function () {
    expect(await rbac.admin()).to.equal(admin.address);
    expect(await rbac.adminTransferDelay()).to.equal(DELAY);
  });

  it("ADMIN cannot be granted through assignRole", async function () {
    await expect(rbac.assignRole(newAdmin.address, 0)).to.be.revertedWith(
      "RBACManager: ADMIN only via admin transfer"
    );
  });

  it("the admin cannot be revoked or demoted, so admins never reach zero (F6)", async function () {
    await didRegistry.connect(admin).registerDID("0xa", "");
    await expect(rbac.revokeRole(admin.address)).to.be.revertedWith("RBACManager: cannot revoke the admin");
    await expect(rbac.assignRole(admin.address, 3)).to.be.revertedWith(
      "RBACManager: cannot change the admin's role"
    );
  });

  it("only the admin can begin or cancel a transfer", async function () {
    await expect(rbac.connect(manager).beginAdminTransfer(manager.address)).to.be.revertedWith(
      "RBACManager: caller is not the admin"
    );
    await rbac.beginAdminTransfer(newAdmin.address);
    await expect(rbac.connect(manager).cancelAdminTransfer()).to.be.revertedWith(
      "RBACManager: caller is not the admin"
    );
  });

  it("the new admin must wait for the delay", async function () {
    const tx = await rbac.beginAdminTransfer(newAdmin.address);
    const acceptAfter = (await time.latest()) + DELAY;
    await expect(tx).to.emit(rbac, "AdminTransferStarted").withArgs(admin.address, newAdmin.address, acceptAfter);
    await expect(rbac.connect(newAdmin).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: admin transfer delay not over"
    );
    await time.increaseTo(acceptAfter - 2);
    await expect(rbac.connect(newAdmin).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: admin transfer delay not over"
    );
  });

  it("after the delay the new admin accepts and the old admin loses everything", async function () {
    await rbac.beginAdminTransfer(newAdmin.address);
    await time.increase(DELAY);
    await expect(rbac.connect(newAdmin).acceptAdminTransfer())
      .to.emit(rbac, "AdminTransferred")
      .withArgs(admin.address, newAdmin.address, anyValue);

    expect(await rbac.admin()).to.equal(newAdmin.address);
    expect(await rbac.isAdmin(newAdmin.address)).to.be.true;
    expect(await rbac.isAdmin(admin.address)).to.be.false;
    expect(await rbac.getRole(admin.address)).to.equal(4);
    expect(await rbac.pendingAdmin()).to.equal(ethers.ZeroAddress);
    await expect(rbac.connect(admin).assignRole(other.address, 3)).to.be.revertedWith(
      "RBACManager: caller is not an admin"
    );
  });

  it("only the pending admin can accept", async function () {
    await rbac.beginAdminTransfer(newAdmin.address);
    await time.increase(DELAY);
    await expect(rbac.connect(other).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: caller is not the pending admin"
    );
  });

  it("the new admin needs a DID", async function () {
    await rbac.beginAdminTransfer(other.address);
    await time.increase(DELAY);
    await expect(rbac.connect(other).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: new admin must have a registered DID"
    );
  });

  it("a canceled transfer cannot be accepted", async function () {
    await rbac.beginAdminTransfer(newAdmin.address);
    await rbac.cancelAdminTransfer();
    await time.increase(DELAY);
    await expect(rbac.connect(newAdmin).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: caller is not the pending admin"
    );
  });

  it("starting a new transfer replaces the pending one and restarts the clock", async function () {
    await rbac.beginAdminTransfer(other.address);
    await time.increase(DELAY);
    await rbac.beginAdminTransfer(newAdmin.address);
    await expect(rbac.connect(other).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: caller is not the pending admin"
    );
    await expect(rbac.connect(newAdmin).acceptAdminTransfer()).to.be.revertedWith(
      "RBACManager: admin transfer delay not over"
    );
  });

  it("PlatformCore (the orchestrator) cannot start an admin transfer", async function () {
    await rbac.setOrchestrator(other.address);
    await expect(rbac.connect(other).beginAdminTransfer(other.address)).to.be.revertedWith(
      "RBACManager: caller is not the admin"
    );
  });
});

describe("RBACManager: roles of rotated or recovered keys", function () {
  let didRegistry, rbac, admin, manager, newKey, orchestrator;

  beforeEach(async function () {
    [admin, manager, newKey, orchestrator] = await ethers.getSigners();
    didRegistry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
    rbac = await (await ethers.getContractFactory("RBACManager")).deploy(
      await didRegistry.getAddress(),
      3600
    );
    await rbac.setOrchestrator(orchestrator.address);
    await didRegistry.connect(manager).registerDID("0xm", "");
    await rbac.assignRole(manager.address, 1);
  });

  it("a role held by a retired key stops counting immediately", async function () {
    await didRegistry.connect(manager).rotateKey(newKey.address, "0xnew");
    expect(await rbac.getRole(manager.address)).to.equal(4);
    expect(await rbac.hasRole(manager.address, 1)).to.be.false;
  });

  it("moveRole re-points the role to the DID's new controller", async function () {
    await didRegistry.connect(manager).rotateKey(newKey.address, "0xnew");
    await expect(rbac.connect(orchestrator).moveRole(manager.address, newKey.address))
      .to.emit(rbac, "RoleMoved")
      .withArgs(manager.address, newKey.address, anyValue, 1, anyValue);
    expect(await rbac.getRole(newKey.address)).to.equal(1);
    expect((await rbac.getRoleInfo(manager.address)).active).to.be.false;
  });

  it("moveRole only targets the controller of the same DID", async function () {
    const [, , , , stranger] = await ethers.getSigners();
    await didRegistry.connect(stranger).registerDID("0xs", "");
    await didRegistry.connect(manager).rotateKey(newKey.address, "0xnew");
    await expect(rbac.connect(orchestrator).moveRole(manager.address, stranger.address)).to.be.revertedWith(
      "RBACManager: target does not control that DID"
    );
  });

  it("moveRole needs a retired source", async function () {
    await didRegistry.connect(newKey).registerDID("0xn", "");
    await expect(rbac.connect(orchestrator).moveRole(manager.address, newKey.address)).to.be.revertedWith(
      "RBACManager: source is not a retired controller"
    );
  });

  it("only the orchestrator can call moveRole", async function () {
    await didRegistry.connect(manager).rotateKey(newKey.address, "0xnew");
    await expect(rbac.connect(admin).moveRole(manager.address, newKey.address)).to.be.revertedWith(
      "RBACManager: caller is not the orchestrator"
    );
  });

  it("an admin whose key is recovered keeps the admin seat once the role is moved", async function () {
    const [, , , , g1, g2, g3, adminNew] = await ethers.getSigners();
    await didRegistry.connect(admin).registerDID("0xa", "");
    await didRegistry.connect(admin).setGuardians([g1.address, g2.address, g3.address]);
    await didRegistry.connect(g1).approveRecovery(admin.address, adminNew.address);
    await didRegistry.connect(g2).approveRecovery(admin.address, adminNew.address);

    expect(await rbac.isAdmin(admin.address)).to.be.false;
    await rbac.connect(orchestrator).moveRole(admin.address, adminNew.address);
    expect(await rbac.admin()).to.equal(adminNew.address);
    expect(await rbac.isAdmin(adminNew.address)).to.be.true;
  });
});
