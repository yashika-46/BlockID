/**
 * Publishes the source of all five contracts on Etherscan, using the record that
 * scripts/deploy.js wrote to deployments/<network>.json.
 *
 *   npx hardhat run scripts/verify.js --network sepolia
 *
 * Needs ETHERSCAN_API_KEY in .env. Safe to re-run: already-verified contracts are skipped.
 */
const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  if (!process.env.ETHERSCAN_API_KEY) {
    throw new Error("Set ETHERSCAN_API_KEY in .env first");
  }
  const file = path.join(__dirname, `../deployments/${hre.network.name}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`No deployment record at deployments/${hre.network.name}.json. Run deploy.js first.`);
  }
  const deployment = JSON.parse(fs.readFileSync(file, "utf8"));

  for (const name of ["DIDRegistry", "RBACManager", "AssetNFT", "CredentialRegistry", "PlatformCore"]) {
    const address = deployment[name];
    console.log(`Verifying ${name} at ${address} ...`);
    try {
      await hre.run("verify:verify", {
        address,
        contract: `contracts/${name}.sol:${name}`,
        constructorArguments: deployment.constructorArgs[name]
      });
    } catch (e) {
      if (/already verified/i.test(e.message)) {
        console.log(`${name} is already verified`);
      } else {
        throw e;
      }
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
