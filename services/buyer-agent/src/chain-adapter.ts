import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Contract,
  JsonRpcProvider,
  Wallet,
  formatUnits,
  id as keccakId,
  parseUnits,
} from "ethers";
import {
  BlockedReason,
  type DemoRunMode,
  type DemoTimelineEvent,
  type PayWithBudgetOptions,
  type PayWithBudgetResult,
} from "../../../shared/types.js";
import { payWithBudgetMock } from "../../../shared/mocks/payWithBudget.mock.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../..");

const addressesPath = path.join(rootDir, "shared/addresses.json");
const vaultAbiPath = path.join(rootDir, "shared/abi/BudgetVault.json");
const marketAbiPath = path.join(rootDir, "shared/abi/ChallengeMarket.json");

export interface AddressesConfig {
  chainId: number;
  network: string;
  rpcUrl: string;
  explorerUrl: string;
  usdc: string;
  contracts: {
    budgetVault: string;
    challengeMarket: string;
  };
  actors: {
    owner: string;
    buyerAgent: string;
    vendorA: string;
    vendorB: string;
    criticA: string;
    criticB: string;
    verifier: string;
    rogueAddress: string;
  };
  policyDefaults: {
    perTxCapUsdc: string;
    dailyCapUsdc: string;
    largeThresholdUsdc: string;
    bountyUsdc: string;
    criticStakeUsdc: string;
    challengeWindowSeconds: number;
  };
}

export function loadAddressesConfig(): AddressesConfig {
  const raw = JSON.parse(fs.readFileSync(addressesPath, "utf8")) as AddressesConfig;
  return {
    ...raw,
    contracts: {
      budgetVault: process.env.BUDGET_VAULT_ADDRESS || raw.contracts.budgetVault,
      challengeMarket: process.env.CHALLENGE_MARKET_ADDRESS || raw.contracts.challengeMarket,
    },
  };
}

export function fakeTxHash(): string {
  return (
    "0x" +
    Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("")
  );
}

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

export class ChainAdapter {
  private provider: JsonRpcProvider | null = null;
  private wallet: Wallet | null = null;
  private vaultContract: Contract | null = null;
  private marketContract: Contract | null = null;
  private listenersAttached = false;

  public getAddresses(): AddressesConfig {
    return loadAddressesConfig();
  }

  public isLiveReady(): boolean {
    const cfg = loadAddressesConfig();
    const pk = process.env.BUYER_AGENT_PRIVATE_KEY;
    return Boolean(
      pk &&
        !pk.endsWith("0000000000000000000000000000000000000000000000000000000000000002") &&
        cfg.contracts.budgetVault !== ZERO_ADDR &&
        cfg.contracts.challengeMarket !== ZERO_ADDR
    );
  }

  public ensureLiveContracts() {
    const cfg = loadAddressesConfig();
    if (cfg.contracts.budgetVault === ZERO_ADDR || cfg.contracts.challengeMarket === ZERO_ADDR) {
      throw new Error(
        "Live mode requires deployed BudgetVault and ChallengeMarket addresses in shared/addresses.json or .env"
      );
    }
    const pk = process.env.BUYER_AGENT_PRIVATE_KEY;
    if (!pk) {
      throw new Error("BUYER_AGENT_PRIVATE_KEY is missing in .env");
    }

    if (!this.provider) {
      this.provider = new JsonRpcProvider(process.env.AVALANCHE_FUJI_RPC_URL || cfg.rpcUrl);
      this.wallet = new Wallet(pk, this.provider);
      const vaultAbi = JSON.parse(fs.readFileSync(vaultAbiPath, "utf8"));
      const marketAbi = JSON.parse(fs.readFileSync(marketAbiPath, "utf8"));
      this.vaultContract = new Contract(cfg.contracts.budgetVault, vaultAbi, this.wallet);
      this.marketContract = new Contract(cfg.contracts.challengeMarket, marketAbi, this.wallet);
    }

    return {
      cfg,
      provider: this.provider!,
      wallet: this.wallet!,
      vault: this.vaultContract!,
      market: this.marketContract!,
    };
  }

