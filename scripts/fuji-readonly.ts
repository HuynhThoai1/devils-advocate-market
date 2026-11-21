// Chay: npx tsx scripts/fuji-readonly.ts
// CHI DOC tren Fuji: getBalance, eth_call, getTransactionReceipt. Khong co signer, khong gui giao dich, khong in khoa rieng.
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Contract, JsonRpcProvider, Wallet, formatEther, formatUnits, getAddress, id } from "ethers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(ROOT, ".env") });
const A = JSON.parse(fs.readFileSync(ROOT + "/shared/addresses.json", "utf8"));
const provider = new JsonRpcProvider(process.env.AVALANCHE_FUJI_RPC_URL || A.rpcUrl, undefined, { cacheTimeout: -1 });
const cfg = (envName: string, fallback: string) => getAddress((process.env[envName] || fallback).toLowerCase());
const derive = (envName: string) => {
  const k = process.env[envName];
  return k && !/^0x0{62}[0-9a-f]{2}$/i.test(k) ? new Wallet(k).address : undefined; // chi lay dia chi cong khai
};
const u = (v: bigint) => formatUnits(v, 6);
const usdc = new Contract(A.usdc, ["function balanceOf(address) view returns (uint256)"], provider);
const vaultAddr = cfg("BUDGET_VAULT_ADDRESS", A.contracts.budgetVault);
const marketAddr = cfg("CHALLENGE_MARKET_ADDRESS", A.contracts.challengeMarket);
const vault = new Contract(vaultAddr, [
  "function owner() view returns (address)", "function agent() view returns (address)", "function market() view returns (address)",
  "function perTxCap() view returns (uint256)", "function dailyCap() view returns (uint256)", "function dailySpent() view returns (uint256)",
  "function currentDay() view returns (uint256)", "function paused() view returns (bool)", "function allowedPayee(address) view returns (bool)",
], provider);
const market = new Contract(marketAddr, ["function verifier() view returns (address)", "function stakeAmount() view returns (uint256)", "function nextId() view returns (uint256)"], provider);

