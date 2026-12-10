/**
 * Phase 1 gate: every direct call to a base contract reverts, and every PlatformCore
 * action emits exactly one AuditEntry.
 *
 * Both checks are driven by the ABIs, so a state-changing function added later to any
 * contract is covered automatically (or fails the coverage check below until it is).
 */
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { seededPlatform, Role } = require("./helpers/fixtures");
const { prepareMetadata } = require("../scripts/lib/metadata");

function writeFunctions(contract) {
  return contract.interface.fragments.filter(
    (f) => f.type === "function" && f.stateMutability !== "view" && f.stateMutability !== "pure"
  );
}

/** Plausible arguments for a function, so a call fails on access control, not on decoding. */
function dummyArgs(fragment, addr) {
  const value = (param) => {
    if (param.baseType === "array") return [addr, addr, addr];
    if (param.type === "address") return addr;
    if (param.type.startsWith("uint")) return 0;
    if (param.type === "string") return "x";
    if (param.type === "bytes32") return ethers.id("x");
    if (param.type === "bytes") return "0x";
    if (param.type === "bool") return true;
    throw new Error(`dummyArgs: unhandled type ${param.type}`);
  };
  return fragment.inputs.map(value);
}

describe("Phase 1 gate: no bypass of PlatformCore", function () {
  for (const name of ["didRegistry", "rbacManager", "assetNFT", "credentialRegistry"]) {
    it(`every state-changing function of ${name} reverts when called directly`, async function () {
      const ctx = await loadFixture(seededPlatform);
      const contract = ctx[name];
      const fns = writeFunctions(contract);
      expect(fns.length).to.be.greaterThan(1);

      // The admin (deployer of every contract), a manager and a plain user all try.
      for (const signer of [ctx.admin, ctx.manager, ctx.user]) {
        for (const fn of fns) {
          const args = dummyArgs(fn, signer.address);
          await expect(
            contract.connect(signer)[fn.format("sighash")](...args),
            `${name}.${fn.format("sighash")} from ${signer.address}`
          ).to.be.reverted;
        }
      }
    });
  }

  it("every PlatformCore action emits exactly one AuditEntry", async function () {
    const ctx = await loadFixture(seededPlatform);
    const { platformCore, admin, manager, user, other, outsider } = ctx;
    const [g1, g2, g3, newKey, recovered, managerKey2] = (await ethers.getSigners()).slice(11, 17);
    const auditTopic = platformCore.interface.getEvent("AuditEntry").topicHash;
    const coreAddress = (await platformCore.getAddress()).toLowerCase();
    const covered = new Set();

    async function action(name, txPromise) {
      const receipt = await (await txPromise).wait();
      const entries = receipt.logs.filter(
        (l) => l.address.toLowerCase() === coreAddress && l.topics[0] === auditTopic
      );
      expect(entries.length, `${name} AuditEntry count`).to.equal(1);
      covered.add(name);
    }

    const m = (n, t = "ASSET") => prepareMetadata({ name: n, tokenType: t });
    const c = m("Clearance", "CREDENTIAL");
    const a = m("Laptop");

    await action("registerIdentity", platformCore.connect(outsider).registerIdentity("0xk", ""));
    await action("updateIdentity", platformCore.connect(outsider).updateIdentity("0xk2", "https://x"));
    await action("assignRole", platformCore.connect(manager).assignRole(outsider.address, Role.USER));
    await action("revokeRole", platformCore.connect(manager).revokeRole(outsider.address));
    // onboardUser for an address that already has a DID only assigns the role: one entry.
    await action("onboardUser", platformCore.connect(admin).onboardUser(outsider.address, Role.USER, "0xk", ""));
    await action("mintCredential", platformCore.connect(manager).mintCredential(user.address, c.cid, c.contentHash));
    await action("mintAsset", platformCore.connect(manager).mintAsset(user.address, a.cid, a.contentHash));
    await action("requestTransfer", platformCore.connect(user).requestTransfer(1, other.address));
    await action("cancelTransfer", platformCore.connect(user).cancelTransfer(1));
    await platformCore.connect(user).requestTransfer(1, other.address);
    await action("approveTransfer", platformCore.connect(manager).approveTransfer(1));
    await action("revokeToken", platformCore.connect(manager).revokeToken(0));
    const vcHash = ethers.id("a verifiable credential");
    await action("anchorCredential", platformCore.connect(manager).anchorCredential(vcHash, user.address));
    await action("revokeCredential", platformCore.connect(manager).revokeCredential(vcHash));
    await action("pause", platformCore.connect(admin).pause());
    await action("unpause", platformCore.connect(admin).unpause());
    await action("setGuardians", platformCore.connect(user).setGuardians([g1.address, g2.address, g3.address]));
    await action("approveRecovery", platformCore.connect(g1).approveRecovery(user.address, recovered.address));
    // The approval that reaches the threshold executes the recovery: still one entry.
    await action("approveRecovery", platformCore.connect(g2).approveRecovery(user.address, recovered.address));
    await action("reclaimRole", platformCore.connect(outsider).reclaimRole(user.address));
    await action("rotateKey", platformCore.connect(manager).rotateKey(managerKey2.address, "0xnew"));
    await action("revokeIdentity", platformCore.connect(outsider).revokeIdentity());
    await action("beginAdminTransfer", platformCore.connect(admin).beginAdminTransfer(other.address));
    await action("cancelAdminTransfer", platformCore.connect(admin).cancelAdminTransfer());
    await platformCore.connect(admin).beginAdminTransfer(newKey.address);
    await platformCore.connect(newKey).registerIdentity("0xn", "");
    await time.increase(await ctx.rbacManager.adminTransferDelay());
    await action("acceptAdminTransfer", platformCore.connect(newKey).acceptAdminTransfer());

    const all = writeFunctions(platformCore).map((f) => f.name);
    const missing = all.filter((n) => !covered.has(n));
    expect(missing, "PlatformCore actions not exercised by this gate").to.deep.equal([]);
  });
});