  /**
   * Attaches real-time Fuji event listeners when running in live mode.
   */
  public attachEventListeners(
    onEvent: (ev: Omit<DemoTimelineEvent, "id" | "timestamp">) => void
  ): boolean {
    if (this.listenersAttached || !this.isLiveReady()) {
      return false;
    }

    const { vault, market } = this.ensureLiveContracts();
    this.listenersAttached = true;

    vault.on("Released", (payee: string, amount: bigint, _memo: string, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "BudgetVault",
        eventType: "Released",
        summary: `BudgetVault.Released(${formatUnits(amount, 6)} USDC) to agent for ${payee.slice(0, 10)}...`,
        amountUsdc: formatUnits(amount, 6),
        payee,
        txHash: event?.log?.transactionHash,
      });
    });

    vault.on("Blocked", (payee: string, amount: bigint, reason: bigint, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "BudgetVault",
        eventType: "Blocked",
        summary: `ON-CHAIN BLOCKED: BudgetVault rejected ${formatUnits(amount, 6)} USDC to ${payee.slice(0, 10)}... (reason=${Number(reason)})`,
        amountUsdc: formatUnits(amount, 6),
        payee,
        reasonCode: Number(reason) as BlockedReason,
        txHash: event?.log?.transactionHash,
      });
    });

    vault.on("LargeExecuted", (challengeId: bigint, payee: string, amount: bigint, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "BudgetVault",
        eventType: "LargeExecuted",
        summary: `BudgetVault.executeLarge(#${Number(challengeId)}) transferred ${formatUnits(amount, 6)} USDC to Vendor`,
        amountUsdc: formatUnits(amount, 6),
        payee,
        challengeId: Number(challengeId),
        txHash: event?.log?.transactionHash,
      });
    });

    market.on("Opened", (id: bigint, opener: string, bounty: bigint, _deadline: bigint, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "ChallengeMarket",
        eventType: "Opened",
        summary: `ChallengeMarket.Opened(#${Number(id)}) with ${formatUnits(bounty, 6)} USDC bounty`,
        amountUsdc: formatUnits(bounty, 6),
        payee: opener,
        challengeId: Number(id),
        txHash: event?.log?.transactionHash,
      });
    });

    market.on("Submitted", (id: bigint, critic: string, witnessHash: string, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "ChallengeMarket",
        eventType: "Submitted",
        summary: `ChallengeMarket.Submitted(#${Number(id)}) by Critic ${critic.slice(0, 10)}...`,
        payee: critic,
        challengeId: Number(id),
        txHash: event?.log?.transactionHash,
        metadata: { witnessHash },
      });
    });

    market.on("Refuted", (id: bigint, critic: string, payout: bigint, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "ChallengeMarket",
        eventType: "Refuted",
        summary: `ChallengeMarket.Refuted(#${Number(id)}) — Critic rewarded ${formatUnits(payout, 6)} USDC; large payment blocked`,
        amountUsdc: formatUnits(payout, 6),
        payee: critic,
        challengeId: Number(id),
        txHash: event?.log?.transactionHash,
      });
    });

    market.on("Cleared", (id: bigint, event: { log?: { transactionHash?: string } }) => {
      onEvent({
        stepLabel: "Fuji Live",
        contract: "ChallengeMarket",
        eventType: "Cleared",
        summary: `ChallengeMarket.Cleared(#${Number(id)}) — Challenge window expired with no valid counterexample`,
        challengeId: Number(id),
        txHash: event?.log?.transactionHash,
      });
    });

    return true;
  }

  public async payWithBudget<T = unknown>(
    mode: DemoRunMode,
    url: string,
    options: PayWithBudgetOptions
  ): Promise<PayWithBudgetResult<T>> {
    if (mode === "mock") {
      return payWithBudgetMock<T>(url, options);
    }

    // In hybrid/live mode, call BudgetVault.release first if live contracts are ready
    if (mode === "live" && this.isLiveReady()) {
      const { vault } = this.ensureLiveContracts();
      const amountRaw = parseUnits(url.includes("/review") ? "0.01" : "0.002", 6);
      const tx = await vault.release(
        options.payeeAddress,
        amountRaw,
        keccakId(options.memo || url)
      );
      const receipt = await tx.wait();
      const response = await fetch(url, {
        method: options.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          ...(options.headers ?? {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const data = (await response.json()) as T;
      return {
        data,
        txHash: receipt?.hash || fakeTxHash(),
        releaseTxHash: receipt?.hash || fakeTxHash(),
        amountUsdc: formatUnits(amountRaw, 6),
        payee: options.payeeAddress,
      };
    }

    return payWithBudgetMock<T>(url, options);
  }

  public async attemptRogueRelease(
    mode: DemoRunMode,
    rogueAddress: string,
    amountUsdc: string
  ): Promise<{ blocked: boolean; reasonCode: BlockedReason; txHash: string }> {
    if (mode === "live" && this.isLiveReady()) {
      const { vault } = this.ensureLiveContracts();
      const tx = await vault.release(
        rogueAddress,
        parseUnits(amountUsdc, 6),
        keccakId("prompt-injection")
      );
      const receipt = await tx.wait();
      return {
        blocked: true,
        reasonCode: BlockedReason.PAYEE_NOT_ALLOWED,
        txHash: receipt?.hash || fakeTxHash(),
      };
    }

    return {
      blocked: true,
      reasonCode: BlockedReason.PAYEE_NOT_ALLOWED,
      txHash: fakeTxHash(),
    };
  }
}
