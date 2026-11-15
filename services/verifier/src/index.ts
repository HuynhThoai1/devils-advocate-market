import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { AbiCoder, Wallet, getBytes, keccak256, toUtf8Bytes } from "ethers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const PORT = Number(process.env.VERIFIER_PORT || 4004);
const addressesPath = path.resolve(__dirname, "../../../shared/addresses.json");
const addresses = JSON.parse(fs.readFileSync(addressesPath, "utf8"));

const VERIFIER_PK =
  process.env.VERIFIER_PRIVATE_KEY ||
  "0x0000000000000000000000000000000000000000000000000000000000000005";
const verifierWallet = new Wallet(VERIFIER_PK);

const app = express();
app.use(cors());
app.use(express.json());

function runInSandbox(artifactCode: string, harnessCode: string, witness: { total: number; weights: number[] }) {
  const cleanArtifact = artifactCode.replace(/export\s+function\s+split/, "function split");
  const cleanHarness = harnessCode.replace(/export\s+function\s+check/, "function check");

  const context: Record<string, unknown> = { witnessInput: witness };
  vm.createContext(context);
  vm.runInContext(
    `
      ${cleanArtifact}
      ${cleanHarness}
      this.verificationResult = check(witnessInput, split);
    `,
    context,
    { timeout: 500 }
  );

  return context.verificationResult as {
    ok: boolean;
    output: number[];
    actualSum: number;
    expectedTotal: number;
    reason?: string;
  };
}

app.get("/health", (_req, res) => {
  res.json({
    service: "verifier",
    status: "ok",
    signerAddress: verifierWallet.address,
    port: PORT,
  });
});

app.post("/verify", async (req, res) => {
  try {
    const { challengeId, critic, witness, artifactUrl, harnessUrl } = req.body as {
      challengeId: number;
      critic: string;
      witness: { total: number; weights: number[] };
      artifactUrl?: string;
      harnessUrl?: string;
    };

    const artifactsDir = path.resolve(__dirname, "../../../shared/artifacts-sample");
    const artifactCode = artifactUrl
      ? await (await fetch(artifactUrl)).text()
      : fs.readFileSync(path.join(artifactsDir, "artifact-buggy.js"), "utf8");
    const harnessCode = harnessUrl
      ? await (await fetch(harnessUrl)).text()
      : fs.readFileSync(path.join(artifactsDir, "harness.js"), "utf8");

    const checkResult = runInSandbox(artifactCode, harnessCode, witness);
    // Phien phan bien hop le (valid = true) khi harness phat hien artifact SAI (!checkResult.ok)
    const valid = !checkResult.ok;
    const witnessHash = keccak256(toUtf8Bytes(JSON.stringify(witness)));

    const chainId = BigInt(addresses.chainId || 43113);
    const marketAddress =
      process.env.CHALLENGE_MARKET_ADDRESS ||
      addresses.contracts.challengeMarket ||
      "0x0000000000000000000000000000000000000001";

    const encoded = AbiCoder.defaultAbiCoder().encode(
      ["uint256", "address", "uint256", "address", "bytes32", "bool"],
      [chainId, marketAddress, BigInt(challengeId), critic, witnessHash, valid]
    );
    const signature = await verifierWallet.signMessage(getBytes(keccak256(encoded)));

    res.json({
      valid,
      witnessHash,
      signature,
      actualOutput: checkResult.output,
      actualSum: checkResult.actualSum,
      expectedTotal: checkResult.expectedTotal,
      reason: checkResult.reason,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

app.listen(PORT, () => {
  console.log(`[Verifier] Running at http://localhost:${PORT} (signer=${verifierWallet.address})`);
});
