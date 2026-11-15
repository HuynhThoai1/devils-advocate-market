import { ethers } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const addressesPath = path.resolve(__dirname, "../../shared/addresses.json");
  const addresses = JSON.parse(fs.readFileSync(addressesPath, "utf8"));

  const usdcAddress = process.env.USDC_FUJI_ADDRESS || addresses.usdc;
  const agentAddress = process.env.BUYER_AGENT_ADDRESS || addresses.actors.buyerAgent;
  const verifierAddress = process.env.VERIFIER_ADDRESS || addresses.actors.verifier;

  if (!agentAddress || agentAddress === ethers.ZeroAddress) {
    throw new Error("Vui long cap nhat BUYER_AGENT_ADDRESS trong .env hoac shared/addresses.json truoc khi deploy");
  }

  const [deployer] = await ethers.getSigners();
  console.log("Deploying contracts with:", deployer.address);

  const BudgetVault = await ethers.getContractFactory("BudgetVault");
  const vault = await BudgetVault.deploy(
    usdcAddress,
    agentAddress,
    ethers.parseUnits("0.25", 6),
    ethers.parseUnits("1.00", 6)
  );
  await vault.waitForDeployment();
  const vaultAddr = await vault.getAddress();
  console.log("BudgetVault deployed to:", vaultAddr);

  const ChallengeMarket = await ethers.getContractFactory("ChallengeMarket");
  const market = await ChallengeMarket.deploy(
    usdcAddress,
    verifierAddress,
    ethers.parseUnits("0.02", 6)
  );
  await market.waitForDeployment();
  const marketAddr = await market.getAddress();
  console.log("ChallengeMarket deployed to:", marketAddr);

  await (await vault.setMarket(marketAddr)).wait();
  await (await vault.setPayee(addresses.actors.vendorA, true)).wait();
  await (await vault.setPayee(addresses.actors.vendorB, true)).wait();
  await (await vault.setPayee(addresses.actors.criticA, true)).wait();
  await (await vault.setPayee(addresses.actors.criticB, true)).wait();

  addresses.contracts.budgetVault = vaultAddr;
  addresses.contracts.challengeMarket = marketAddr;
  addresses.actors.owner = deployer.address;
  fs.writeFileSync(addressesPath, JSON.stringify(addresses, null, 2));
  console.log("Updated shared/addresses.json successfully.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
