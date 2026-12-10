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
});
