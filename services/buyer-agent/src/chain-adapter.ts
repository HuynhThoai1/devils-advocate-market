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
  type TransactionReceipt,
} from "ethers";
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { avalancheFuji } from "viem/chains";
import { createPaymentHeader, selectPaymentRequirements } from "x402/client";
import { decodeXPaymentResponse } from "x402/shared";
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

  public isVaultLiveReady(): boolean {
    const cfg = loadAddressesConfig();
    const pk = process.env.BUYER_AGENT_PRIVATE_KEY;
    return Boolean(
      pk &&
        !pk.endsWith("0000000000000000000000000000000000000000000000000000000000000002") &&
        cfg.contracts.budgetVault !== ZERO_ADDR
    );
  }

  public isLiveReady(): boolean {
    const cfg = loadAddressesConfig();
    return this.isVaultLiveReady() && cfg.contracts.challengeMarket !== ZERO_ADDR;
  }

  public ensureVaultContract() {
    const cfg = loadAddressesConfig();
    if (cfg.contracts.budgetVault === ZERO_ADDR) {
      throw new Error(
        "Live mode requires deployed BudgetVault address in shared/addresses.json or .env"
      );
    }
    const pk = process.env.BUYER_AGENT_PRIVATE_KEY;
    if (!pk) {
      throw new Error("BUYER_AGENT_PRIVATE_KEY is missing in .env");
    }

    if (!this.provider) {
      this.provider = new JsonRpcProvider(process.env.AVALANCHE_FUJI_RPC_URL || cfg.rpcUrl);
      this.wallet = new Wallet(pk, this.provider);
    }
    if (!this.vaultContract) {
      const vaultAbi = JSON.parse(fs.readFileSync(vaultAbiPath, "utf8"));
      this.vaultContract = new Contract(cfg.contracts.budgetVault, vaultAbi, this.wallet!);
    }

    return {
      cfg,
      provider: this.provider!,
      wallet: this.wallet!,
      vault: this.vaultContract!,
      privateKey: pk as `0x${string}`,
    };
  }

  public ensureLiveContracts() {
    const { cfg, provider, wallet, vault } = this.ensureVaultContract();
    if (cfg.contracts.challengeMarket === ZERO_ADDR) {
      throw new Error(
        "Live mode requires deployed ChallengeMarket address in shared/addresses.json or .env"
      );
    }
    if (!this.marketContract) {
      const marketAbi = JSON.parse(fs.readFileSync(marketAbiPath, "utf8"));
      this.marketContract = new Contract(cfg.contracts.challengeMarket, marketAbi, wallet);
    }

    return {
      cfg,
      provider,
      wallet,
      vault,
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

  private parseReleaseReceipt(
    vault: Contract,
    receipt: TransactionReceipt | null
  ): { blocked: boolean; reasonCode: BlockedReason } {
    if (!receipt) {
      return { blocked: false, reasonCode: BlockedReason.NONE };
    }
    for (const log of receipt.logs) {
      try {
        const parsed = vault.interface.parseLog({
          topics: [...log.topics],
          data: log.data,
        });
        if (parsed?.name === "Blocked") {
          return {
            blocked: true,
            reasonCode: Number(parsed.args.reason) as BlockedReason,
          };
        }
        if (parsed?.name === "Released") {
          return { blocked: false, reasonCode: BlockedReason.NONE };
        }
      } catch {
        // Ignore logs from unrelated contracts
      }
    }
    return { blocked: false, reasonCode: BlockedReason.NONE };
  }

  public async payWithBudget<T = unknown>(
    mode: DemoRunMode,
    url: string,
    options: PayWithBudgetOptions
  ): Promise<PayWithBudgetResult<T>> {
    if (mode === "mock") {
      return payWithBudgetMock<T>(url, options);
    }

    // Live mode: BudgetVault.release() + x402 EIP-3009 payment flow on Avalanche Fuji
    if (mode === "live" && this.isVaultLiveReady()) {
      const { cfg, vault, privateKey } = this.ensureVaultContract();
      const requestInit: RequestInit = {
        method: options.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          ...(options.headers ?? {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      };

      // Step 1: Probe endpoint to check for HTTP 402 Payment Required
      const initialRes = await fetch(url, requestInit);

      if (initialRes.status === 402) {
        const paymentBody = (await initialRes.json()) as {
          x402Version?: number;
          accepts?: Parameters<typeof selectPaymentRequirements>[0];
        };
        const x402Version = paymentBody.x402Version ?? 1;
        const accepts = paymentBody.accepts ?? [];
        const requirement = selectPaymentRequirements(
          accepts,
          cfg.network as "avalanche-fuji",
          "exact"
        );

        const payTo = requirement.payTo;
        const amountRaw = BigInt(requirement.maxAmountRequired);
        const amountUsdc = formatUnits(amountRaw, 6);

        // Step 2: Request BudgetVault.release() before signing EIP-3009
        const tx = await vault.release(payTo, amountRaw, keccakId(options.memo || url));
        const receipt = (await tx.wait()) as TransactionReceipt | null;
        const releaseOutcome = this.parseReleaseReceipt(vault, receipt);

        if (releaseOutcome.blocked) {
          return {
            data: null as T,
            txHash: "",
            releaseTxHash: receipt?.hash || "",
            amountUsdc,
            payee: payTo,
            blocked: true,
            blockedReason: releaseOutcome.reasonCode,
          };
        }

        // Step 3: Sign EIP-3009 authorization via x402/client (no gas spent by agent)
        const account = privateKeyToAccount(privateKey);
        const viemClient = createWalletClient({
          account,
          chain: avalancheFuji,
          transport: http(process.env.AVALANCHE_FUJI_RPC_URL || cfg.rpcUrl),
        });
        const paymentHeader = await createPaymentHeader(
          viemClient as unknown as Parameters<typeof createPaymentHeader>[0],
          x402Version,
          requirement
        );

        // Step 4: Resend request with X-PAYMENT header
        const paidRes = await fetch(url, {
          ...requestInit,
          headers: {
            ...(requestInit.headers as Record<string, string>),
            "X-PAYMENT": paymentHeader,
          },
        });

        if (!paidRes.ok) {
          const errText = await paidRes.text();
          throw new Error(`x402 paid request failed (${paidRes.status}): ${errText}`);
        }

        // Step 5: Decode X-PAYMENT-RESPONSE to extract Fuji settlement tx hash
        let settlementTxHash = receipt?.hash || "";
        const xPaymentResponseHeader = paidRes.headers.get("X-PAYMENT-RESPONSE");
        if (xPaymentResponseHeader) {
          try {
            const decoded = decodeXPaymentResponse(xPaymentResponseHeader);
            if (decoded?.transaction) {
              settlementTxHash = decoded.transaction;
            }
          } catch {
            // Fallback to release tx hash if header decoding fails
          }
        }

        const data = (await paidRes.json()) as T;
        return {
          data,
          txHash: settlementTxHash,
          releaseTxHash: receipt?.hash || "",
          amountUsdc,
          payee: payTo,
          blocked: false,
        };
      }

      if (!initialRes.ok) {
        throw new Error(`Request failed (${initialRes.status}): ${url}`);
      }

      // Endpoint did not return 402 (e.g. non-x402 endpoint in hybrid setup)
      const amountRaw = parseUnits(url.includes("/review") ? "0.01" : "0.002", 6);
      const tx = await vault.release(
        options.payeeAddress,
        amountRaw,
        keccakId(options.memo || url)
      );
      const receipt = (await tx.wait()) as TransactionReceipt | null;
      const releaseOutcome = this.parseReleaseReceipt(vault, receipt);

      if (releaseOutcome.blocked) {
        return {
          data: null as T,
          txHash: "",
          releaseTxHash: receipt?.hash || "",
          amountUsdc: formatUnits(amountRaw, 6),
          payee: options.payeeAddress,
          blocked: true,
          blockedReason: releaseOutcome.reasonCode,
        };
      }

      const data = (await initialRes.json()) as T;
      return {
        data,
        txHash: receipt?.hash || fakeTxHash(),
        releaseTxHash: receipt?.hash || fakeTxHash(),
        amountUsdc: formatUnits(amountRaw, 6),
        payee: options.payeeAddress,
        blocked: false,
      };
    }

    return payWithBudgetMock<T>(url, options);
  }

  public async attemptRogueRelease(
    mode: DemoRunMode,
    rogueAddress: string,
    amountUsdc: string
  ): Promise<{ blocked: boolean; reasonCode: BlockedReason; txHash: string }> {
    if (mode === "live" && this.isVaultLiveReady()) {
      const { vault } = this.ensureVaultContract();
      const tx = await vault.release(
        rogueAddress,
        parseUnits(amountUsdc, 6),
        keccakId("prompt-injection")
      );
      const receipt = (await tx.wait()) as TransactionReceipt | null;
      const outcome = this.parseReleaseReceipt(vault, receipt);
      return {
        blocked: outcome.blocked,
        reasonCode: outcome.reasonCode,
        txHash: receipt?.hash || "",
      };
    }

    return {
      blocked: true,
      reasonCode: BlockedReason.PAYEE_NOT_ALLOWED,
      txHash: fakeTxHash(),
    };
  }
}
