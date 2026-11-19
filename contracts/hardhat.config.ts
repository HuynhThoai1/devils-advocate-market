import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const DEPLOYER_KEY = process.env.DEPLOYER_PRIVATE_KEY;
const accounts =
  DEPLOYER_KEY && DEPLOYER_KEY !== "0x0000000000000000000000000000000000000000000000000000000000000001"
    ? [DEPLOYER_KEY]
    : [];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      // OpenZeppelin 5.6 dung MCOPY (Cancun). Fuji ho tro opcode nay (da kiem tra bang eth_call).
      evmVersion: "cancun",
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  paths: {
    sources: "./src",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
  networks: {
    hardhat: {},
    avalancheFuji: {
      url: process.env.AVALANCHE_FUJI_RPC_URL || "https://api.avax-test.network/ext/bc/C/rpc",
      chainId: 43113,
      accounts,
    },
  },
  // Verify ma nguon tren Routescan (explorer cua Fuji, snowtrace.io). apiKey la gia tri tuy y.
  etherscan: {
    apiKey: { avalancheFuji: "verifyContract" },
    customChains: [
      {
        network: "avalancheFuji",
        chainId: 43113,
        urls: {
          apiURL: "https://api.routescan.io/v2/network/testnet/evm/43113/etherscan",
          browserURL: "https://testnet.snowtrace.io",
        },
      },
    ],
  },
};

export default config;
