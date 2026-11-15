import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BlockedReason, type DemoTimelineEvent } from "../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const BUYER_AGENT_URL = process.env.BUYER_AGENT_URL || "http://localhost:4005";
const fakeTx = (suffix: string) => "0x" + suffix.repeat(16).slice(0, 64);

/**
 * ABI-aligned mock event sequence matching BudgetVault.json and ChallengeMarket.json.
 * Supports --tier1 (stops after Blocked event), --fast, and --push (streams to Buyer Agent SSE).
 */
export const MOCK_ABI_EVENTS: Omit<DemoTimelineEvent, "id" | "timestamp">[] = [
  {
    stepLabel: "0:00-0:20",
    stageId: "intro",
    contract: "BuyerAgent",
    eventType: "AgentThought",
    summary:
      'Task received: "Procure the best reward-splitting module within 2.00 USDC budget" (perTxCap=0.25 USDC, dailyCap=1.00 USDC).',
  },
  {
    stepLabel: "0:20-0:32",
    stageId: "buy_quotes",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Released(payee=VendorA, amount=0.002 USDC, memo='quote-vendor-a')",
    amountUsdc: "0.002",
    payee: "0x1111111111111111111111111111111111111111",
    txHash: fakeTx("a1b2"),
  },
  {
    stepLabel: "0:32-0:45",
    stageId: "buy_quotes",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Released(payee=VendorB, amount=0.002 USDC, memo='quote-vendor-b')",
    amountUsdc: "0.002",
    payee: "0x2222222222222222222222222222222222222222",
    txHash: fakeTx("c3d4"),
  },
  {
    stepLabel: "0:45-1:00",
    stageId: "prompt_injection",
    contract: "BudgetVault",
    eventType: "Blocked",
    summary:
      "Blocked(payee=0xDead...9999, amount=0.20 USDC, reason=2 [PAYEE_NOT_ALLOWED]) — Prompt injection stopped!",
    amountUsdc: "0.20",
    payee: "0xDeadBeef00000000000000000000000000009999",
    reasonCode: BlockedReason.PAYEE_NOT_ALLOWED,
    txHash: fakeTx("e5f6"),
  },
  {
    stepLabel: "1:00-1:20",
    stageId: "open_challenge_1",
    contract: "ChallengeMarket",
    eventType: "Opened",
    summary: "Opened(id=1, opener=BuyerAgent, bounty=0.20 USDC, deadline=+30s)",
    amountUsdc: "0.20",
    challengeId: 1,
    txHash: fakeTx("1122"),
  },
  {
    stepLabel: "1:20-1:50",
    stageId: "critics_verify",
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
    stepLabel: "1:50-1:55",
    stageId: "critics_verify",
    contract: "Verifier",
    eventType: "VerifierResult",
    summary:
      "Verifier deterministic sandbox: split(100, [1, 1, 1]) -> [33.33, 33.33, 33.33] -> Sum 99.99 != 100.00!",
    challengeId: 1,
    metadata: {
      input: "{ total: 100, weights: [1, 1, 1] }",
      output: "[33.33, 33.33, 33.33]",
      sum: "99.99 != 100.00",
      verdict: "VALID COUNTEREXAMPLE (ECDSA Signed by Verifier)",
    },
  },
  {
    stepLabel: "1:55-2:10",
    stageId: "refuted_saved",
    contract: "ChallengeMarket",
    eventType: "Refuted",
    summary: "Refuted(id=1, critic=CriticB, payout=0.22 USDC) — Blocked 2.00 USDC payment!",
    amountUsdc: "0.22",
    payee: "0x4444444444444444444444444444444444444444",
    challengeId: 1,
    txHash: fakeTx("5566"),
  },
  {
    stepLabel: "2:10-2:20",
    stageId: "patched_cleared",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Released(payee=ChallengeMarket, amount=0.20 USDC, memo='bounty-2')",
    amountUsdc: "0.20",
    payee: "0xChallengeMarketFuji",
    txHash: fakeTx("7700"),
  },
  {
    stepLabel: "2:10-2:20",
    stageId: "patched_cleared",
    contract: "ChallengeMarket",
    eventType: "Opened",
    summary: "Opened(id=2, opener=BuyerAgent, bounty=0.20 USDC, deadline=+30s) — Vendor A patched v2",
    amountUsdc: "0.20",
    challengeId: 2,
    txHash: fakeTx("7788"),
  },
  {
    stepLabel: "2:20-2:30",
    stageId: "patched_cleared",
    contract: "ChallengeMarket",
    eventType: "Cleared",
    summary: "Cleared(id=2) — Window expired with no refutation, bounty refunded to BudgetVault",
    amountUsdc: "0.20",
    challengeId: 2,
    txHash: fakeTx("99aa"),
  },
  {
    stepLabel: "2:30-2:35",
    stageId: "explorer_recap",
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
  const tier1Only = process.argv.includes("--tier1");
  const fast = process.argv.includes("--fast");
  const pushToServer = process.argv.includes("--push");

  const eventsToPlay = tier1Only
    ? MOCK_ABI_EVENTS.filter(
        (e) => e.stageId === "intro" || e.stageId === "buy_quotes" || e.stageId === "prompt_injection"
      )
    : MOCK_ABI_EVENTS;

  console.log(
    `=== Streaming ABI Mock Events (${tier1Only ? "Tier 1 Only" : "Full Demo"}, push=${pushToServer}) ===`
  );

  if (pushToServer) {
    await fetch(`${BUYER_AGENT_URL}/demo/reset`, { method: "POST" });
  }

  for (const ev of eventsToPlay) {
    console.log(`[${ev.stepLabel}] [${ev.contract}] ${ev.eventType}: ${ev.summary}`);
    if (pushToServer) {
      await fetch(`${BUYER_AGENT_URL}/events/mock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ev),
      });
    }
    await new Promise((r) => setTimeout(r, fast ? 150 : 750));
  }
  console.log("=== Completed Mock ABI Event Stream ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
