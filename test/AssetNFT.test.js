const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { seededPlatform, TokenType } = require("./helpers/fixtures");
const { prepareMetadata, cidFor } = require("../scripts/lib/metadata");

// Tokens are minted through PlatformCore, the only writer AssetNFT accepts.
async function withTokens() {
  const ctx = await seededPlatform();
  const { platformCore, manager, user } = ctx;
  const cred = prepareMetadata({ name: "Security clearance", tokenType: "CREDENTIAL" });
  const asset = prepareMetadata({ name: "Laptop 0042", tokenType: "ASSET" });
  await platformCore.connect(manager).mintCredential(user.address, cred.cid, cred.contentHash);
  await platformCore.connect(manager).mintAsset(user.address, asset.cid, asset.contentHash);
  return { ...ctx, cred, asset, credentialId: 0n, assetId: 1n };
}

describe("AssetNFT", function () {
  describe("on-chain data (F9)", function () {
    it("stores only the type, CID and content hash; tokenURI is ipfs://<cid>", async function () {
      const { assetNFT, manager, cred, credentialId } = await loadFixture(withTokens);
      const info = await assetNFT.getTokenInfo(credentialId);
      expect(info.tokenType).to.equal(TokenType.CREDENTIAL);
      expect(info.cid).to.equal(cred.cid);
      expect(info.contentHash).to.equal(cred.contentHash);
      expect(info.mintedBy).to.equal(manager.address);
      expect(info.revoked).to.be.false;
      expect(await assetNFT.tokenURI(credentialId)).to.equal(`ipfs://${cred.cid}`);
      // No name, description or owner DID string is stored on-chain.
      expect(Object.keys(info.toObject())).to.deep.equal([
        "tokenType",
        "cid",
        "contentHash",
        "mintedAt",
        "mintedBy",
        "revoked"
      ]);
    });

    it("computes the same CID that IPFS gives a raw file", function () {
      // Well-known CIDv1 (raw, sha2-256) of the bytes "hello world".
      expect(cidFor(Buffer.from("hello world"))).to.equal(
        "bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e"
      );
    });

    it("the content hash detects tampered metadata", function () {
      const original = prepareMetadata({ name: "Laptop 0042", tokenType: "ASSET" });
      const tampered = original.json.replace("0042", "0043");
      expect(ethers.keccak256(ethers.toUtf8Bytes(original.json))).to.equal(original.contentHash);
      expect(ethers.keccak256(ethers.toUtf8Bytes(tampered))).to.not.equal(original.contentHash);
    });

    it("rejects an empty CID or hash", async function () {
      const { platformCore, manager, user } = await loadFixture(withTokens);
      await expect(
        platformCore.connect(manager).mintAsset(user.address, "", ethers.id("x"))
      ).to.be.revertedWith("AssetNFT: empty CID");
      await expect(
        platformCore.connect(manager).mintAsset(user.address, "bafy", ethers.ZeroHash)
      ).to.be.revertedWith("AssetNFT: empty content hash");
    });
  });

  describe("ERC-5192 soulbound credentials (F5)", function () {
    it("supports the ERC-5192 and ERC-721 interfaces", async function () {
      const { assetNFT } = await loadFixture(withTokens);
      expect(await assetNFT.supportsInterface("0xb45a3c0e")).to.be.true;
      expect(await assetNFT.supportsInterface("0x80ac58cd")).to.be.true;
    });

    it("emits Locked when a credential is minted; credentials are locked, assets are not", async function () {
      const { platformCore, assetNFT, manager, user, credentialId, assetId } = await loadFixture(withTokens);
      expect(await assetNFT.locked(credentialId)).to.be.true;
      expect(await assetNFT.locked(assetId)).to.be.false;

      const m = prepareMetadata({ name: "Another credential", tokenType: "CREDENTIAL" });
      await expect(platformCore.connect(manager).mintCredential(user.address, m.cid, m.contentHash))
        .to.emit(assetNFT, "Locked")
        .withArgs(2);
    });

    it("a revoked asset becomes locked", async function () {
      const { platformCore, assetNFT, manager, assetId } = await loadFixture(withTokens);
      await expect(platformCore.connect(manager).revokeToken(assetId))
        .to.emit(assetNFT, "Locked")
        .withArgs(assetId);
      expect(await assetNFT.locked(assetId)).to.be.true;
    });

    it("locked() reverts for a token that does not exist", async function () {
      const { assetNFT } = await loadFixture(withTokens);
      await expect(assetNFT.locked(99)).to.be.revertedWithCustomError(assetNFT, "ERC721NonexistentToken");
    });
  });

  describe("standard ERC-721 paths are closed (F5)", function () {
    it("the owner cannot transferFrom or safeTransferFrom a credential or an asset", async function () {
      const { assetNFT, user, other, credentialId, assetId } = await loadFixture(withTokens);
      for (const id of [credentialId, assetId]) {
        await expect(
          assetNFT.connect(user).transferFrom(user.address, other.address, id)
        ).to.be.revertedWith("AssetNFT: transfers only through PlatformCore");
        await expect(
          assetNFT.connect(user)["safeTransferFrom(address,address,uint256)"](user.address, other.address, id)
        ).to.be.revertedWith("AssetNFT: transfers only through PlatformCore");
        await expect(
          assetNFT
            .connect(user)
            ["safeTransferFrom(address,address,uint256,bytes)"](user.address, other.address, id, "0x")
        ).to.be.revertedWith("AssetNFT: transfers only through PlatformCore");
      }
      expect(await assetNFT.ownerOf(assetId)).to.equal(user.address);
    });

    it("approvals are disabled, so no operator can ever move a token", async function () {
      const { assetNFT, user, other, assetId } = await loadFixture(withTokens);
      await expect(assetNFT.connect(user).approve(other.address, assetId)).to.be.revertedWith(
        "AssetNFT: approvals are disabled"
      );
      await expect(assetNFT.connect(user).setApprovalForAll(other.address, true)).to.be.revertedWith(
        "AssetNFT: approvals are disabled"
      );
    });

    it("the admin cannot move a token directly either", async function () {
      const { assetNFT, admin, user, assetId } = await loadFixture(withTokens);
      await expect(
        assetNFT.connect(admin).transferFrom(user.address, admin.address, assetId)
      ).to.be.revertedWith("AssetNFT: transfers only through PlatformCore");
    });
  });

  describe("setCore", function () {
    async function freshNFT() {
      const [deployer, other, attacker] = await ethers.getSigners();
      const nft = await (await ethers.getContractFactory("AssetNFT")).deploy();
      return { nft, deployer, other, attacker };
    }

    it("only the deployer can set it, once, and not to zero (F1)", async function () {
      const { nft, deployer, other, attacker } = await loadFixture(freshNFT);
      expect(await nft.deployer()).to.equal(deployer.address);
      await expect(nft.connect(attacker).setCore(attacker.address)).to.be.revertedWith(
        "AssetNFT: caller is not deployer"
      );
      await expect(nft.setCore(ethers.ZeroAddress)).to.be.revertedWith("AssetNFT: zero core");
      await expect(nft.setCore(other.address)).to.emit(nft, "CoreSet").withArgs(other.address);
      await expect(nft.setCore(attacker.address)).to.be.revertedWith("AssetNFT: core already set");
    });

    it("before setCore nothing can mint", async function () {
      const { nft, deployer } = await loadFixture(freshNFT);
      await expect(
        nft.mint(deployer.address, 0, "bafy", ethers.id("x"), deployer.address)
      ).to.be.revertedWith("AssetNFT: caller is not PlatformCore");
    });
  });

  describe("views", function () {
    it("tokensOfOwner and totalSupply", async function () {
      const { assetNFT, user } = await loadFixture(withTokens);
      expect(await assetNFT.tokensOfOwner(user.address)).to.deep.equal([0n, 1n]);
      expect(await assetNFT.totalSupply()).to.equal(2);
    });
  });
});
