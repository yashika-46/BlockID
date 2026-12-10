const { ethers } = require("hardhat");
const { deployPlatform } = require("../../scripts/lib/deployPlatform");

const Role = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 };
const AuditAction = {
  DID_REGISTERED: 0,
  DID_UPDATED: 1,
  DID_REVOKED: 2,
  ROLE_ASSIGNED: 3,
  ROLE_REVOKED: 4,
  ASSET_MINTED: 5,
  ASSET_ALLOCATED: 6,
  ASSET_TRANSFERRED: 7,
  ASSET_REVOKED: 8,
  ROLE_MOVED: 9
};

/**
 * The exact deployment that scripts/deploy.js produces, with no extra roles or DIDs
 * for PlatformCore.
 */
async function deployedPlatform() {
  const contracts = await deployPlatform(ethers);
  const [admin, manager, user, other, outsider] = await ethers.getSigners();
  return { ...contracts, admin, manager, user, other, outsider };
}

/**
 * Deployed platform plus demo accounts created only through PlatformCore, the way
 * seed.js does it: self-registration, then roles assigned by the admin.
 */
async function seededPlatform() {
  const ctx = await deployedPlatform();
  const { platformCore, admin, manager, user, other } = ctx;

  for (const signer of [admin, manager, user, other]) {
    await platformCore.connect(signer).registerIdentity(`0x${signer.address.slice(2)}`, "");
  }
  await platformCore.connect(admin).assignRole(manager.address, Role.MANAGER);
  await platformCore.connect(admin).assignRole(user.address, Role.USER);
  await platformCore.connect(admin).assignRole(other.address, Role.USER);

  return ctx;
}

module.exports = { deployedPlatform, seededPlatform, Role, AuditAction };
