import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const BUYER_AGENT_URL = process.env.BUYER_AGENT_URL || "http://localhost:4005";

/**
 * Single-command orchestrator script for Demo Day (no terminal typing in front of judges).
 * Flags:
 *   --tier1       Run Tier 1 only (x402 quotes + BudgetVault prompt-injection block)
 *   --mode=live   Use live Avalanche Fuji mode (defaults to mock or DEMO_MODE in .env)
 *   --fast        Accelerated pacing for quick integration tests
 *   --export-md   Export recorded transaction table to docs/latest-demo-run.md
 */
async function main() {
  const tier = process.argv.includes("--tier1") ? 1 : 2;
  const fast = process.argv.includes("--fast");
  const exportMd = process.argv.includes("--export-md");
  const modeArg = process.argv.find((a) => a.startsWith("--mode="));
  const mode = modeArg ? modeArg.split("=")[1] : process.env.DEMO_MODE || "mock";

  console.log(
    `Triggering Devil's Advocate Market demo at ${BUYER_AGENT_URL}/demo/start (mode=${mode}, tier=${tier}, fast=${fast})...`
  );

  const res = await fetch(`${BUYER_AGENT_URL}/demo/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, tier, fast }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Unable to start demo (${res.status}): ${text}`);
  }

  const data = await res.json();
  console.log("Demo started:", data);
  console.log("Open Dashboard at http://localhost:5173 to present the live execution.");

  if (exportMd) {
    // Wait until demo finishes before exporting Markdown tx table
    while (true) {
      await new Promise((r) => setTimeout(r, 1500));
      const healthRes = await fetch(`${BUYER_AGENT_URL}/health`);
      const health = (await healthRes.json()) as { isRunningDemo: boolean };
      if (!health.isRunningDemo) break;
    }

    const mdRes = await fetch(`${BUYER_AGENT_URL}/demo/export-markdown`);
    const mdText = await mdRes.text();
    const outPath = path.resolve(__dirname, "../docs/latest-demo-run.md");
    fs.writeFileSync(outPath, mdText, "utf8");
    console.log(`Exported transaction table to ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
