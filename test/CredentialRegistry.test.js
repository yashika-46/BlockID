/**
 * Phase 4: CredentialRegistry and the PlatformCore functions that write to it.
 */
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { seededPlatform, deployedPlatform, AuditAction } = require("./helpers/fixtures");
const { coreStandIn } = require("./helpers/viaCore");

const NO_TOKEN = ethers.MaxUint256;
const H1 = ethers.id("credential one");
const H2 = ethers.id("credential two");

describe("CredentialRegistry (Phase 4)", function () {
  describe("base contract", function () {
    async function standalone() {
      const [deployer, issuer, key, subject, stranger] = await ethers.getSigners();
      const core = await coreStandIn();
      const registry = await (await ethers.getContractFactory("CredentialRegistry")).deploy();
      await registry.setCore(core.address);
      return { registry, core, deployer, issuer, key, subject, stranger };
    }

    it("setCore is one-time and deployer-only", async function () {
      const [deployer, other] = await ethers.getSigners();
      const registry = await (await ethers.getContractFactory("CredentialRegistry")).deploy();
      await expect(registry.connect(other).setCore(other.address)).to.be.revertedWith("CredentialRegistry: caller is not deployer");
      await expect(registry.setCore(ethers.ZeroAddress)).to.be.revertedWith("CredentialRegistry: zero core");
      await expect(registry.setCore(other.address)).to.emit(registry, "CoreSet").withArgs(other.address);
      await expect(registry.setCore(deployer.address)).to.be.revertedWith("CredentialRegistry: core already set");
    });

    it("only the core writes", async function () {
      const { registry, issuer, key, subject, stranger } = await loadFixture(standalone);
      await expect(registry.connect(stranger).anchor(H1, issuer.address, key.address, subject.address)).to.be.revertedWith(
        "CredentialRegistry: caller is not PlatformCore"
      );
      await expect(registry.connect(stranger).revoke(H1, stranger.address)).to.be.revertedWith(
        "CredentialRegistry: caller is not PlatformCore"
      );
    });

    it("anchors once, revokes once, and never re-anchors a revoked hash", async function () {
      const { registry, core, issuer, key, subject } = await loadFixture(standalone);
      const c = registry.connect(core);
      expect(await registry.isValid(H1)).to.equal(false);
      expect((await registry.getRecord(H1)).anchoredAt).to.equal(0n);

      await expect(c.anchor(H1, issuer.address, key.address, subject.address))
        .to.emit(registry, "CredentialAnchored")
        .withArgs(H1, issuer.address, subject.address, key.address, anyValue);
      expect(await registry.isValid(H1)).to.equal(true);
      expect(await registry.isAnchored(H1)).to.equal(true);
      expect(await registry.anchoredCount()).to.equal(1n);
      const rec = await registry.getRecord(H1);
      expect([rec.issuer, rec.issuerKey, rec.subject]).to.deep.equal([issuer.address, key.address, subject.address]);
      expect(rec.revokedAt).to.equal(0n);

      await expect(c.anchor(H1, issuer.address, key.address, subject.address)).to.be.revertedWith(
        "CredentialRegistry: already anchored"
      );

      await expect(c.revoke(H1, key.address)).to.emit(registry, "CredentialRevoked").withArgs(H1, key.address, anyValue);
      expect(await registry.isValid(H1)).to.equal(false);
      expect(await registry.isAnchored(H1)).to.equal(true);
      expect((await registry.getRecord(H1)).revokedBy).to.equal(key.address);
      await expect(c.revoke(H1, key.address)).to.be.revertedWith("CredentialRegistry: already revoked");
      await expect(c.anchor(H1, issuer.address, key.address, subject.address)).to.be.revertedWith(
        "CredentialRegistry: already anchored"
      );
      await expect(c.revoke(H2, key.address)).to.be.revertedWith("CredentialRegistry: unknown credential");
    });

    it("rejects empty values", async function () {
      const { registry, core, issuer, key, subject } = await loadFixture(standalone);
      const c = registry.connect(core);
      await expect(c.anchor(ethers.ZeroHash, issuer.address, key.address, subject.address)).to.be.revertedWith(
        "CredentialRegistry: empty hash"
      );
      await expect(c.anchor(H1, ethers.ZeroAddress, key.address, subject.address)).to.be.revertedWith(
        "CredentialRegistry: zero issuer"
      );
      await expect(c.anchor(H1, issuer.address, key.address, ethers.ZeroAddress)).to.be.revertedWith(
        "CredentialRegistry: zero subject"
      );
    });
  });

  describe("through PlatformCore", function () {
    it("is wired to PlatformCore by the deployment", async function () {
      const { credentialRegistry, platformCore } = await loadFixture(deployedPlatform);
      expect(await credentialRegistry.core()).to.equal(await platformCore.getAddress());
      expect(await platformCore.credentialRegistry()).to.equal(await credentialRegistry.getAddress());
    });

    it("a Manager anchors a credential: record by DID identity, one AuditEntry with the hash", async function () {
      const { platformCore, credentialRegistry, didRegistry, manager, user } = await loadFixture(seededPlatform);
      const did = (await didRegistry.getDIDDocument(user.address)).did;
      await expect(platformCore.connect(manager).anchorCredential(H1, user.address))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.VC_ANCHORED, manager.address, user.address, NO_TOKEN, did, H1, anyValue);
      const rec = await credentialRegistry.getRecord(H1);
      expect(rec.issuer).to.equal(manager.address);
      expect(rec.issuerKey).to.equal(manager.address);
      expect(rec.subject).to.equal(user.address);
      expect(await credentialRegistry.isValid(H1)).to.equal(true);
    });

    it("the Admin can anchor; Users, Auditors and outsiders cannot", async function () {
      const { platformCore, admin, user, other, outsider } = await loadFixture(seededPlatform);
      await platformCore.connect(admin).anchorCredential(H1, user.address);
      for (const s of [user, other, outsider]) {
        await expect(platformCore.connect(s).anchorCredential(H2, user.address)).to.be.revertedWith(
          "PlatformCore: caller is not ADMIN or MANAGER"
        );
      }
    });

    it("the holder must have an active DID", async function () {
      const { platformCore, manager, outsider, user } = await loadFixture(seededPlatform);
      await expect(platformCore.connect(manager).anchorCredential(H1, outsider.address)).to.be.revertedWith(
        "PlatformCore: subject must have a DID"
      );
      await platformCore.connect(user).revokeIdentity();
      await expect(platformCore.connect(manager).anchorCredential(H1, user.address)).to.be.revertedWith(
        "PlatformCore: subject must have a DID"
      );
    });

    it("any Manager or the Admin revokes; a User cannot; revoked stays revoked", async function () {
      const { platformCore, credentialRegistry, didRegistry, admin, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(manager).anchorCredential(H1, user.address);
      await expect(platformCore.connect(user).revokeCredential(H1)).to.be.revertedWith(
        "PlatformCore: caller is not ADMIN or MANAGER"
      );
      const did = (await didRegistry.getDIDDocument(user.address)).did;
      await expect(platformCore.connect(admin).revokeCredential(H1))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.VC_REVOKED, admin.address, user.address, NO_TOKEN, did, H1, anyValue);
      expect(await credentialRegistry.isValid(H1)).to.equal(false);
      await expect(platformCore.connect(manager).anchorCredential(H1, user.address)).to.be.revertedWith(
        "CredentialRegistry: already anchored"
      );
      await expect(platformCore.connect(manager).revokeCredential(H2)).to.be.revertedWith(
        "CredentialRegistry: unknown credential"
      );
    });

    it("pause stops anchoring and Manager revocation; the admin can still revoke (P5-1)", async function () {
      const { platformCore, admin, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(manager).anchorCredential(H1, user.address);
      await platformCore.connect(admin).pause();
      await expect(platformCore.connect(manager).anchorCredential(H2, user.address)).to.be.revertedWithCustomError(
        platformCore,
        "EnforcedPause"
      );
      await expect(platformCore.connect(manager).revokeCredential(H1)).to.be.revertedWith(
        "PlatformCore: only the admin may revoke while paused"
      );
      await platformCore.connect(admin).revokeCredential(H1);
    });

    it("a holder's key rotation keeps the credential bound to the same DID", async function () {
      const { platformCore, credentialRegistry, manager, user } = await loadFixture(seededPlatform);
      const [newKey] = (await ethers.getSigners()).slice(12, 13);
      await platformCore.connect(manager).anchorCredential(H1, user.address);
      await platformCore.connect(user).rotateKey(newKey.address, "0xnew");
      expect((await credentialRegistry.getRecord(H1)).subject).to.equal(user.address);
      // The revocation entry names the holder's current key.
      await expect(platformCore.connect(manager).revokeCredential(H1))
        .to.emit(platformCore, "AuditEntry")
        .withArgs(anyValue, AuditAction.VC_REVOKED, manager.address, newKey.address, NO_TOKEN, anyValue, H1, anyValue);
    });

    it("a Manager whose role was revoked can no longer issue", async function () {
      const { platformCore, admin, manager, user } = await loadFixture(seededPlatform);
      await platformCore.connect(admin).revokeRole(manager.address);
      await expect(platformCore.connect(manager).anchorCredential(H1, user.address)).to.be.revertedWith(
        "PlatformCore: caller is not ADMIN or MANAGER"
      );
    });
  });
});

