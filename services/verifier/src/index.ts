import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, JsonRpcProvider, Wallet, ZeroAddress } from "ethers";
import type { VerifyRequest } from "../../../shared/types.js";
import { HttpError, verifyAndResolve } from "./verify.js";
import { allowedHostsFrom } from "./vendor.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const PORT = Number(process.env.VERIFIER_PORT || 4004);
const sharedDir = path.resolve(__dirname, "../../../shared");
const addresses = JSON.parse(fs.readFileSync(path.join(sharedDir, "addresses.json"), "utf8"));
const marketAbi = JSON.parse(fs.readFileSync(path.join(sharedDir, "abi/ChallengeMarket.json"), "utf8"));

// RPC_URL ghi de khi chay hardhat node (vd http://127.0.0.1:8545); mac dinh la Fuji.
const RPC_URL = process.env.RPC_URL || process.env.AVALANCHE_FUJI_RPC_URL || addresses.rpcUrl;
const MARKET_ADDRESS = process.env.CHALLENGE_MARKET_ADDRESS || addresses.contracts.challengeMarket;

const ALLOWED_HOSTS = allowedHostsFrom(process.env.VENDOR_URL);

const VERIFIER_PK =
  process.env.VERIFIER_PRIVATE_KEY ||
  "0x0000000000000000000000000000000000000000000000000000000000000005";

// cacheTimeout: -1 tat cache 250ms cua ethers, neu khong hai lan resolve lien tiep co the doc nonce cu.
const provider = new JsonRpcProvider(RPC_URL, undefined, { cacheTimeout: -1 });
const verifierWallet = new Wallet(VERIFIER_PK, provider);

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({
    service: "verifier",
    status: "ok",
    signerAddress: verifierWallet.address,
    marketAddress: MARKET_ADDRESS,
    allowedHosts: ALLOWED_HOSTS,
    port: PORT,
  });
});

app.post("/verify", async (req, res) => {
  try {
    if (!MARKET_ADDRESS || MARKET_ADDRESS === ZeroAddress) {
      throw new HttpError(503, "chua cau hinh CHALLENGE_MARKET_ADDRESS (.env hoac shared/addresses.json)");
    }
    const chainId = (await provider.getNetwork()).chainId;
    const market = new Contract(MARKET_ADDRESS, marketAbi, verifierWallet);

    const result = await verifyAndResolve(req.body as VerifyRequest, {
      market,
      wallet: verifierWallet,
      chainId,
      marketAddress: MARKET_ADDRESS,
      localDir: path.join(sharedDir, "artifacts-sample"),
      allowedHosts: ALLOWED_HOSTS,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
    } else {
      res.status(500).json({ error: (err as Error).message });
    }
  }
});

app.listen(PORT, () => {
  console.log(`[Verifier] Running at http://localhost:${PORT} (signer=${verifierWallet.address}, market=${MARKET_ADDRESS})`);
});
