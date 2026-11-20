import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Chi deploy BudgetVault (giu nguyen ChallengeMarket da deploy trong shared/addresses.json).
 *   npx hardhat run scripts/deploy-budget-vault.ts --network avalancheFuji
 *
 * - USDC: Circle testnet USDC tren Fuji (co dinh).
 * - Policy mac dinh: perTxCap = 250_000 (0.25 USDC), dailyCap = 1_000_000 (1.00 USDC).
 * - MAC DINH CHI IN KE HOACH, KHONG GUI GIAO DICH. Chi broadcast khi dat CONFIRM_DEPLOY=1.
 * - Chi khi chay tren Fuji (chainId 43113) moi cap nhat `contracts.budgetVault`,
 *   `actors.owner`, `actors.buyerAgent` trong shared/addresses.json (giu nguyen challengeMarket).
 */

const FUJI_CHAIN_ID = 43113n;
const USDC_FUJI = "0x5425890298aed601595a70AB815c96711a31Bc65";
const PER_TX_CAP = 250_000n;
const DAILY_CAP = 1_000_000n;
const PLACEHOLDER_KEY = /^0x0{62}[0-9a-f]{2}$/i;

function fail(message: string): never {
  throw new Error(message);
}

function resolveAddressFromEnvOrKey(
  addrEnv: string | undefined,
  keyEnv: string | undefined,
  fallback: string | undefined
): string | undefined {
  if (addrEnv && ethers.isAddress(addrEnv) && addrEnv !== ethers.ZeroAddress) {
    return ethers.getAddress(addrEnv);
  }
  if (keyEnv && !PLACEHOLDER_KEY.test(keyEnv)) {
    return new ethers.Wallet(keyEnv).address;
  }
  if (fallback && ethers.isAddress(fallback) && fallback !== ethers.ZeroAddress) {
    return ethers.getAddress(fallback);
  }
  return undefined;
}

