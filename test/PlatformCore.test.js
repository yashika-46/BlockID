const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { deployedPlatform, seededPlatform, Role, AuditAction } = require("./helpers/fixtures");

const NO_TOKEN = ethers.MaxUint256;
// Hardhat's chain ID is 31337 (0x7a69); did:ethr names non-mainnet chains by hex chain ID.
const didOf = (addr) => `did:ethr:0x7a69:${addr.toLowerCase()}`;

describe("PlatformCore", function () {
  describe("deployment wiring", function () {
    it("gives PlatformCore no RBAC role and no DID", async function () {
      const { platformCore, rbacManager, didRegistry } = await loadFixture(deployedPlatform);
      const coreAddr = await platformCore.getAddress();
      expect(await rbacManager.getRole(coreAddr)).to.equal(Role.NONE);
      expect(await rbacManager.isAdmin(coreAddr)).to.be.false;
      expect(await didRegistry.hasDID(coreAddr)).to.be.false;
    });

    it("points the registrar and both orchestrators at PlatformCore", async function () {
      const { platformCore, didRegistry, rbacManager, assetNFT } = await loadFixture(deployedPlatform);
      const coreAddr = await platformCore.getAddress();
      expect(await didRegistry.registrar()).to.equal(coreAddr);
      expect(await rbacManager.authorizedOrchestrator()).to.equal(coreAddr);
      expect(await assetNFT.authorizedOrchestrator()).to.equal(coreAddr);
    });
  });

  describe("registerIdentity (self-registration)", function () {
    it("creates the DID for the caller, not for PlatformCore", async function () {
      const { platformCore, didRegistry, user } = await loadFixture(deployedPlatform);
      await platformCore.connect(user).registerIdentity("0xuserkey", "https://user.example.com");

      const doc = await didRegistry.getDIDDocument(user.address);
      expect(doc.active).to.be.true;
      expect(doc.did).to.equal(didOf(user.address));
      expect(doc.publicKey).to.equal("0xuserkey");
      expect(await didRegistry.hasDID(await platformCore.getAddress())).to.be.false;
    });

    it("emits DID_REGISTERED with the caller as actor and subject", async function () {
      const { platformCore, user } = await loadFixture(deployedPlatform);
      await expect(platformCore.connect(user).registerIdentity("0xuserkey", ""))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(
          anyValue,
          AuditAction.DID_REGISTERED,
          user.address,
          user.address,
          NO_TOKEN,
          didOf(user.address),
          "Identity registered",
          anyValue
        );
    });

    it("lets several different users self-register", async function () {
      const { platformCore, didRegistry, admin, manager, user, other } =
        await loadFixture(deployedPlatform);
      for (const signer of [admin, manager, user, other]) {
        await platformCore.connect(signer).registerIdentity("0xkey", "");
        expect(await didRegistry.hasDID(signer.address)).to.be.true;
      }
    });

    it("reverts when the caller already has a DID", async function () {
      const { platformCore, user } = await loadFixture(deployedPlatform);
      await platformCore.connect(user).registerIdentity("0xuserkey", "");
      await expect(
        platformCore.connect(user).registerIdentity("0xuserkey2", "")
      ).to.be.revertedWith("DIDRegistry: DID already registered");
    });

    it("reverts on an empty public key", async function () {
      const { platformCore, user } = await loadFixture(deployedPlatform);
      await expect(
        platformCore.connect(user).registerIdentity("", "")
      ).to.be.revertedWith("DIDRegistry: empty public key");
    });

    it("registerDIDFor cannot be called directly by anyone but PlatformCore", async function () {
      const { didRegistry, admin, user } = await loadFixture(deployedPlatform);
      await expect(
        didRegistry.connect(admin).registerDIDFor(user.address, "0xkey", "")
      ).to.be.revertedWith("DIDRegistry: caller is not registrar");
    });
  });

  describe("onboarding and roles", function () {
    it("admin can onboard a brand-new user with a DID and role in one tx", async function () {
      const { platformCore, didRegistry, rbacManager, admin, outsider } =
        await loadFixture(seededPlatform);
      await expect(
        platformCore.connect(admin).onboardUser(outsider.address, Role.USER, "0xnewkey", "https://new.example.com")
      ).to.emit(platformCore, "AuditEntry");
      expect(await didRegistry.hasDID(outsider.address)).to.be.true;
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.USER);
      expect((await didRegistry.getDIDDocument(outsider.address)).did).to.equal(didOf(outsider.address));
    });

    it("non-admin cannot onboard a user", async function () {
      const { platformCore, user, outsider } = await loadFixture(seededPlatform);
      await expect(
        platformCore.connect(user).onboardUser(outsider.address, Role.USER, "0xnewkey", "")
      ).to.be.revertedWith("PlatformCore: caller is not ADMIN");
    });

    it("admin can assign a role to a self-registered user", async function () {
      const { platformCore, rbacManager, admin, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(outsider).registerIdentity("0xkey", "");
      await platformCore.connect(admin).assignRole(outsider.address, Role.AUDITOR);
      expect(await rbacManager.getRole(outsider.address)).to.equal(Role.AUDITOR);
    });

    it("non-admin cannot assign roles", async function () {
      const { platformCore, manager, user } = await loadFixture(seededPlatform);
      await expect(
        platformCore.connect(manager).assignRole(user.address, Role.ADMIN)
      ).to.be.revertedWith("PlatformCore: caller is not ADMIN");
    });
  });

  describe("mintAndAllocateAsset", function () {
    it("admin can mint and allocate an asset", async function () {
      const { platformCore, assetNFT, admin, user } = await loadFixture(seededPlatform);
      await platformCore.connect(admin).mintAndAllocateAsset(user.address, "Demo", "D", "Certificate", "ipfs://demo");
      expect(await assetNFT.balanceOf(user.address)).to.equal(1);
      expect((await assetNFT.getAssetMetadata(0)).ownerDID).to.equal(didOf(user.address));
    });

    it("manager can mint and allocate an asset", async function () {
      const { platformCore, assetNFT, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(manager).mintAndAllocateAsset(user.address, "Demo", "D", "License", "ipfs://demo");
      expect(await assetNFT.balanceOf(user.address)).to.equal(1);
    });

    it("emits ASSET_MINTED and ASSET_ALLOCATED", async function () {
      const { platformCore, admin, user } = await loadFixture(seededPlatform);
      const tx = platformCore.connect(admin).mintAndAllocateAsset(user.address, "Audit", "D", "T", "ipfs://a");
      await expect(tx)
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ASSET_MINTED, admin.address, user.address, 0, didOf(user.address), "Audit", anyValue);
      await expect(tx)
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ASSET_ALLOCATED, admin.address, user.address, 0, didOf(user.address), anyValue, anyValue);
    });

    it("user cannot mint", async function () {
      const { platformCore, user } = await loadFixture(seededPlatform);
      await expect(
        platformCore.connect(user).mintAndAllocateAsset(user.address, "Bad", "D", "T", "ipfs://bad")
      ).to.be.revertedWith("PlatformCore: caller is not ADMIN or MANAGER");
    });

    it("requires the recipient to have a DID", async function () {
      const { platformCore, admin, outsider } = await loadFixture(seededPlatform);
      await expect(
        platformCore.connect(admin).mintAndAllocateAsset(outsider.address, "Bad", "D", "T", "ipfs://bad")
      ).to.be.revertedWith("PlatformCore: recipient must have a DID");
    });
  });

  describe("transferAsset", function () {
    async function withMintedToken() {
      const ctx = await seededPlatform();
      await ctx.platformCore
        .connect(ctx.admin)
        .mintAndAllocateAsset(ctx.user.address, "Transferable", "D", "Document", "ipfs://t");
      return { ...ctx, tokenId: 0n };
    }

    it("token owner can transfer through PlatformCore", async function () {
      const { platformCore, assetNFT, user, other, tokenId } = await loadFixture(withMintedToken);
      await platformCore.connect(user).transferAsset(tokenId, other.address);
      expect(await assetNFT.ownerOf(tokenId)).to.equal(other.address);
      expect((await assetNFT.getAssetMetadata(tokenId)).ownerDID).to.equal(didOf(other.address));
    });

    it("emits ASSET_TRANSFERRED with the real caller as actor", async function () {
      const { platformCore, assetNFT, user, other, tokenId } = await loadFixture(withMintedToken);
      const tx = platformCore.connect(user).transferAsset(tokenId, other.address);
      await expect(tx)
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.ASSET_TRANSFERRED, user.address, other.address, tokenId, didOf(other.address), "Ownership transferred", anyValue);
      await expect(tx)
        .to.emit(assetNFT, "OwnershipTransferred")
        .withArgs(tokenId, user.address, other.address, didOf(other.address), anyValue);
    });

    it("admin can transfer someone else's token through PlatformCore", async function () {
      const { platformCore, assetNFT, admin, other, tokenId } = await loadFixture(withMintedToken);
      await platformCore.connect(admin).transferAsset(tokenId, other.address);
      expect(await assetNFT.ownerOf(tokenId)).to.equal(other.address);
    });

    it("a non-owner, non-admin cannot transfer someone else's token", async function () {
      const { platformCore, assetNFT, user, other, tokenId } = await loadFixture(withMintedToken);
      await expect(
        platformCore.connect(other).transferAsset(tokenId, other.address)
      ).to.be.revertedWith("AssetNFT: not token owner or admin");
      expect(await assetNFT.ownerOf(tokenId)).to.equal(user.address);
    });

    it("a manager cannot transfer someone else's token", async function () {
      const { platformCore, manager, tokenId } = await loadFixture(withMintedToken);
      await expect(
        platformCore.connect(manager).transferAsset(tokenId, manager.address)
      ).to.be.revertedWith("AssetNFT: not token owner or admin");
    });

    it("an address with no role or DID cannot transfer someone else's token", async function () {
      const { platformCore, outsider, other, tokenId } = await loadFixture(withMintedToken);
      await expect(
        platformCore.connect(outsider).transferAsset(tokenId, other.address)
      ).to.be.revertedWith("AssetNFT: not token owner or admin");
    });

    it("requires the recipient to have a DID", async function () {
      const { platformCore, user, outsider, tokenId } = await loadFixture(withMintedToken);
      await expect(
        platformCore.connect(user).transferAsset(tokenId, outsider.address)
      ).to.be.revertedWith("PlatformCore: recipient must have a DID");
    });

    it("cannot transfer a revoked token", async function () {
      const { platformCore, admin, user, other, tokenId } = await loadFixture(withMintedToken);
      await platformCore.connect(admin).revokeAsset(tokenId);
      await expect(
        platformCore.connect(user).transferAsset(tokenId, other.address)
      ).to.be.revertedWith("AssetNFT: token is revoked");
    });

    it("reverts for a token that does not exist", async function () {
      const { platformCore, assetNFT, user, other } = await loadFixture(withMintedToken);
      await expect(platformCore.connect(user).transferAsset(99, other.address))
        .to.be.revertedWithCustomError(assetNFT, "ERC721NonexistentToken")
        .withArgs(99);
    });

    it("AssetNFT.transferAssetFor rejects callers other than PlatformCore", async function () {
      const { assetNFT, admin, user, other, tokenId } = await loadFixture(withMintedToken);
      // Even the owner or an admin cannot use the orchestrator-only entry point directly,
      // otherwise anyone could pass a forged operator address.
      await expect(
        assetNFT.connect(user).transferAssetFor(user.address, tokenId, other.address, didOf(other.address))
      ).to.be.revertedWith("AssetNFT: caller is not orchestrator");
      await expect(
        assetNFT.connect(other).transferAssetFor(user.address, tokenId, other.address, didOf(other.address))
      ).to.be.revertedWith("AssetNFT: caller is not orchestrator");
      await expect(
        assetNFT.connect(admin).transferAssetFor(admin.address, tokenId, other.address, didOf(other.address))
      ).to.be.revertedWith("AssetNFT: caller is not orchestrator");
    });
  });

  describe("revokeAsset", function () {
    it("admin can revoke through PlatformCore", async function () {
      const { platformCore, assetNFT, admin, user } = await loadFixture(seededPlatform);
      await platformCore.connect(admin).mintAndAllocateAsset(user.address, "R", "D", "T", "ipfs://r");
      await expect(platformCore.connect(admin).revokeAsset(0)).to.emit(platformCore, "AuditEntry");
      expect((await assetNFT.getAssetMetadata(0)).revoked).to.be.true;
    });

    it("non-admin cannot revoke", async function () {
      const { platformCore, admin, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(admin).mintAndAllocateAsset(user.address, "R", "D", "T", "ipfs://r");
      await expect(platformCore.connect(manager).revokeAsset(0)).to.be.revertedWith(
        "PlatformCore: caller is not ADMIN"
      );
    });
  });
});
