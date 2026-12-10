/**
 * Shared helpers for the Phase 2 scripts (Safe admin and guardian recovery).
 */
const fs = require("fs");
const path = require("path");
const { safeAt } = require("./safe");

const LOCAL_NETWORKS = new Set(["hardhat", "localhost"]);

function isLocal(hre) {
  return LOCAL_NETWORKS.has(hre.network.name);
}

/** Contracts from the record that scripts/deploy.js wrote for this network. */
async function loadPlatform(hre) {
  const file = path.join(__dirname, `../../deployments/${hre.network.name}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`No deployment record at deployments/${hre.network.name}.json. Run scripts/deploy.js first.`);
  }
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const at = (name) => hre.ethers.getContractAt(name, d[name]);
  return {
    deployment: d,
    didRegistry: await at("DIDRegistry"),
    rbacManager: await at("RBACManager"),
    assetNFT: await at("AssetNFT"),
    platformCore: await at("PlatformCore")
  };
}

/** Owners for a new Safe: SAFE_OWNERS, or Hardhat accounts #8-#10 on a local network. */
async function safeOwners(hre) {
  if (process.env.SAFE_OWNERS) {
    const owners = process.env.SAFE_OWNERS.split(",").map((a) => a.trim()).filter(Boolean);
    owners.forEach((a) => {
      if (!hre.ethers.isAddress(a)) throw new Error(`SAFE_OWNERS: not an address: ${a}`);
    });
    return owners;
  }
  if (isLocal(hre)) {
    const signers = await hre.ethers.getSigners();
    return signers.slice(8, 11).map((s) => s.address);
  }
  throw new Error("Set SAFE_OWNERS in .env to three comma-separated owner addresses");
}

/** Two owner signers for co-signing: SAFE_SIGNER_KEYS, or Hardhat accounts #8-#9 locally. */
async function safeSigners(hre) {
  if (process.env.SAFE_SIGNER_KEYS) {
    return process.env.SAFE_SIGNER_KEYS.split(",")
      .map((k) => k.trim())
      .filter(Boolean)
      .map((k) => new hre.ethers.Wallet(k, hre.ethers.provider));
  }
  if (isLocal(hre)) {
    const signers = await hre.ethers.getSigners();
    return signers.slice(8, 10);
  }
  throw new Error("Set SAFE_SIGNER_KEYS in .env to two owner private keys, or use the Safe web app instead");
}

async function loadSafe(hre, runner) {
  const address = process.env.SAFE_ADDRESS;
  if (!address || !hre.ethers.isAddress(address)) {
    throw new Error("Set SAFE_ADDRESS in .env to the Safe created by scripts/phase2/create-safe.js");
  }
  return safeAt(hre.ethers, address, runner);
}

function explorer(hre, hash) {
  return hre.network.name === "sepolia" ? `https://sepolia.etherscan.io/tx/${hash}` : hash;
}

module.exports = { isLocal, loadPlatform, safeOwners, safeSigners, loadSafe, explorer };
