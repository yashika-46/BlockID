const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("AssetNFT", function () {
  let didRegistry, rbac, nft, admin, manager, user;

  beforeEach(async function () {
    [admin, manager, user] = await ethers.getSigners();
    const DIDRegistry = await ethers.getContractFactory("DIDRegistry");
    didRegistry = await DIDRegistry.deploy();
    const RBACManager = await ethers.getContractFactory("RBACManager");
    rbac = await RBACManager.deploy(await didRegistry.getAddress());
    const AssetNFT = await ethers.getContractFactory("AssetNFT");
    nft = await AssetNFT.deploy(await rbac.getAddress());

    await didRegistry.connect(manager).registerDID("0xmanagerkey", "");
    await didRegistry.connect(user).registerDID("0xuserkey", "");
    await rbac.assignRole(manager.address, 1);
    await rbac.assignRole(user.address, 3);
  });

  it("admin can mint NFT", async function () {
    await nft.mintAsset(user.address, "Test Asset", "Desc", "Document", "did:ethr:0xtest", "ipfs://mock");
    expect(await nft.balanceOf(user.address)).to.equal(1);
  });

  it("manager can mint NFT", async function () {
    await nft.connect(manager).mintAsset(user.address, "Manager Asset", "Desc", "License", "did:ethr:0xtest", "ipfs://mock2");
    expect(await nft.balanceOf(user.address)).to.equal(1);
  });

  it("user cannot mint NFT", async function () {
    await expect(
      nft.connect(user).mintAsset(user.address, "Bad Asset", "Desc", "Document", "did:ethr:0xtest", "ipfs://mock3")
    ).to.be.revertedWith("AssetNFT: caller is not ADMIN or MANAGER");
  });

  it("admin can revoke NFT", async function () {
    await nft.mintAsset(user.address, "Test Asset", "Desc", "Document", "did:ethr:0xtest", "ipfs://mock");
    await nft.revokeAsset(0);
    const meta = await nft.getAssetMetadata(0);
    expect(meta.revoked).to.be.true;
  });

  it("tokensOfOwner returns correct IDs", async function () {
    await nft.mintAsset(user.address, "A1", "D", "T", "did:ethr:0x1", "ipfs://1");
    await nft.mintAsset(user.address, "A2", "D", "T", "did:ethr:0x1", "ipfs://2");
    const tokens = await nft.tokensOfOwner(user.address);
    expect(tokens.length).to.equal(2);
  });

  describe("setOrchestrator", function () {
    it("records the deployer", async function () {
      expect(await nft.deployer()).to.equal(admin.address);
    });

    it("deployer can set the orchestrator once", async function () {
      await expect(nft.connect(admin).setOrchestrator(manager.address))
        .to.emit(nft, "OrchestratorSet")
        .withArgs(manager.address);
      expect(await nft.authorizedOrchestrator()).to.equal(manager.address);
    });

    it("any other account cannot set the orchestrator (front-running)", async function () {
      const [, , , attacker] = await ethers.getSigners();
      await expect(
        nft.connect(attacker).setOrchestrator(attacker.address)
      ).to.be.revertedWith("AssetNFT: caller is not deployer");
      expect(await nft.authorizedOrchestrator()).to.equal(ethers.ZeroAddress);
    });

    it("even an ADMIN or MANAGER who is not the deployer cannot set it", async function () {
      await rbac.assignRole(user.address, 0); // user becomes ADMIN
      await expect(
        nft.connect(user).setOrchestrator(user.address)
      ).to.be.revertedWith("AssetNFT: caller is not deployer");
      await expect(
        nft.connect(manager).setOrchestrator(manager.address)
      ).to.be.revertedWith("AssetNFT: caller is not deployer");
    });

    it("cannot be changed once set, even by the deployer", async function () {
      await nft.setOrchestrator(manager.address);
      await expect(nft.setOrchestrator(user.address)).to.be.revertedWith(
        "AssetNFT: orchestrator already set"
      );
    });

    it("rejects the zero address", async function () {
      await expect(nft.setOrchestrator(ethers.ZeroAddress)).to.be.revertedWith(
        "AssetNFT: zero address"
      );
    });
  });

  describe("direct transferAsset", function () {
    beforeEach(async function () {
      await nft.mintAsset(user.address, "T", "D", "Document", "did:ethr:0xuser", "ipfs://t");
    });

    it("owner can transfer", async function () {
      await nft.connect(user).transferAsset(0, manager.address, "did:ethr:0xmanager");
      expect(await nft.ownerOf(0)).to.equal(manager.address);
    });

    it("non-owner, non-admin cannot transfer", async function () {
      await expect(
        nft.connect(manager).transferAsset(0, manager.address, "did:ethr:0xmanager")
      ).to.be.revertedWith("AssetNFT: not token owner or admin");
    });

    it("revoked token cannot be transferred", async function () {
      await nft.revokeAsset(0);
      await expect(
        nft.connect(user).transferAsset(0, manager.address, "did:ethr:0xmanager")
      ).to.be.revertedWith("AssetNFT: token is revoked");
    });
  });
});
