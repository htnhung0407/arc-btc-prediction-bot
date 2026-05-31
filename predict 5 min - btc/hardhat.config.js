require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const PRIVATE_KEY = process.env.PRIVATE_KEY || "";

function getAccounts() {
  if (!PRIVATE_KEY || PRIVATE_KEY === "0xYOUR_TESTNET_PRIVATE_KEY") {
    return [];
  }

  if (!/^0x[0-9a-fA-F]{64}$/.test(PRIVATE_KEY)) {
    throw new Error("PRIVATE_KEY must be a 32-byte hex string starting with 0x.");
  }

  return [PRIVATE_KEY];
}

module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200
      }
    }
  },
  networks: {
    arcTestnet: {
      url: process.env.ARC_TESTNET_RPC || "https://rpc.testnet.arc.network",
      chainId: 5042002,
      accounts: getAccounts(),
      timeout: 60_000
    }
  }
};
