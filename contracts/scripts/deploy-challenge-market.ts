import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Chi deploy ChallengeMarket (khong dong vao BudgetVault).
 *   npx hardhat run scripts/deploy-challenge-market.ts --network avalancheFuji
 *
 * - USDC: Circle testnet USDC tren Fuji (co dinh), stakeAmount = 20_000 (0,02 USDC).
 * - Verifier: VERIFIER_ADDRESS trong .env (neu co VERIFIER_PRIVATE_KEY thi phai khop).
 * - MAC DINH CHI IN KE HOACH, KHONG GUI GIAO DICH. Chi broadcast khi dat CONFIRM_DEPLOY=1.
 * - Chi khi chay tren Fuji moi cap nhat `contracts.challengeMarket` trong shared/addresses.json
 *   (khong doi khoa nao khac). Mang khac (vd hardhat in-process) chi deploy thu, khong ghi file.
 */

const FUJI_CHAIN_ID = 43113n;
const USDC_FUJI = "0x5425890298aed601595a70AB815c96711a31Bc65";
const STAKE_AMOUNT = 20_000n;
const PLACEHOLDER_VERIFIER = "0x5555555555555555555555555555555555555555";

function fail(message: string): never {
  throw new Error(message);
}

async function main() {
  const addressesPath = path.resolve(__dirname, "../../shared/addresses.json");
  const addressesText = fs.readFileSync(addressesPath, "utf8");
  const addresses = JSON.parse(addressesText);

  if (String(addresses.usdc).toLowerCase() !== USDC_FUJI.toLowerCase()) {
    fail(`shared/addresses.json: usdc (${addresses.usdc}) khac USDC Fuji ${USDC_FUJI}`);
  }

  const verifier = process.env.VERIFIER_ADDRESS;
  if (!verifier || !ethers.isAddress(verifier) || verifier === ethers.ZeroAddress || verifier.toLowerCase() === PLACEHOLDER_VERIFIER) {
    fail("VERIFIER_ADDRESS trong .env chua dat (chay: npx tsx scripts/gen-wallets.ts)");
  }
  const verifierKey = process.env.VERIFIER_PRIVATE_KEY;
  if (verifierKey && new ethers.Wallet(verifierKey).address.toLowerCase() !== verifier.toLowerCase()) {
    fail("VERIFIER_ADDRESS khong khop dia chi cua VERIFIER_PRIVATE_KEY");
  }

  const signers = await ethers.getSigners();
  if (signers.length === 0) fail("Chua cau hinh DEPLOYER_PRIVATE_KEY trong .env (chay: npx tsx scripts/gen-wallets.ts)");
  const deployer = signers[0];

  const chainId = (await ethers.provider.getNetwork()).chainId;
  const isFuji = chainId === FUJI_CHAIN_ID;
  const factory = await ethers.getContractFactory("ChallengeMarket");
  const deployTx = await factory.getDeployTransaction(USDC_FUJI, verifier, STAKE_AMOUNT);

  const balance = await ethers.provider.getBalance(deployer.address);
  let gas: bigint | undefined;
  let gasPrice: bigint | undefined;
  try {
    gas = await ethers.provider.estimateGas({ from: deployer.address, data: deployTx.data });
    gasPrice = (await ethers.provider.getFeeData()).maxFeePerGas ?? undefined;
  } catch (err) {
    console.log(`(Khong uoc luong duoc gas: ${(err as Error).message.split("\n")[0]})`);
  }
  const cost = gas !== undefined && gasPrice !== undefined ? gas * gasPrice : undefined;

  console.log("=== Ke hoach deploy ChallengeMarket ===");
  console.log(`Mang:            ${network.name} (chainId ${chainId})${isFuji ? "" : "  <- KHONG phai Fuji, se khong ghi addresses.json"}`);
  console.log(`Deployer:        ${deployer.address}  (so du ${ethers.formatEther(balance)} AVAX)`);
  console.log(`USDC:            ${USDC_FUJI}`);
  console.log(`Verifier:        ${verifier}`);
  console.log(`stakeAmount:     ${STAKE_AMOUNT} (0.02 USDC)`);
  if (gas !== undefined) {
    console.log(`Gas uoc luong:   ${gas}${cost !== undefined ? `  (toi da ~${ethers.formatEther(cost)} AVAX voi maxFeePerGas ${ethers.formatUnits(gasPrice!, "gwei")} gwei)` : ""}`);
  }
  console.log(`Se ghi:          contracts.challengeMarket trong shared/addresses.json (chi khoa nay)`);

  if (process.env.CONFIRM_DEPLOY !== "1") {
    console.log("\nDUNG: chua gui giao dich nao. Dat CONFIRM_DEPLOY=1 de broadcast.");
    return;
  }
  if (isFuji && cost !== undefined && balance < cost) {
    fail(`Deployer khong du AVAX: can toi da ~${ethers.formatEther(cost)}, co ${ethers.formatEther(balance)}`);
  }

  console.log("\nDang deploy...");
  const market = await factory.deploy(USDC_FUJI, verifier, STAKE_AMOUNT);
  const tx = market.deploymentTransaction();
  await market.waitForDeployment();
  const marketAddress = await market.getAddress();

  // Kiem tra lai tren chain.
  const onUsdc = await market.usdc();
  const onVerifier = await market.verifier();
  const onStake = await market.stakeAmount();
  if (onUsdc.toLowerCase() !== USDC_FUJI.toLowerCase() || onVerifier.toLowerCase() !== verifier.toLowerCase() || onStake !== STAKE_AMOUNT) {
    fail(`Tham so tren chain khong khop (usdc=${onUsdc}, verifier=${onVerifier}, stake=${onStake})`);
  }
  console.log(`ChallengeMarket: ${marketAddress}`);
  if (tx) console.log(`Tx deploy:       ${isFuji ? `${addresses.explorerUrl}/tx/${tx.hash}` : tx.hash}`);

  if (!isFuji) {
    console.log("Mang khong phai Fuji: bo qua cap nhat shared/addresses.json.");
    return;
  }
  // Doc lai file ngay truoc khi ghi de khong de len thay doi khac; chi doi mot khoa.
  const fresh = JSON.parse(fs.readFileSync(addressesPath, "utf8"));
  fresh.contracts.challengeMarket = marketAddress;
  fs.writeFileSync(addressesPath, JSON.stringify(fresh, null, 2) + "\n");
  console.log("Da cap nhat shared/addresses.json: contracts.challengeMarket");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
