/**
 * Runs the real backend app in-process against the Hardhat test chain and an in-memory
 * PGlite database. Nothing is mocked: SIWE messages are signed by Hardhat accounts and
 * roles are read live from the deployed contracts.
 */
const hre = require("hardhat");
const request = require("supertest");
const crypto = require("crypto");
const { SiweMessage } = require("siwe");
const { openDb } = require("../../backend/src/db");
const { createChain } = require("../../backend/src/chain");
const { Indexer } = require("../../backend/src/indexer");
const { createVault } = require("../../backend/src/vault");
const { createApp } = require("../../backend/src/app");

const DOMAIN = "localhost:3000";
const open = [];

/** Closes every database opened by startBackend (call from afterEach). */
async function closeBackends() {
  while (open.length) await open.pop().close();
}

async function deploymentOf(ctx) {
  const names = ["DIDRegistry", "RBACManager", "AssetNFT", "CredentialRegistry", "PlatformCore"];
  const abis = {};
  for (const n of names) abis[n] = (await hre.artifacts.readArtifact(n)).abi;
  return {
    addresses: {
      DIDRegistry: await ctx.didRegistry.getAddress(),
      RBACManager: await ctx.rbacManager.getAddress(),
      AssetNFT: await ctx.assetNFT.getAddress(),
      CredentialRegistry: await ctx.credentialRegistry.getAddress(),
      PlatformCore: await ctx.platformCore.getAddress(),
      chainId: 31337,
      deployBlock: ctx.deployBlock
    },
    abis
  };
}

function testConfig(overrides = {}) {
  return {
    siweDomains: [DOMAIN],
    jwtSecret: crypto.randomBytes(32).toString("hex"),
    sessionTtlSeconds: 15 * 60,
    nonceTtlSeconds: 5 * 60,
    secureCookies: false,
    seedIpfsDir: null,
    ...overrides
  };
}

/** { app, db, chain, indexer, vault, config } wired to the deployed platform in `ctx`. */
async function startBackend(ctx, { confirmations = 0, config: overrides } = {}) {
  // TEST_DATABASE_URL runs the same tests against a real PostgreSQL server.
  const db = await openDb({ databaseUrl: process.env.TEST_DATABASE_URL, dataDir: ":memory:" });
  open.push(db);
  if (process.env.TEST_DATABASE_URL) {
    await db.query(
      "TRUNCATE siwe_nonces, indexer_state, audit_entries, token_transfers, metadata_objects, vault_records, vault_access_log, vc_credentials"
    );
  }
  const chain = createChain(hre.ethers.provider, await deploymentOf(ctx));
  const indexer = new Indexer({ db, chain, confirmations });
  const vault = createVault(crypto.randomBytes(32));
  const config = testConfig(overrides);
  const app = createApp({ db, chain, indexer, vault, config, log: () => {} });
  return { app, db, chain, indexer, vault, config };
}

/** The DID the platform gives `address` on the Hardhat chain (before any key rotation). */
const didOf = (address) => `did:ethr:0x7a69:${address.toLowerCase()}`;

/**
 * Builds an EIP-4361 message for `signer`. It names the signer's own DID as its Resource,
 * as the login page does; pass `resources` to name another DID, or `resources: undefined`
 * to leave it out.
 */
function siweMessage(address, nonce, overrides = {}) {
  return new SiweMessage({
    resources: [didOf(address)],
    domain: DOMAIN,
    address,
    statement: "Sign in to BlockID",
    uri: `http://${DOMAIN}`,
    version: "1",
    chainId: 31337,
    nonce,
    issuedAt: new Date().toISOString(),
    ...overrides
  }).prepareMessage();
}

/**
 * Signs in `signer` and returns a supertest agent holding the session cookie, plus the
 * message and signature used (for replay tests).
 */
async function signIn(app, signer, overrides = {}) {
  const agent = request.agent(app);
  const { body } = await agent.get("/api/auth/nonce").expect(200);
  const message = siweMessage(signer.address, body.nonce, overrides);
  const signature = await signer.signMessage(message);
  const res = await agent.post("/api/auth/verify").send({ message, signature });
  return { agent, res, message, signature };
}

module.exports = { startBackend, closeBackends, signIn, siweMessage, deploymentOf, didOf, DOMAIN };
