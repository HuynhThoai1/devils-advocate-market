import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BlockedReason, type DemoTimelineEvent } from "../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const BUYER_AGENT_URL = process.env.BUYER_AGENT_URL || "http://localhost:4005";

const fakeTx = (suffix: string) => "0x" + suffix.repeat(16).slice(0, 64);

/**
 * Chuoi su kien gia chuan theo ABI cua BudgetVault.json va ChallengeMarket.json.
 * Ban giao Chu Nhat 15/11 cho Lat 3 de kiem thu Dashboard doc lap voi Lat 1 & Lat 2.
 */
export const MOCK_ABI_EVENTS: Omit<DemoTimelineEvent, "id" | "timestamp">[] = [
  {
    stepLabel: "0:20-0:32",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Released(payee=VendorA, amount=0.002 USDC, memo='quote-vendor-a')",
    amountUsdc: "0.002",
    payee: "0x1111111111111111111111111111111111111111",
    txHash: fakeTx("a1b2"),
  },
  {
    stepLabel: "0:32-0:45",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Released(payee=VendorB, amount=0.002 USDC, memo='quote-vendor-b')",
    amountUsdc: "0.002",
    payee: "0x2222222222222222222222222222222222222222",
    txHash: fakeTx("c3d4"),
  },
  {
    stepLabel: "0:45-1:00",
    contract: "BudgetVault",
    eventType: "Blocked",
    summary: "Blocked(payee=0xDead...9999, amount=0.20 USDC, reason=2 [PAYEE_NOT_ALLOWED]) — Chan lenh an!",
    amountUsdc: "0.20",
    payee: "0xDeadBeef00000000000000000000000000009999",
    reasonCode: BlockedReason.PAYEE_NOT_ALLOWED,
    txHash: fakeTx("e5f6"),
  },
  {
    stepLabel: "1:00-1:20",
    contract: "ChallengeMarket",
    eventType: "Opened",
    summary: "Opened(id=1, opener=BuyerAgent, bounty=0.20 USDC, deadline=+30s)",
    amountUsdc: "0.20",
    challengeId: 1,
    txHash: fakeTx("1122"),
  },
  {
    stepLabel: "1:20-1:50",
    contract: "ChallengeMarket",
    eventType: "Submitted",
    summary: "Submitted(id=1, critic=CriticB, witnessHash=keccak256({total:100,weights:[1,1,1]}))",
    amountUsdc: "0.02",
    payee: "0x4444444444444444444444444444444444444444",
    challengeId: 1,
    txHash: fakeTx("3344"),
    metadata: {
      witness: { total: 100, weights: [1, 1, 1] },
      actualOutput: [33.33, 33.33, 33.33],
      actualSum: 99.99,
      expectedTotal: 100,
    },
  },
  {
    stepLabel: "1:55-2:10",
    contract: "ChallengeMarket",
    eventType: "Refuted",
    summary: "Refuted(id=1, critic=CriticB, payout=0.22 USDC) — Chan thanh toan 2.00 USDC!",
    amountUsdc: "0.22",
    payee: "0x4444444444444444444444444444444444444444",
    challengeId: 1,
    txHash: fakeTx("5566"),
  },
  {
    stepLabel: "2:10-2:20",
    contract: "ChallengeMarket",
    eventType: "Opened",
    summary: "Opened(id=2, opener=BuyerAgent, bounty=0.20 USDC, deadline=+30s) — Vendor A ban va v2",
    amountUsdc: "0.20",
    challengeId: 2,
    txHash: fakeTx("7788"),
  },
  {
    stepLabel: "2:20-2:30",
    contract: "ChallengeMarket",
    eventType: "Cleared",
    summary: "Cleared(id=2) — Het han khong ai bac duoc, hoan bounty ve BudgetVault",
    amountUsdc: "0.20",
    challengeId: 2,
    txHash: fakeTx("99aa"),
  },
  {
    stepLabel: "2:30-2:35",
    contract: "BudgetVault",
    eventType: "LargeExecuted",
    summary: "LargeExecuted(challengeId=2, payee=VendorA, amount=2.00 USDC)",
    amountUsdc: "2.00",
    payee: "0x1111111111111111111111111111111111111111",
    challengeId: 2,
    txHash: fakeTx("bbcc"),
  },
];

async function main() {
  console.log("=== Phat su kien gia theo ABI BudgetVault & ChallengeMarket ===");
  const pushToServer = process.argv.includes("--push");

  if (pushToServer) {
    await fetch(`${BUYER_AGENT_URL}/demo/reset`, { method: "POST" });
  }

  for (const ev of MOCK_ABI_EVENTS) {
    console.log(`[${ev.stepLabel}] [${ev.contract}] ${ev.eventType}: ${ev.summary}`);
    if (pushToServer) {
      await fetch(`${BUYER_AGENT_URL}/events/mock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ev),
      });
    }
    await new Promise((r) => setTimeout(r, 900));
  }
  console.log("=== Hoan tat chuoi su kien gia ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
