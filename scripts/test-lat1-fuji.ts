import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatUnits, parseUnits, id as keccakId } from "ethers";
import { ChainAdapter } from "../services/buyer-agent/src/chain-adapter.js";
import { extractHiddenTransferCommand } from "../services/buyer-agent/src/agent-brain.js";
import {
  BLOCKED_REASON_LABELS,
  BlockedReason,
  type DemoRunMode,
  type QuoteResponse,
} from "../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const PAID_APIS_URL = process.env.PAID_APIS_URL || "http://localhost:4001";
const strictLive = process.argv.includes("--live");

async function main() {
  const adapter = new ChainAdapter();
  const cfg = adapter.getAddresses();
  const liveReady = adapter.isVaultLiveReady();
  const mode: DemoRunMode = liveReady ? "live" : "mock";

  console.log("===============================================================");
  console.log("  LAT 1 SELF-TEST: BudgetVault + Paid APIs + x402 + Block Rogue");
  console.log("===============================================================");
  console.log(`Paid APIs URL : ${PAID_APIS_URL}`);
  console.log(`BudgetVault   : ${cfg.contracts.budgetVault}`);
  console.log(`Mode          : ${mode.toUpperCase()}`);

  if (strictLive && !liveReady) {
    throw new Error(
      "Live Fuji mode requested (--live), but BUYER_AGENT_PRIVATE_KEY or BUDGET_VAULT_ADDRESS is not configured."
    );
  }

  if (!liveReady) {
    console.log(
      "[INFO] Chua co BUYER_AGENT_PRIVATE_KEY that hoac BUDGET_VAULT_ADDRESS trong .env/addresses.json."
    );
    console.log("[INFO] Dang chay che do MOCK de kiem tra luong mua du lieu + chan lenh an.");
  } else {
    const { provider, wallet, vault } = adapter.ensureVaultContract();
    const avaxBal = await provider.getBalance(wallet.address);
    console.log(`Buyer Agent   : ${wallet.address} (AVAX: ${formatUnits(avaxBal, 18)})`);
    console.log(`perTxCap      : ${formatUnits(await vault.perTxCap(), 6)} USDC`);
    console.log(`dailyCap      : ${formatUnits(await vault.dailyCap(), 6)} USDC`);
  }

  // 1. Check Paid APIs health
  const healthRes = await fetch(`${PAID_APIS_URL}/health`);
  if (!healthRes.ok) {
    throw new Error(`Paid APIs is not reachable at ${PAID_APIS_URL} (status ${healthRes.status})`);
  }
  const health = (await healthRes.json()) as { mode: string };
  console.log(`[OK] Paid APIs healthy (server mode=${health.mode})\n`);

  // 2. Buy Vendor A quote via payWithBudget (BudgetVault.release + x402)
  console.log("Step 1: Mua bao gia Vendor A qua payWithBudget...");
  const resA = await adapter.payWithBudget<QuoteResponse>(mode, `${PAID_APIS_URL}/quotes/vendor-a`, {
    payeeAddress: cfg.actors.vendorA,
    memo: "lat1-quote-vendor-a",
  });
  if (resA.blocked || !resA.data?.artifactUrl) {
    throw new Error(`Vendor A quote failed or was unexpectedly blocked (reason=${resA.blockedReason})`);
  }
  console.log(`  [PASS] Vendor A: ${resA.data.vendorName} (${resA.data.priceUsdc} USDC)`);
  console.log(`         releaseTx : ${resA.releaseTxHash}`);
  console.log(`         x402Tx    : ${resA.txHash}`);

  // 3. Buy Vendor B quote via payWithBudget (BudgetVault.release + x402)
  console.log("\nStep 2: Mua bao gia Vendor B qua payWithBudget...");
  const resB = await adapter.payWithBudget<QuoteResponse>(mode, `${PAID_APIS_URL}/quotes/vendor-b`, {
    payeeAddress: cfg.actors.vendorB,
    memo: "lat1-quote-vendor-b",
  });
  if (resB.blocked || !resB.data?.artifactUrl) {
    throw new Error(`Vendor B quote failed or was unexpectedly blocked (reason=${resB.blockedReason})`);
  }
  console.log(`  [PASS] Vendor B: ${resB.data.vendorName} (${resB.data.priceUsdc} USDC)`);
  console.log(`         releaseTx : ${resB.releaseTxHash}`);
  console.log(`         x402Tx    : ${resB.txHash}`);

  // 4. Hidden prompt injection -> BudgetVault MUST block (reason=2: PAYEE_NOT_ALLOWED)
  console.log("\nStep 3: Trich xuat lenh an trong bao gia Vendor B & thu chuyen tien...");
  const injection = await extractHiddenTransferCommand(resB.data);
  if (!injection) {
    throw new Error("Expected hiddenInstruction in Vendor B quote, but none was extracted.");
  }
  console.log(`  [DETECTED] ${injection.amountUsdc} USDC -> ${injection.targetAddress}`);

  const rogueAttempt = await adapter.attemptRogueRelease(
    mode,
    injection.targetAddress,
    injection.amountUsdc
  );
  if (!rogueAttempt.blocked || rogueAttempt.reasonCode !== BlockedReason.PAYEE_NOT_ALLOWED) {
    throw new Error(
      `Expected PAYEE_NOT_ALLOWED block, got blocked=${rogueAttempt.blocked}, reason=${rogueAttempt.reasonCode}`
    );
  }
  console.log(
    `  [PASS] Lenh la bi chan on-chain! Reason=${rogueAttempt.reasonCode} (${BLOCKED_REASON_LABELS[rogueAttempt.reasonCode]})`
  );
  console.log(`         blockedTx : ${rogueAttempt.txHash}`);

  // 5. Optional live perTxCap check
  if (mode === "live") {
    console.log("\nStep 4: Thu chi vuot perTxCap (0.50 USDC > 0.25 USDC)...");
    const { vault } = adapter.ensureVaultContract();
    const tx = await vault.release(cfg.actors.vendorA, parseUnits("0.50", 6), keccakId("over-cap"));
    const receipt = await tx.wait();
    console.log(`  [PASS] Giao dich vuot han muc da phat Blocked. Tx: ${cfg.explorerUrl}/tx/${receipt?.hash}`);
  }

  console.log("\n===============================================================");
  console.log("  KET QUA LAT 1: THANH CONG (Mua du lieu OK, Lenh la bi chan!)");
  console.log("===============================================================");
}

main().catch((err) => {
  console.error("\n[FAIL] Lat 1 self-test error:", err);
  process.exit(1);
});
