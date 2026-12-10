const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("RBACManager", function () {
  let didRegistry, rbac, admin, manager, user;

  beforeEach(async function () {
    [admin, manager, user] = await ethers.getSigners();
    const DIDRegistry = await ethers.getContractFactory("DIDRegistry");
    didRegistry = await DIDRegistry.deploy();
    const RBACManager = await ethers.getContractFactory("RBACManager");
    rbac = await RBACManager.deploy(await didRegistry.getAddress());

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
