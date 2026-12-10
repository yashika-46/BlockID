const { ethers } = require("hardhat");
const { deployPlatform } = require("../../scripts/lib/deployPlatform");

const Role = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 };
const TokenType = { CREDENTIAL: 0, ASSET: 1 };
// Must match PlatformCore.AuditAction, in order.
const AuditAction = Object.fromEntries(
  [
    "DID_REGISTERED",
    "DID_UPDATED",
    "DID_REVOKED",
    "KEY_ROTATED",
    "GUARDIANS_SET",
    "RECOVERY_APPROVED",
    "DID_RECOVERED",
    "ROLE_ASSIGNED",
    "ROLE_REVOKED",
    "ROLE_MOVED",
    "ADMIN_TRANSFER_STARTED",
    "ADMIN_TRANSFER_CANCELED",
    "ADMIN_TRANSFERRED",
    "CREDENTIAL_MINTED",
    "ASSET_MINTED",
    "TRANSFER_REQUESTED",
    "TRANSFER_CANCELED",
    "TRANSFER_APPROVED",
    "TOKEN_REVOKED",
    "PLATFORM_PAUSED",
    "PLATFORM_UNPAUSED",
    "VC_ANCHORED",
    "VC_REVOKED"
  ].map((name, i) => [name, i])
);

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

module.exports = { deployedPlatform, seededPlatform, Role, TokenType, AuditAction };
