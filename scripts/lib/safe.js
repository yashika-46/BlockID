/**
 * Minimal helpers for Safe v1.4.1 multisigs, used by the tests and the Sepolia scripts.
 *
 * The ABI and bytecode in ./safe-v1.4.1 are copied unchanged from the build artifacts of
 * the npm package @safe-global/safe-contracts@1.4.1-2 (that package pins ethers v5 as a
 * peer dependency, so it is not installed here). On Sepolia the canonical Safe
 * deployments are used; locally a fresh singleton and factory are deployed.
 */
const SafeL2 = require("./safe-v1.4.1/SafeL2.json");
const SafeProxyFactory = require("./safe-v1.4.1/SafeProxyFactory.json");

// Canonical Safe v1.4.1 addresses (same on every supported chain, including Sepolia),
// from @safe-global/safe-deployments assets/v1.4.1.
const CANONICAL_V141 = {
  safeL2Singleton: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762",
  proxyFactory: "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67",
  fallbackHandler: "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99"
};

const ZERO = "0x0000000000000000000000000000000000000000";

const SAFE_TX_TYPES = {
  SafeTx: [
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "data", type: "bytes" },
    { name: "operation", type: "uint8" },
    { name: "safeTxGas", type: "uint256" },
    { name: "baseGas", type: "uint256" },
    { name: "gasPrice", type: "uint256" },
    { name: "gasToken", type: "address" },
    { name: "refundReceiver", type: "address" },
    { name: "nonce", type: "uint256" }
  ]
};

function safeAt(ethers, address, runner) {
  return new ethers.Contract(address, SafeL2.abi, runner);
}

/** Uses the canonical deployment when it exists on this chain, otherwise deploys one. */
async function getSafeInfrastructure(ethers, deployer) {
  const provider = deployer.provider;
  const code = await provider.getCode(CANONICAL_V141.proxyFactory);
  if (code !== "0x") {
    return {
      singleton: CANONICAL_V141.safeL2Singleton,
      factory: new ethers.Contract(CANONICAL_V141.proxyFactory, SafeProxyFactory.abi, deployer),
      fallbackHandler: CANONICAL_V141.fallbackHandler,
      canonical: true
    };
  }
  const singleton = await new ethers.ContractFactory(SafeL2.abi, SafeL2.bytecode, deployer).deploy();
  await singleton.waitForDeployment();
  const factory = await new ethers.ContractFactory(
    SafeProxyFactory.abi,
    SafeProxyFactory.bytecode,
    deployer
  ).deploy();
  await factory.waitForDeployment();
  return { singleton: await singleton.getAddress(), factory, fallbackHandler: ZERO, canonical: false };
}

/** Creates a Safe proxy with the given owners and threshold; returns the Safe contract. */
async function createSafe(ethers, deployer, { owners, threshold, saltNonce = Date.now() }) {
  const infra = await getSafeInfrastructure(ethers, deployer);
  const singletonIface = new ethers.Interface(SafeL2.abi);
  const initializer = singletonIface.encodeFunctionData("setup", [
    owners,
    threshold,
    ZERO,
    "0x",
    infra.fallbackHandler,
    ZERO,
    0,
    ZERO
  ]);
  const tx = await infra.factory.createProxyWithNonce(infra.singleton, initializer, saltNonce);
  const receipt = await tx.wait();
  const created = receipt.logs
    .map((log) => {
      try {
        return infra.factory.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find((parsed) => parsed && parsed.name === "ProxyCreation");
  if (!created) throw new Error("Safe creation: ProxyCreation event not found");
  return { safe: safeAt(ethers, created.args.proxy, deployer), receipt, canonical: infra.canonical };
}

/**
 * Has `signers` (owners) co-sign a Safe transaction with EIP-712 and submits it from
 * `executor`. Returns the transaction receipt. Reverts with GS013 if the inner call fails.
 */
async function execSafeTransaction(safe, { to, data, value = 0 }, signers, executor) {
  const safeAddress = await safe.getAddress();
  const { chainId } = await executor.provider.getNetwork();
  const nonce = await safe.nonce();
  const message = {
    to,
    value,
    data,
    operation: 0,
    safeTxGas: 0,
    baseGas: 0,
    gasPrice: 0,
    gasToken: ZERO,
    refundReceiver: ZERO,
    nonce
  };
  const domain = { chainId, verifyingContract: safeAddress };

  const sigs = [];
  for (const signer of signers) {
    const address = await signer.getAddress();
    const signature = await signer.signTypedData(domain, SAFE_TX_TYPES, message);
    sigs.push({ address: address.toLowerCase(), signature });
  }
  // Safe requires signatures ordered by owner address, ascending.
  sigs.sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1));
  const packed = "0x" + sigs.map((s) => s.signature.slice(2)).join("");

  const tx = await safe
    .connect(executor)
    .execTransaction(to, value, data, 0, 0, 0, 0, ZERO, ZERO, packed);
  return tx.wait();
}

module.exports = { CANONICAL_V141, createSafe, execSafeTransaction, safeAt, getSafeInfrastructure };
