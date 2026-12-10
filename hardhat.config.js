require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ path: ".env", quiet: true });

function sepoliaAccounts() {
  const keys = [process.env.PRIVATE_KEY, ...(process.env.DEMO_PRIVATE_KEYS || "").split(",")]
    .map((k) => (k || "").trim())
    .filter((k) => k && !k.startsWith("your_"));
  return keys;
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
      viaIR: true
    }
  },
  networks: {
    localhost: {
      url: "http://127.0.0.1:8545"
    },
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL || "",
      // PRIVATE_KEY deploys and is the first admin. DEMO_PRIVATE_KEYS (comma-separated)
      // are extra funded accounts for the Safe and guardian-recovery demo scripts.
      accounts: sepoliaAccounts()
    }
  },
  // A single API key string uses Etherscan's V2 API, which covers Sepolia.
  etherscan: {
    apiKey: process.env.ETHERSCAN_API_KEY || ""
  },
  sourcify: {
    enabled: false
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts"
  }
};
