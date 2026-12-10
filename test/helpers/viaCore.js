const { ethers } = require("hardhat");

/**
 * Unit-test helper for the base contracts, which accept writes only from PlatformCore and
 * take the real caller as their first argument.
 *
 * Wraps `contract` so that tests can keep writing `contract.connect(user).fn(a, b)`: every
 * state-changing call is sent by `core` (an EOA standing in for PlatformCore) as
 * `fn(user.address, a, b)`. Views pass straight through. Functions listed in `noCaller`
 * are sent by `core` unchanged, without a caller argument. `contract.raw` is the
 * unwrapped contract, for testing what a direct call does.
 */
function viaCore(contract, core, defaultSigner, { noCaller = [] } = {}) {
  const make = (signer) =>
    new Proxy(contract, {
      get(target, prop) {
        if (prop === "connect") return (s) => make(s);
        if (prop === "raw") return target;
        if (typeof prop === "string") {
          let fragment = null;
          try {
            fragment = target.interface.getFunction(prop);
          } catch {
            fragment = null;
          }
          if (fragment && fragment.stateMutability !== "view" && fragment.stateMutability !== "pure") {
            if (noCaller.includes(prop)) {
              return (...args) => target.connect(core)[prop](...args);
            }
            return (...args) => target.connect(core)[prop](signer.address, ...args);
          }
        }
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  return make(defaultSigner);
}

/** An otherwise unused Hardhat account that plays PlatformCore in unit tests. */
async function coreStandIn() {
  const signers = await ethers.getSigners();
  return signers[signers.length - 1];
}

/** DIDRegistry wired to the stand-in core, wrapped with viaCore. */
async function deployRegistry() {
  const [deployer] = await ethers.getSigners();
  const core = await coreStandIn();
  const registry = await (await ethers.getContractFactory("DIDRegistry")).deploy();
  await registry.setCore(core.address);
  return viaCore(registry, core, deployer);
}

/** DIDRegistry and RBACManager wired to the stand-in core, both wrapped with viaCore. */
async function deployRoles(adminTransferDelay = 3600) {
  const [deployer] = await ethers.getSigners();
  const core = await coreStandIn();
  const didRegistry = await deployRegistry();
  const rbac = await (await ethers.getContractFactory("RBACManager")).deploy(
    await didRegistry.getAddress(),
    adminTransferDelay
  );
  await rbac.setCore(core.address);
  return { didRegistry, rbac: viaCore(rbac, core, deployer, { noCaller: ["moveRole"] }), core };
}

module.exports = { viaCore, coreStandIn, deployRegistry, deployRoles };
