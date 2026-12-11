/**
 * Gas used per BlockID operation, for the evaluation chapter.
 *
 *   npx hardhat run scripts/phase5/gas-report.js
 *
 * Measures real transactions on the local Hardhat chain (same EVM version, cancun, and
 * same compiler settings as the Sepolia deployment), so the gas *units* are what Sepolia
 * charges for the same call with the same state, give or take a few hundred gas where a DID
 * string is stored (it names the network: did:ethr:0x7a69: locally, did:ethr:sepolia: there). Cost in ETH depends on the gas price at
 * the time; the table shows it at two example prices. Writes docs/phase5/gas-report.{json,md}.
 */
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { deployPlatform } = require("../lib/deployPlatform");
const { prepareMetadata } = require("../lib/metadata");

const PRICES_GWEI = [2, 20];
const Role = { MANAGER: 1, AUDITOR: 2, USER: 3 };

async function main() {
  const { ethers } = hre;
  const [admin, manager, user, other, g1, g2, g3, newKey, fresh] = await ethers.getSigners();
  const rows = [];
  const measure = async (group, op, txPromise) => {
    const tx = await txPromise;
    const r = await tx.wait();
    rows.push({ group, op, gas: Number(r.gasUsed), txHash: r.hash });
    return r;
  };

  // Deployment: measure each contract and the four wiring calls.
  const f = await deployPlatform(ethers, { adminTransferDelay: 3600 });
  const names = { didRegistry: "DIDRegistry", rbacManager: "RBACManager", assetNFT: "AssetNFT", credentialRegistry: "CredentialRegistry", platformCore: "PlatformCore" };
  for (const [key, name] of Object.entries(names)) {
    const r = await f[key].deploymentTransaction().wait();
    rows.push({ group: "Deploy", op: `deploy ${name}`, gas: Number(r.gasUsed), txHash: r.hash });
  }
  const pc = f.platformCore;

  await measure("Identity", "registerIdentity (self-register a DID)", pc.connect(manager).registerIdentity("0x02" + "ab".repeat(32), ""));
  await measure("Identity", "updateIdentity", pc.connect(manager).updateIdentity("0x02" + "cd".repeat(32), "https://example.org"));
  await pc.connect(user).registerIdentity("0x02" + "ab".repeat(32), "");
  await pc.connect(other).registerIdentity("0x02" + "ab".repeat(32), "");
  await pc.connect(admin).registerIdentity("0x02" + "ab".repeat(32), "");

  await measure("Roles", "assignRole (grant Manager)", pc.connect(admin).assignRole(manager.address, Role.MANAGER));
  await measure("Roles", "assignRole (Manager grants User)", pc.connect(manager).assignRole(user.address, Role.USER));
  await measure("Roles", "onboardUser (new DID + role in one tx)", pc.connect(admin).onboardUser(fresh.address, Role.AUDITOR, "0xk", ""));
  await measure("Roles", "revokeRole", pc.connect(admin).revokeRole(fresh.address));

  const c = prepareMetadata({ name: "Clearance L2", tokenType: "CREDENTIAL" });
  const a = prepareMetadata({ name: "Laptop", tokenType: "ASSET" });
  await measure("Tokens", "mintCredential (soulbound)", pc.connect(manager).mintCredential(user.address, c.cid, c.contentHash));
  await measure("Tokens", "mintAsset", pc.connect(manager).mintAsset(user.address, a.cid, a.contentHash));
  await measure("Tokens", "requestTransfer (owner)", pc.connect(user).requestTransfer(1, other.address));
  await measure("Tokens", "approveTransfer (Manager; token moves)", pc.connect(manager).approveTransfer(1));
  await measure("Tokens", "revokeToken", pc.connect(manager).revokeToken(0));

  const h = ethers.id("credential-1");
  await measure("Verifiable Credentials", "anchorCredential", pc.connect(manager).anchorCredential(h, user.address));
  await measure("Verifiable Credentials", "revokeCredential", pc.connect(manager).revokeCredential(h));

  await measure("Recovery", "setGuardians (3 guardians)", pc.connect(other).setGuardians([g1.address, g2.address, g3.address]));
  await measure("Recovery", "approveRecovery (1st guardian)", pc.connect(g1).approveRecovery(other.address, newKey.address));
  await measure("Recovery", "approveRecovery (2nd guardian; recovery runs)", pc.connect(g2).approveRecovery(other.address, newKey.address));
  await measure("Recovery", "rotateKey", pc.connect(user).rotateKey((await ethers.getSigners())[12].address, "0xnew"));

  await measure("Governance", "pause", pc.connect(admin).pause());
  await measure("Governance", "unpause", pc.connect(admin).unpause());
  await measure("Governance", "beginAdminTransfer", pc.connect(admin).beginAdminTransfer(manager.address));
  await hre.network.provider.send("evm_increaseTime", [3600]);
  await measure("Governance", "acceptAdminTransfer", pc.connect(manager).acceptAdminTransfer());

  const eth = (gas, gwei) => (gas * gwei) / 1e9;
  const out = { generatedAt: new Date().toISOString(), compiler: hre.config.solidity.compilers[0], pricesGwei: PRICES_GWEI, rows };
  const dir = path.join(__dirname, "../../docs/phase5");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "gas-report.json"), JSON.stringify(out, null, 2) + "\n");
  const md = [
    "# Gas per operation",
    "",
    `Measured by \`scripts/phase5/gas-report.js\` on ${out.generatedAt.slice(0, 10)}: Solidity 0.8.28, optimizer 200 runs, viaIR, EVM cancun, on the local Hardhat chain. Gas units match Sepolia for the same call and state, within a few hundred gas where a DID string (which names the network) is stored. ETH cost = gas x price; the two prices are examples, not quotes.`,
    "",
    `| Group | Operation | Gas | ETH at ${PRICES_GWEI[0]} gwei | ETH at ${PRICES_GWEI[1]} gwei |`,
    "| --- | --- | ---: | ---: | ---: |",
    ...rows.map((r) => `| ${r.group} | ${r.op} | ${r.gas.toLocaleString("en-US")} | ${eth(r.gas, PRICES_GWEI[0]).toFixed(6)} | ${eth(r.gas, PRICES_GWEI[1]).toFixed(6)} |`)
  ];
  const total = rows.filter((r) => r.group === "Deploy").reduce((s, r) => s + r.gas, 0);
  md.push("", `Deploying all five contracts costs ${total.toLocaleString("en-US")} gas, plus four setCore wiring calls.`);
  fs.writeFileSync(path.join(dir, "gas-report.md"), md.join("\n") + "\n");
  console.log(md.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
