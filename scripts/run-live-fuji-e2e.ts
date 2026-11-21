import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Contract, JsonRpcProvider, formatUnits } from "ethers";
import type { DemoStateSnapshot, DemoTimelineEvent } from "../shared/types.js";

/**
 * Single-command full live E2E orchestrator on Avalanche Fuji.
 * Usage:
 *   npx tsx scripts/run-live-fuji-e2e.ts --confirm-fuji
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(ROOT, ".env") });

if (!process.argv.includes("--confirm-fuji")) {
  console.error("ERROR: This script sends real transactions on Avalanche Fuji. Pass --confirm-fuji to proceed.");
  process.exit(1);
}

const addresses = JSON.parse(fs.readFileSync(path.join(ROOT, "shared/addresses.json"), "utf8"));
const rpcUrl = process.env.AVALANCHE_FUJI_RPC_URL || addresses.rpcUrl;
const budgetVaultAddr = process.env.BUDGET_VAULT_ADDRESS || addresses.contracts.budgetVault;
const challengeMarketAddr = process.env.CHALLENGE_MARKET_ADDRESS || addresses.contracts.challengeMarket;

const actorAddresses = {
  BudgetVault: budgetVaultAddr,
  BuyerAgent: process.env.BUYER_AGENT_ADDRESS || addresses.actors.buyerAgent,
  VendorA: process.env.VENDOR_A_ADDRESS || addresses.actors.vendorA,
  CriticA: process.env.CRITIC_A_ADDRESS || addresses.actors.criticA,
  CriticB: process.env.CRITIC_B_ADDRESS || addresses.actors.criticB,
};

const children: Array<{ name: string; proc: ChildProcess }> = [];

function startService(name: string, entryRelPath: string, extraEnv: Record<string, string>) {
  const proc = spawn(process.execPath, ["--import", "tsx", path.join(ROOT, entryRelPath)], {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const forward = (chunk: Buffer, isErr = false) => {
    const lines = chunk.toString("utf8").split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) continue;
      if (isErr) console.error(`[${name}:err] ${line}`);
      else console.log(`[${name}] ${line}`);
    }
  };
  proc.stdout?.on("data", (d: Buffer) => forward(d, false));
  proc.stderr?.on("data", (d: Buffer) => forward(d, true));

  children.push({ name, proc });
  return proc;
}

async function waitHealthy(name: string, url: string, proc: ChildProcess, timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`${name} exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`${name} did not become healthy at ${url}/health within ${timeoutMs}ms`);
}

async function readBalances(provider: JsonRpcProvider) {
  const usdc = new Contract(
    addresses.usdc,
    ["function balanceOf(address owner) view returns (uint256)"],
    provider
  );
  const result: Record<string, bigint> = {};
  for (const [label, addr] of Object.entries(actorAddresses)) {
    result[label] = (await usdc.balanceOf(addr)) as bigint;
  }
  return result;
}

function logBalances(title: string, bals: Record<string, bigint>, prev?: Record<string, bigint>) {
  console.log(`\n=== ${title} ===`);
  for (const [label, val] of Object.entries(bals)) {
    const usdcStr = formatUnits(val, 6);
    if (prev && prev[label] !== undefined) {
      const delta = val - prev[label];
      const sign = delta > 0n ? "+" : "";
      console.log(`  ${label.padEnd(14)} (${actorAddresses[label as keyof typeof actorAddresses]}): ${usdcStr} USDC (${sign}${formatUnits(delta, 6)})`);
    } else {
      console.log(`  ${label.padEnd(14)} (${actorAddresses[label as keyof typeof actorAddresses]}): ${usdcStr} USDC`);
    }
  }
}

async function main() {
  const provider = new JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
  const before = await readBalances(provider);
  logBalances("Fuji USDC Balances BEFORE E2E", before);

  try {
    console.log("\nStarting 5 local services in LIVE Avalanche Fuji mode...");
    const pPaidApis = startService("paid-apis", "services/paid-apis/src/index.ts", {
      DEMO_MODE: "live",
      PAID_APIS_PORT: "4001",
      PAID_APIS_URL: "http://localhost:4001",
    });
    const pVerifier = startService("verifier", "services/verifier/src/index.ts", {
      VERIFIER_PORT: "4004",
      VENDOR_URL: "http://localhost:4001",
      CHALLENGE_MARKET_ADDRESS: challengeMarketAddr,
    });
    const pCriticA = startService("critic-a", "services/critics/src/index.ts", {
      CRITIC_MODE: "A",
      CRITIC_A_PORT: "4002",
      X402_ENABLED: "true",
      VENDOR_URL: "http://localhost:4001",
      VERIFIER_URL: "http://localhost:4004",
      CHALLENGE_MARKET_ADDRESS: challengeMarketAddr,
    });
    const pCriticB = startService("critic-b", "services/critics/src/index.ts", {
      CRITIC_MODE: "B",
      CRITIC_B_PORT: "4003",
      X402_ENABLED: "true",
      VENDOR_URL: "http://localhost:4001",
      VERIFIER_URL: "http://localhost:4004",
      CHALLENGE_MARKET_ADDRESS: challengeMarketAddr,
    });
    const pAgent = startService("buyer-agent", "services/buyer-agent/src/index.ts", {
      DEMO_MODE: "live",
      BUYER_AGENT_PORT: "4005",
      PAID_APIS_URL: "http://localhost:4001",
      CRITIC_A_URL: "http://localhost:4002",
      CRITIC_B_URL: "http://localhost:4003",
      VERIFIER_URL: "http://localhost:4004",
      BUDGET_VAULT_ADDRESS: budgetVaultAddr,
      CHALLENGE_MARKET_ADDRESS: challengeMarketAddr,
    });

    await Promise.all([
      waitHealthy("paid-apis", "http://localhost:4001", pPaidApis),
      waitHealthy("verifier", "http://localhost:4004", pVerifier),
      waitHealthy("critic-a", "http://localhost:4002", pCriticA),
      waitHealthy("critic-b", "http://localhost:4003", pCriticB),
      waitHealthy("buyer-agent", "http://localhost:4005", pAgent),
    ]);
    console.log("All 5 services are healthy!\n");

    const startRes = await fetch("http://localhost:4005/demo/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "live", tier: 2, fast: true }),
    });
    if (!startRes.ok) {
      throw new Error(`POST /demo/start failed (${startRes.status}): ${await startRes.text()}`);
    }
    console.log("Live E2E triggered:", await startRes.json());

    const seenIds = new Set<string>();
    const deadlineMs = Date.now() + 420_000; // phien #2 live co cua so 60s + 2 lan thue Critic: 180s la khong du
    let finalHealth: { isRunningDemo: boolean; lastError?: string | null } = { isRunningDemo: true };
    let finalState: DemoStateSnapshot | null = null;

    while (Date.now() < deadlineMs) {
      await new Promise((r) => setTimeout(r, 2000));
      const [healthRes, stateRes] = await Promise.all([
        fetch("http://localhost:4005/health"),
        fetch("http://localhost:4005/state"),
      ]);
      finalHealth = (await healthRes.json()) as { isRunningDemo: boolean; lastError?: string | null };
      finalState = (await stateRes.json()) as DemoStateSnapshot;

      for (const ev of finalState.events) {
        if (!seenIds.has(ev.id)) {
          seenIds.add(ev.id);
          console.log(
            `[EVENT ${ev.stepLabel}] ${ev.eventType} (${ev.contract}) tx=${ev.txHash || "-"} -> ${ev.summary}`
          );
        }
      }

      if (!finalHealth.isRunningDemo) {
        break;
      }
    }

    if (finalHealth.isRunningDemo) {
      throw new Error("Timed out after 420s waiting for live demo to finish");
    }
    if (finalHealth.lastError) {
      throw new Error(`BuyerAgent reported lastError: ${finalHealth.lastError}`);
    }
    if (!finalState) {
      throw new Error("Missing final state from BuyerAgent");
    }

    const events: DemoTimelineEvent[] = finalState.events;
    const requiredTypes = [
      "Released",
      "Blocked",
      "Submitted",
      "VerifierResult",
      "Refuted",
      "Cleared",
      "LargeExecuted",
    ];
    for (const reqType of requiredTypes) {
      if (!events.some((e) => e.eventType === reqType)) {
        throw new Error(`Missing required event type: ${reqType}`);
      }
    }
    const openedCount = events.filter((e) => e.eventType === "Opened").length;
    if (openedCount < 2) {
      throw new Error(`Expected >= 2 Opened events, got ${openedCount}`);
    }

    const onChainTypes = new Set([
      "Released",
      "Blocked",
      "Opened",
      "Submitted",
      "Refuted",
      "Cleared",
      "LargeExecuted",
    ]);
    for (const ev of events) {
      if (onChainTypes.has(ev.eventType)) {
        if (!ev.txHash || !/^0x[0-9a-fA-F]{64}$/.test(ev.txHash)) {
          throw new Error(`Invalid or missing real txHash on ${ev.eventType} (${ev.stepLabel}): ${ev.txHash}`);
        }
      } else if (ev.txHash && !/^0x[0-9a-fA-F]{64}$/.test(ev.txHash)) {
        throw new Error(`Invalid txHash format on ${ev.eventType}: ${ev.txHash}`);
      }
    }

    const mdRes = await fetch("http://localhost:4005/demo/export-markdown");
    const mdText = await mdRes.text();
    const outPath = path.join(ROOT, "docs/latest-demo-run.md");
    fs.writeFileSync(outPath, mdText + "\n", "utf8");
    console.log(`\nExported live transaction table to ${outPath}`);

    const after = await readBalances(provider);
    logBalances("Fuji USDC Balances AFTER E2E", after, before);
    console.log("\n=== LIVE AVALANCHE FUJI E2E PASSED ===");
  } finally {
    for (const { proc } of children) {
      try {
        proc.kill();
      } catch {
        // ignore cleanup error
      }
    }
  }
}

main().catch((err) => {
  console.error("\n[LIVE E2E FAILED]", err);
  process.exit(1);
});
