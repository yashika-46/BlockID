const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("PlatformCore", function () {
  let didRegistry, rbac, nft, core, admin, manager, user;

  beforeEach(async function () {
    [admin, manager, user] = await ethers.getSigners();
    const DIDRegistry = await ethers.getContractFactory("DIDRegistry");
    didRegistry = await DIDRegistry.deploy();
    const RBACManager = await ethers.getContractFactory("RBACManager");
    rbac = await RBACManager.deploy(await didRegistry.getAddress());
    const AssetNFT = await ethers.getContractFactory("AssetNFT");
    nft = await AssetNFT.deploy(await rbac.getAddress());
    const PlatformCore = await ethers.getContractFactory("PlatformCore");
    core = await PlatformCore.deploy(
      await didRegistry.getAddress(),
      await rbac.getAddress(),
      await nft.getAddress()
    );

    // Authorize PlatformCore as registrar/orchestrator (same wiring as deploy.js)
    const coreAddr = await core.getAddress();
    await didRegistry.setRegistrar(coreAddr);
    await rbac.setOrchestrator(coreAddr);

    // Grant PlatformCore ADMIN role so it can also call rbac.assignRole and nft.mintAsset directly

    await ethers.provider.send("hardhat_setBalance", [coreAddr, "0x1000000000000000000"]);
    const coreSigner = await ethers.getImpersonatedSigner(coreAddr);
    await didRegistry.connect(coreSigner).registerDID("0xcorekey", "");
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [coreAddr]);
    await rbac.connect(admin).assignRole(coreAddr, 0); // ADMIN

    // Register DIDs and assign roles for test accounts
    await didRegistry.connect(manager).registerDID("0xmanagerkey", "");
    await didRegistry.connect(user).registerDID("0xuserkey", "");
    await rbac.connect(admin).assignRole(manager.address, 1);
    await rbac.connect(admin).assignRole(user.address, 3);
  });

  it("admin can register DID directly on DIDRegistry", async function () {
    // Users register DIDs directly on DIDRegistry (PlatformCore.registerIdentity
    // registers for the contract address itself, not the caller — so direct call is correct)
    await didRegistry.connect(admin).registerDID("0xadminkey", "https://admin.example.com");
    expect(await didRegistry.hasDID(admin.address)).to.be.true;
  });

  it("admin can mint and allocate asset", async function () {
    const tx = await core.mintAndAllocateAsset(
      user.address, "Demo Asset", "Demo desc", "Certificate", "ipfs://demo"
    );
    await tx.wait();
    expect(await nft.balanceOf(user.address)).to.equal(1);
  });

  it("mintAndAllocateAsset requires recipient to have DID", async function () {
    const [, , , noDIDUser] = await ethers.getSigners();
    await expect(
      core.mintAndAllocateAsset(noDIDUser.address, "Bad", "Bad", "Bad", "ipfs://bad")
    ).to.be.revertedWith("PlatformCore: recipient must have a DID");
  });

  it("emits AuditEntry events", async function () {
    await expect(
      core.mintAndAllocateAsset(user.address, "Audit Test", "D", "T", "ipfs://a")
    ).to.emit(core, "AuditEntry");
  });

  it("admin can assign role via PlatformCore", async function () {
    const [, , , newUser] = await ethers.getSigners();
    await didRegistry.connect(newUser).registerDID("0xnewkey", "");
    await core.assignRole(newUser.address, 3);
    expect(await rbac.getRole(newUser.address)).to.equal(3);
  });

  it("admin can onboard a brand-new user with a DID and role in one tx", async function () {
    const [, , , newUser] = await ethers.getSigners();
    await expect(
      core.connect(admin).onboardUser(newUser.address, 3, "0xnewkey", "https://new.example.com")
    ).to.emit(core, "AuditEntry");
    expect(await didRegistry.hasDID(newUser.address)).to.be.true;
    expect(await rbac.getRole(newUser.address)).to.equal(3);
    expect((await didRegistry.getDIDDocument(newUser.address)).did)
      .to.equal(`did:ethr:${newUser.address.toLowerCase()}`);
  });

  it("non-admin cannot onboard a user", async function () {
    const [, , , newUser] = await ethers.getSigners();
    await expect(
      core.connect(user).onboardUser(newUser.address, 3, "0xnewkey", "")
    ).to.be.revertedWith("PlatformCore: caller is not ADMIN");
  });
});
