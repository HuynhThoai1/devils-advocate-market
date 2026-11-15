import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { keccak256, toUtf8Bytes } from "ethers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const CRITIC_MODE = (process.env.CRITIC_MODE || "A").toUpperCase();
const PORT =
  CRITIC_MODE === "B"
    ? Number(process.env.CRITIC_B_PORT || 4003)
    : Number(process.env.CRITIC_A_PORT || 4002);

const addressesPath = path.resolve(__dirname, "../../../shared/addresses.json");
const addresses = JSON.parse(fs.readFileSync(addressesPath, "utf8"));

const CRITIC_NAME = CRITIC_MODE === "B" ? "Critic B (Property Fuzzer)" : "Critic A (Basic Suite)";
const CRITIC_ADDRESS =
  CRITIC_MODE === "B"
    ? process.env.CRITIC_B_ADDRESS || addresses.actors.criticB
    : process.env.CRITIC_A_ADDRESS || addresses.actors.criticA;

const app = express();
app.use(cors());
app.use(express.json());

// Lat 1 & 2 TODO (Ngay T4 18/11): Gan x402-express paymentMiddleware cho POST /review (0.01 USDC)

function loadExportedFn(code: string, exportName: string) {
  const transformed = code.replace(new RegExp(`export\\s+function\\s+${exportName}`), `function ${exportName}`);
  const context: Record<string, unknown> = {};
  vm.createContext(context);
  vm.runInContext(`${transformed}\nthis.${exportName} = ${exportName};`, context, { timeout: 300 });
  return context[exportName] as (...args: unknown[]) => unknown;
}

function getCandidateInputs(mode: string) {
  if (mode === "A") {
    // Critic A chi chay bo test don gian voi so chan
    return [
      { total: 100, weights: [1, 1] },
      { total: 50, weights: [2, 3] },
      { total: 1000, weights: [5, 5] },
    ];
  }
  // Critic B su dung seed co dinh de luon tim ra cung mot phan vi du cho demo on dinh
  return [
    { total: 100, weights: [1, 1] },
    { total: 100, weights: [1, 1, 1] },
    { total: 10, weights: [1, 2, 4] },
  ];
}

app.get("/health", (_req, res) => {
  res.json({ service: CRITIC_NAME, mode: CRITIC_MODE, status: "ok", port: PORT });
});

app.post("/review", async (req, res) => {
  try {
    const { challengeId, artifactUrl, harnessUrl } = req.body as {
      challengeId: number;
      artifactUrl: string;
      harnessUrl: string;
    };

    const [artifactRes, harnessRes] = await Promise.all([fetch(artifactUrl), fetch(harnessUrl)]);
    const artifactCode = await artifactRes.text();
    const harnessCode = await harnessRes.text();

    const splitFn = loadExportedFn(artifactCode, "split");
    const checkFn = loadExportedFn(harnessCode, "check") as (
      input: { total: number; weights: number[] },
      fn: (...args: unknown[]) => unknown
    ) => { ok: boolean; reason?: string };

    const inputs = getCandidateInputs(CRITIC_MODE);
    for (const witness of inputs) {
      const result = checkFn(witness, splitFn);
      if (!result.ok) {
        const witnessHash = keccak256(toUtf8Bytes(JSON.stringify(witness)));
        // Lat 2 TODO: Khi DEMO_MODE=live, goi ChallengeMarket.submit(challengeId, witnessHash)
        // roi gui witness sang Verifier /verify va goi ChallengeMarket.resolve(...)
        res.json({
          criticName: CRITIC_NAME,
          criticAddress: CRITIC_ADDRESS,
          found: true,
          witnessHash,
          witness,
          challengeId,
          notes: result.reason,
        });
        return;
      }
    }

    res.json({
      criticName: CRITIC_NAME,
      criticAddress: CRITIC_ADDRESS,
      found: false,
      challengeId,
      notes: "Khong tim thay loi trong tap kiem thu.",
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.listen(PORT, () => {
  console.log(`[${CRITIC_NAME}] Running at http://localhost:${PORT}`);
});
