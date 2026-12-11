/**
 * Starts the BlockID backend: API on http://127.0.0.1:4000 plus the event indexer.
 * Needs a running chain (npx hardhat node) and a deployment (npm run deploy:local).
 */
require("dotenv").config({ path: require("path").join(__dirname, "../.env"), quiet: true });
const { ethers } = require("ethers");
const { loadConfig, DEFAULT_SIWE_DOMAINS } = require("./config");
const { openDb } = require("./db");
const { loadDeployment, createChain } = require("./chain");
const { Indexer } = require("./indexer");
const { createVault } = require("./vault");
const { createApp } = require("./app");

async function main() {
  const config = loadConfig();
  const deployment = loadDeployment();
  const provider = new ethers.JsonRpcProvider(config.rpcUrl);
  const chain = createChain(provider, deployment);

  const network = await provider.getNetwork().catch(() => null);
  if (!network) throw new Error(`no chain at ${config.rpcUrl}; start it with: npx hardhat node`);
  if (Number(network.chainId) !== Number(deployment.addresses.chainId)) {
    throw new Error(
      `addresses.json is for chain ${deployment.addresses.chainId} but ${config.rpcUrl} is chain ${network.chainId}`
    );
  }
  const code = await provider.getCode(deployment.addresses.PlatformCore);
  if (code === "0x") throw new Error("PlatformCore is not deployed on this chain; run: npm run deploy:local");

  const db = await openDb({ databaseUrl: config.databaseUrl, dataDir: config.pgliteDir });
  const indexer = new Indexer({ db, chain, confirmations: config.confirmations, log: console.log });
  const vault = createVault(config.vaultMasterKey);
  const app = createApp({ db, chain, indexer, vault, config });

  indexer.start(config.pollMs);
  const server = app.listen(config.port, config.host, () => {
    console.log(`BlockID backend on http://${config.host}:${config.port}`);
    console.log(`  database: ${db.engine === "postgres" ? "PostgreSQL (DATABASE_URL)" : `PGlite in ${config.pgliteDir}`}`);
    console.log(`  chain ${network.chainId} at ${config.rpcUrl}, indexer waits ${config.confirmations} confirmations`);
    console.log(`  sign-in accepted from: ${process.env.SIWE_DOMAINS || DEFAULT_SIWE_DOMAINS}`);
  });

  const shutdown = async () => {
    server.close();
    await indexer.stop();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