async function main() {
  const addressesPath = path.resolve(__dirname, "../../shared/addresses.json");
  const addresses = JSON.parse(fs.readFileSync(addressesPath, "utf8"));

  if (String(addresses.usdc).toLowerCase() !== USDC_FUJI.toLowerCase()) {
    fail(`shared/addresses.json: usdc (${addresses.usdc}) khac USDC Fuji ${USDC_FUJI}`);
  }

  const agentAddress = resolveAddressFromEnvOrKey(
    process.env.BUYER_AGENT_ADDRESS,
    process.env.BUYER_AGENT_PRIVATE_KEY,
    addresses.actors?.buyerAgent
  );
  if (!agentAddress) {
    fail(
      "Chua co BUYER_AGENT_ADDRESS hoac BUYER_AGENT_PRIVATE_KEY hop le trong .env (chay: npx tsx scripts/gen-wallets.ts)"
    );
  }

  const agentKey = process.env.BUYER_AGENT_PRIVATE_KEY;
  if (agentKey && !PLACEHOLDER_KEY.test(agentKey)) {
    const derived = new ethers.Wallet(agentKey).address;
    if (derived.toLowerCase() !== agentAddress.toLowerCase()) {
      fail("BUYER_AGENT_ADDRESS khong khop dia chi cua BUYER_AGENT_PRIVATE_KEY");
    }
  }

  const rawMarket = process.env.CHALLENGE_MARKET_ADDRESS || addresses.contracts?.challengeMarket;
  if (!rawMarket || !ethers.isAddress(rawMarket) || rawMarket === ethers.ZeroAddress) {
    fail("Chua co ChallengeMarket trong shared/addresses.json hoac CHALLENGE_MARKET_ADDRESS");
  }
  const marketAddress = ethers.getAddress(rawMarket);

  const vendorA = resolveAddressFromEnvOrKey(
    process.env.VENDOR_A_ADDRESS,
    undefined,
    addresses.actors?.vendorA
  );
  const vendorB = resolveAddressFromEnvOrKey(
    process.env.VENDOR_B_ADDRESS,
    undefined,
    addresses.actors?.vendorB
  );
  const criticA = resolveAddressFromEnvOrKey(
    process.env.CRITIC_A_ADDRESS,
    process.env.CRITIC_A_PRIVATE_KEY,
    addresses.actors?.criticA
  );
  const criticB = resolveAddressFromEnvOrKey(
    process.env.CRITIC_B_ADDRESS,
    process.env.CRITIC_B_PRIVATE_KEY,
    addresses.actors?.criticB
  );
  const verifierAddr = resolveAddressFromEnvOrKey(
    process.env.VERIFIER_ADDRESS,
    process.env.VERIFIER_PRIVATE_KEY,
    addresses.actors?.verifier
  );

  const allowlistPayees: string[] = [];
  const seen = new Set<string>();
  for (const candidate of [vendorA, vendorB, criticA, criticB]) {
    if (!candidate) continue;
    const key = candidate.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      allowlistPayees.push(candidate);
    }
  }

  const signers = await ethers.getSigners();
  if (signers.length === 0) {
    fail("Chua cau hinh DEPLOYER_PRIVATE_KEY trong .env (chay: npx tsx scripts/gen-wallets.ts)");
  }
  const deployer = signers[0];

  const chainId = (await ethers.provider.getNetwork()).chainId;
  const isFuji = chainId === FUJI_CHAIN_ID;
  const factory = await ethers.getContractFactory("BudgetVault");
  const deployTx = await factory.getDeployTransaction(USDC_FUJI, agentAddress, PER_TX_CAP, DAILY_CAP);

  const balance = await ethers.provider.getBalance(deployer.address);
  const usdcContract = new ethers.Contract(
    USDC_FUJI,
    ["function balanceOf(address account) view returns (uint256)"],
    ethers.provider
  );
  const readWalletBalances = async (addr: string) => {
    const avax = await ethers.provider.getBalance(addr);
    let usdcText = "N/A";
    try {
      const usdcBal: bigint = await usdcContract.balanceOf(addr);
      usdcText = `${ethers.formatUnits(usdcBal, 6)} USDC`;
    } catch {
      usdcText = "N/A (no USDC bytecode)";
    }
    return `${ethers.formatEther(avax)} AVAX, ${usdcText}`;
  };

  const deployerBalText = await readWalletBalances(deployer.address);
  const agentBalText = await readWalletBalances(agentAddress);
  const criticBBalText = criticB ? await readWalletBalances(criticB) : undefined;

  let gas: bigint | undefined;
  let gasPrice: bigint | undefined;
  try {
    gas = await ethers.provider.estimateGas({ from: deployer.address, data: deployTx.data });
    gasPrice = (await ethers.provider.getFeeData()).maxFeePerGas ?? undefined;
  } catch (err) {
    console.log(`(Khong uoc luong duoc gas: ${(err as Error).message.split("\n")[0]})`);
  }
  const cost = gas !== undefined && gasPrice !== undefined ? gas * gasPrice : undefined;

  console.log("=== Ke hoach deploy BudgetVault ===");
  console.log(
    `Mang:            ${network.name} (chainId ${chainId})${isFuji ? "" : "  <- KHONG phai Fuji, se khong ghi addresses.json"}`
  );
  console.log(`Deployer:        ${deployer.address}  (${deployerBalText})`);
  console.log(`USDC:            ${USDC_FUJI}`);
  console.log(`Buyer Agent:     ${agentAddress}  (${agentBalText})`);
  if (criticB && criticBBalText) {
    console.log(`Critic B:        ${criticB}  (${criticBBalText})`);
  }
  console.log(`ChallengeMarket: ${marketAddress} (giu nguyen)`);
  console.log(`perTxCap:        ${PER_TX_CAP} (0.25 USDC)`);
  console.log(`dailyCap:        ${DAILY_CAP} (1.00 USDC)`);
  console.log(`Allowlist (${allowlistPayees.length}):   ${allowlistPayees.join(", ")}`);
  if (gas !== undefined) {
    console.log(
      `Gas uoc luong:   ${gas}${
        cost !== undefined
          ? `  (toi da ~${ethers.formatEther(cost)} AVAX voi maxFeePerGas ${ethers.formatUnits(gasPrice!, "gwei")} gwei)`
          : ""
      }`
    );
  }
  console.log(
    "Se ghi:          contracts.budgetVault, actors.owner, actors.buyerAgent, actors.criticA/B, actors.verifier trong shared/addresses.json"
  );

  if (process.env.CONFIRM_DEPLOY !== "1") {
    console.log("\nDUNG: chua gui giao dich nao. Dat CONFIRM_DEPLOY=1 de broadcast.");
    return;
  }
  if (isFuji && cost !== undefined && balance < cost) {
    fail(
      `Deployer khong du AVAX: can toi da ~${ethers.formatEther(cost)}, co ${ethers.formatEther(balance)}`
    );
  }

  console.log("\nDang deploy BudgetVault...");
  const vault = await factory.deploy(USDC_FUJI, agentAddress, PER_TX_CAP, DAILY_CAP);
  const tx = vault.deploymentTransaction();
  await vault.waitForDeployment();
  const vaultAddress = await vault.getAddress();
  console.log(`BudgetVault:     ${vaultAddress}`);
  if (tx) {
    console.log(`Tx deploy:       ${isFuji ? `${addresses.explorerUrl}/tx/${tx.hash}` : tx.hash}`);
  }

  console.log(`Dang gan ChallengeMarket = ${marketAddress}...`);
  await (await vault.setMarket(marketAddress)).wait();

  for (const payee of allowlistPayees) {
    console.log(`Dang bat allowlist cho ${payee}...`);
    await (await vault.setPayee(payee, true)).wait();
  }

  const onMarket = await vault.market();
  const onAgent = await vault.agent();
  if (
    onMarket.toLowerCase() !== marketAddress.toLowerCase() ||
    onAgent.toLowerCase() !== agentAddress.toLowerCase()
  ) {
    fail(`Tham so tren chain khong khop (market=${onMarket}, agent=${onAgent})`);
  }

  console.log("\nLenh verify ma nguon tren Routescan (chay trong contracts/):");
  console.log(
    `npx hardhat verify --network avalancheFuji ${vaultAddress} ${USDC_FUJI} ${agentAddress} ${PER_TX_CAP} ${DAILY_CAP}`
  );

  if (!isFuji) {
    console.log("Mang khong phai Fuji: bo qua cap nhat shared/addresses.json.");
    return;
  }

  const fresh = JSON.parse(fs.readFileSync(addressesPath, "utf8"));
  fresh.contracts.budgetVault = vaultAddress;
  fresh.actors.owner = deployer.address;
  fresh.actors.buyerAgent = agentAddress;
  if (criticA) fresh.actors.criticA = criticA;
  if (criticB) fresh.actors.criticB = criticB;
  if (verifierAddr) fresh.actors.verifier = verifierAddr;
  fs.writeFileSync(addressesPath, JSON.stringify(fresh, null, 2) + "\n");
  console.log(
    "Da cap nhat shared/addresses.json: contracts.budgetVault, actors.owner, actors.buyerAgent, actors.criticA/B, actors.verifier (giu nguyen contracts.challengeMarket)"
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