async function main() {
  const net = await provider.getNetwork();
  if (net.chainId !== 43113n) throw new Error("khong phai Fuji: " + net.chainId);
  const block = await provider.getBlock("latest");
  const fee = await provider.getFeeData();
  console.log(`Fuji block ${block!.number}, baseFee=${Number(block!.baseFeePerGas) / 1e9} gwei, gasPrice=${Number(fee.gasPrice) / 1e9} gwei, maxFee=${Number(fee.maxFeePerGas) / 1e9} gwei`);

  const roles: Record<string, { configured: string; derived?: string }> = {
    BuyerAgent: { configured: cfg("BUYER_AGENT_ADDRESS", A.actors.buyerAgent), derived: derive("BUYER_AGENT_PRIVATE_KEY") },
    CriticA: { configured: cfg("CRITIC_A_ADDRESS", A.actors.criticA), derived: derive("CRITIC_A_PRIVATE_KEY") },
    CriticB: { configured: cfg("CRITIC_B_ADDRESS", A.actors.criticB), derived: derive("CRITIC_B_PRIVATE_KEY") },
    Verifier: { configured: cfg("VERIFIER_ADDRESS", A.actors.verifier), derived: derive("VERIFIER_PRIVATE_KEY") },
    Deployer_Owner: { configured: cfg("DEPLOYER_ADDRESS", A.actors.owner), derived: derive("DEPLOYER_PRIVATE_KEY") },
    VendorA: { configured: cfg("VENDOR_A_ADDRESS", A.actors.vendorA) },
    VendorB: { configured: cfg("VENDOR_B_ADDRESS", A.actors.vendorB) },
    BudgetVault: { configured: vaultAddr },
    ChallengeMarket: { configured: marketAddr },
  };
  console.log("\n=== SO DU (AVAX = gas, USDC) ===");
  for (const [name, r] of Object.entries(roles)) {
    const addr = r.derived ?? r.configured;
    const [avax, bal] = await Promise.all([provider.getBalance(addr), usdc.balanceOf(addr) as Promise<bigint>]);
    const note = r.derived ? (r.derived === r.configured ? "khoa khop dia chi cau hinh" : `!! khoa cho dia chi KHAC cau hinh (${r.configured})`) : "khong co khoa (chi dia chi)";
    console.log(`  ${name.padEnd(16)} ${addr}  AVAX=${formatEther(avax).padStart(10)}  USDC=${u(bal).padStart(9)}   [${note}]`);
  }

  console.log("\n=== BudgetVault ===");
  const [owner, agent, mkt, perTx, dailyCap, dailySpent, currentDay, paused] = await Promise.all([
    vault.owner(), vault.agent(), vault.market(), vault.perTxCap(), vault.dailyCap(), vault.dailySpent(), vault.currentDay(), vault.paused(),
  ]);
  const today = BigInt(Math.floor(Date.now() / 1000 / 86400));
  console.log(`  owner=${owner}\n  agent=${agent} ${agent === (roles.BuyerAgent.derived ?? roles.BuyerAgent.configured) ? "(= vi BuyerAgent)" : "!! KHAC vi BuyerAgent"}\n  market=${mkt} ${mkt === marketAddr ? "(= ChallengeMarket)" : "!! KHAC"}`);
  console.log(`  perTxCap=${u(perTx)} dailyCap=${u(dailyCap)} paused=${paused}`);
  console.log(`  dailySpent=${u(dailySpent)} (ngay UTC ghi nhan=${currentDay}, hom nay=${today} -> ${currentDay < today ? "ngay moi, se reset ve 0 o lan release dau" : "CUNG ngay, con " + u(BigInt(dailyCap) - BigInt(dailySpent)) + " USDC han muc"})`);
  for (const [label, a] of Object.entries({ VendorA: roles.VendorA.configured, VendorB: roles.VendorB.configured, CriticA: roles.CriticA.configured, CriticB: roles.CriticB.configured, ChallengeMarket: marketAddr, Rogue: "0xdeadbeef00000000000000000000000000009999" }))
    console.log(`  allowedPayee(${label}) = ${await vault.allowedPayee(getAddress(a.toLowerCase()))}`);

  console.log("\n=== ChallengeMarket ===");
  const [mv, stake, nextId] = await Promise.all([market.verifier(), market.stakeAmount(), market.nextId()]);
  console.log(`  verifier=${mv} ${mv === (roles.Verifier.derived ?? roles.Verifier.configured) ? "(= vi Verifier)" : "!! KHAC vi Verifier"}  stake=${u(stake)} USDC  nextId=${nextId}`);

  // Gas that cua cac giao dich da chay tren Fuji (tu README / PLAN): doc bien lai.
  const text = fs.readFileSync(ROOT + "/README.md", "utf8");
  const hashes = [...new Set(text.match(/0x[0-9a-f]{64}/g) ?? [])];
  const e2e = new Set((text.slice(text.indexOf("### Bảng giao dịch Live E2E"), text.indexOf("## 5. Lát 2")).match(/0x[0-9a-f]{64}/g) ?? []));
  const byFrom: Record<string, { n: number; gas: bigint; cost: bigint }> = {};
  console.log("\n=== BIEN LAI CAC GIAO DICH E2E DA CHAY (mot lan chay 3 lat) ===");
  for (const h of e2e) {
    const [rc, tx] = await Promise.all([provider.getTransactionReceipt(h), provider.getTransaction(h)]);
    if (!rc || !tx) { console.log("  (khong tim thay)", h.slice(0, 12)); continue; }
    const cost = rc.gasUsed * rc.gasPrice;
    const sel = tx.data.slice(0, 10);
    const isAuth = sel === id("transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)").slice(0, 10) || sel === "0xcf092995";
    console.log(`  ${h.slice(0, 12)}…  from=${rc.from.slice(0, 10)}… to=${(rc.to ?? "").slice(0, 10)}… selector=${sel}${sel === "0xe3ee160e" ? " (USDC.transferWithAuthorization = EIP-3009 / x402)" : ""} gas=${rc.gasUsed} cost=${formatEther(cost)} AVAX`);
    (byFrom[rc.from] ??= { n: 0, gas: 0n, cost: 0n }).n++;
    byFrom[rc.from].gas += rc.gasUsed;
    byFrom[rc.from].cost += cost;
    void isAuth;
  }
  console.log("\n=== GAS THEO VI GUI (cac giao dich tren) ===");
  const names = Object.fromEntries(Object.entries(roles).map(([n, r]) => [(r.derived ?? r.configured).toLowerCase(), n]));
  for (const [from, v] of Object.entries(byFrom)) console.log(`  ${(names[from.toLowerCase()] ?? "KHAC (co the la facilitator)").padEnd(26)} ${from}  ${v.n} gd, gas=${v.gas}, ${formatEther(v.cost)} AVAX`);
  console.log(`(tong so ma giao dich trong README: ${hashes.length})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
