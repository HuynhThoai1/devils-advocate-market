import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, JsonRpcProvider, Wallet, ZeroAddress } from "ethers";
import { paymentMiddleware } from "x402-express";
import type { CriticReviewRequest } from "../../../shared/types.js";
import { HttpError } from "../../verifier/src/http-error.js";
import { allowedHostsFrom } from "../../verifier/src/vendor.js";
import { loadMarketAbi, reviewChallenge, type ReviewDeps } from "./review.js";
import { getStrategy } from "./strategies.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const sharedDir = path.resolve(__dirname, "../../../shared");
const addresses = JSON.parse(fs.readFileSync(path.join(sharedDir, "addresses.json"), "utf8"));

// CRITIC_MODE chon danh tinh (A hoac B: khoa rieng, cong, ten). CRITIC_STRATEGY chon chien luoc
// (examples | fuzz); mac dinh A = examples, B = fuzz.
export const CRITIC_MODE = (process.env.CRITIC_MODE || "A").toUpperCase() === "B" ? "B" : "A";
const STRATEGY_NAME = process.env.CRITIC_STRATEGY || (CRITIC_MODE === "B" ? "fuzz" : "examples");
const SEED = Number(process.env.CRITIC_B_SEED || 42);
export const PORT =
  CRITIC_MODE === "B" ? Number(process.env.CRITIC_B_PORT || 4003) : Number(process.env.CRITIC_A_PORT || 4002);

const CRITIC_NAME = CRITIC_MODE === "B" ? "Critic B (Property Fuzzer)" : "Critic A (Basic Suite)";
const PRIVATE_KEY = CRITIC_MODE === "B" ? process.env.CRITIC_B_PRIVATE_KEY : process.env.CRITIC_A_PRIVATE_KEY;
const RPC_URL = process.env.RPC_URL || process.env.AVALANCHE_FUJI_RPC_URL || addresses.rpcUrl;
const MARKET_ADDRESS = process.env.CHALLENGE_MARKET_ADDRESS || addresses.contracts.challengeMarket;
const VERIFIER_URL = process.env.VERIFIER_URL || "http://localhost:4004";
const PLACEHOLDER_KEY = /^0x0{62}[0-9a-f]{2}$/i;

const strategy = getStrategy(STRATEGY_NAME, SEED);

// Co khoa that va dia chi ChallengeMarket thi chay day du tren chain; neu khong chi tim phan vi du (che do demo mock).
const hasKey = !!PRIVATE_KEY && !PLACEHOLDER_KEY.test(PRIVATE_KEY);
const hasMarket = !!MARKET_ADDRESS && MARKET_ADDRESS !== ZeroAddress;

// cacheTimeout: -1 tat cache 250ms cua ethers, neu khong hai giao dich lien tiep co the doc nonce cu.
const provider = new JsonRpcProvider(RPC_URL, undefined, { cacheTimeout: -1 });
const wallet = hasKey ? new Wallet(PRIVATE_KEY!, provider) : undefined;
const criticAddress =
  wallet?.address ??
  (CRITIC_MODE === "B"
    ? process.env.CRITIC_B_ADDRESS || addresses.actors.criticB
    : process.env.CRITIC_A_ADDRESS || addresses.actors.criticA);

let chainDeps: ReviewDeps["chain"];
async function getChain() {
  if (!wallet || !hasMarket) return undefined;
  if (!chainDeps) {
    const market = new Contract(MARKET_ADDRESS, loadMarketAbi(sharedDir), wallet);
    const usdcAddress: string = await market.usdc();
    const usdc = new Contract(
      usdcAddress,
      [
        "function approve(address spender, uint256 amount) returns (bool)",
        "function allowance(address owner, address spender) view returns (uint256)",
        "function balanceOf(address owner) view returns (uint256)",
      ],
      wallet
    );
    chainDeps = { market, usdc, address: wallet.address };
  }
  return chainDeps;
}

/** Cac lat khac import `app` nay de gan middleware. Khong tu listen o day (xem index.ts). */
export const app = express();
app.use(cors());
app.use(express.json());

// ---- Cho gan x402 (lat 1) -------------------------------------------------------------------
// Lat 1 gan phi 0.01 USDC cho POST /review o day, TRUOC khi khai bao route /review ben duoi.
if (process.env.X402_ENABLED === "true") {
  const facilitatorUrl = (process.env.FACILITATOR_URL ||
    "https://facilitator.payai.network") as `${string}://${string}`;
  app.use(
    paymentMiddleware(
      criticAddress as `0x${string}`,
      {
        "POST /review": {
          price: "$0.01",
          network: "avalanche-fuji",
          config: {
            description: "Critic /review inspection fee (x402 on Avalanche Fuji)",
          },
        },
      },
      { url: facilitatorUrl }
    )
  );
}
// ---------------------------------------------------------------------------------------------

app.get("/health", (_req, res) => {
  res.json({
    service: CRITIC_NAME,
    mode: CRITIC_MODE,
    strategy: strategy.name,
    status: "ok",
    criticAddress,
    onChain: hasKey && hasMarket,
    port: PORT,
  });
});

app.post("/review", async (req, res) => {
  try {
    const result = await reviewChallenge(req.body as CriticReviewRequest, {
      name: CRITIC_NAME,
      address: criticAddress,
      strategy,
      chain: await getChain(),
      verifierUrl: VERIFIER_URL,
      allowedHosts: allowedHostsFrom(process.env.VENDOR_URL),
    });
    res.json(result);
  } catch (err) {
    if (err instanceof HttpError) res.status(err.status).json({ error: err.message });
    else res.status(500).json({ error: (err as Error).message });
  }
});
