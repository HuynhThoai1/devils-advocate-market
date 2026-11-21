import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Contract,
  JsonRpcProvider,
  Wallet,
  formatUnits,
  getAddress,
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
    actors: {
      ...raw.actors,
      owner: process.env.DEPLOYER_ADDRESS || raw.actors.owner,
      buyerAgent: process.env.BUYER_AGENT_ADDRESS || raw.actors.buyerAgent,
      vendorA: process.env.VENDOR_A_ADDRESS || raw.actors.vendorA,
      vendorB: process.env.VENDOR_B_ADDRESS || raw.actors.vendorB,
      criticA: process.env.CRITIC_A_ADDRESS || raw.actors.criticA,
      criticB: process.env.CRITIC_B_ADDRESS || raw.actors.criticB,
      verifier: process.env.VERIFIER_ADDRESS || raw.actors.verifier,
    },
  };
}

export function fakeTxHash(): string {
  return (
    "0x" +
    Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("")
  );
}

function normalizeAddress(addr: string): string {
  return getAddress(addr.toLowerCase());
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
      this.provider = new JsonRpcProvider(process.env.AVALANCHE_FUJI_RPC_URL || cfg.rpcUrl, undefined, {
        cacheTimeout: -1,
      });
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

  /** So khoi hien tai cua chain dang noi (de danh dau moc dem Released/Blocked cua mot lan demo). */
  public async getBlockNumber(): Promise<number> {
    const { provider } = this.ensureVaultContract();
    return provider.getBlockNumber();
  }

  // Quet log cong don de dem Released/Blocked: RPC cong khai cua Fuji gioi han eth_getLogs toi da 100 khoi moi lan.
  private usdcAddressCache: string | null = null;
  private chainIdCache: number | null = null;
  private logScan: { from: number; scannedTo: number; released: number; blocked: number } | null = null;

  /**
   * Doc so lieu THAT tu chain cho Dashboard: so du USDC cua BudgetVault, dailySpent (khong can log),
   * va so su kien Released / Blocked cua Vault tu `fromBlock` tro di (quet tung doan 45 khoi (2 truy van moi lo, RPC gioi han 100 khoi/lo), cong don).
   * releasedCount/blockedCount la undefined neu khong quet duoc (so du van doc duoc).
   */
  public async readVaultStats(fromBlock: number): Promise<{
    balanceUsdc: string;
    dailySpentUsdc: string;
    perTxCapUsdc: string;
    dailyCapUsdc: string;
    releasedCount?: number;
    blockedCount?: number;
    chainId: number;
  }> {
    const { vault, provider } = this.ensureVaultContract();
    // Dia chi USDC va chainId khong doi: doc mot lan, de moi lan lam moi chi con balanceOf + dailySpent + blockNumber.
    this.usdcAddressCache ??= (await vault.usdc()) as string;
    const usdc = new Contract(this.usdcAddressCache, ["function balanceOf(address) view returns (uint256)"], provider);
    this.chainIdCache ??= Number((await provider.getNetwork()).chainId);
    const [balance, dailySpent, perTxCap, dailyCap, latest] = await Promise.all([
      usdc.balanceOf(await vault.getAddress()) as Promise<bigint>,
      vault.dailySpent() as Promise<bigint>,
      vault.perTxCap() as Promise<bigint>,
      vault.dailyCap() as Promise<bigint>,
      provider.getBlockNumber(),
    ]);

    let releasedCount: number | undefined;
    let blockedCount: number | undefined;
    try {
      if (latest - fromBlock > 5000) throw new Error("moc dem qua xa, bo qua dem su kien");
      if (!this.logScan || this.logScan.from !== fromBlock) {
        this.logScan = { from: fromBlock, scannedTo: fromBlock - 1, released: 0, blocked: 0 };
      }
      const scan = this.logScan;
      while (scan.scannedTo < latest) {
        const start = scan.scannedTo + 1;
        const end = Math.min(start + 44, latest); // 2 truy van/lo x 45 khoi = 90 < gioi han 100 khoi cua RPC
        const [rel, blk] = await Promise.all([vault.queryFilter("Released", start, end), vault.queryFilter("Blocked", start, end)]);
        scan.released += rel.length;
        scan.blocked += blk.length;
        scan.scannedTo = end;
      }
      releasedCount = scan.released;
      blockedCount = scan.blocked;
    } catch (err) {
      console.error("[BuyerAgent] Khong dem duoc su kien Released/Blocked:", (err as Error).message);
    }

    return {
      balanceUsdc: formatUnits(balance, 6),
      dailySpentUsdc: formatUnits(dailySpent, 6),
      perTxCapUsdc: formatUnits(perTxCap, 6),
      dailyCapUsdc: formatUnits(dailyCap, 6),
      releasedCount,
      blockedCount,
      chainId: this.chainIdCache,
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
      return { ...(await payWithBudgetMock<T>(url, options)), paymentMethod: "mock" };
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

        const payTo = normalizeAddress(requirement.payTo);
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
          paymentMethod: "x402",
        };
      }

      if (!initialRes.ok) {
        throw new Error(`Request failed (${initialRes.status}): ${url}`);
      }

      // Endpoint did not return 402 (e.g. non-x402 endpoint in hybrid setup)
      const payeeNormalized = normalizeAddress(options.payeeAddress);
      const amountRaw = parseUnits(url.includes("/review") ? "0.01" : "0.002", 6);
      const tx = await vault.release(
        payeeNormalized,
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
        // Endpoint khong tra 402: chi BudgetVault.release cho agent, khong co thanh toan x402 toi payee.
        paymentMethod: "vault-release",
      };
    }

    return { ...(await payWithBudgetMock<T>(url, options)), paymentMethod: "mock" };
  }

  public async attemptRogueRelease(
    mode: DemoRunMode,
    rogueAddress: string,
    amountUsdc: string
  ): Promise<{ blocked: boolean; reasonCode: BlockedReason; txHash: string }> {
    if (mode === "live" && this.isVaultLiveReady()) {
      const { vault } = this.ensureVaultContract();
      const tx = await vault.release(
        normalizeAddress(rogueAddress),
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

  public async openChallengeWithBounty(
    mode: DemoRunMode,
    params: {
      payee: string;
      amountUsdc: string;
      artifactHash: string;
      harnessHash: string;
      bountyUsdc: string;
      windowSeconds: number;
      memo: string;
      defaultChallengeId: number;
    }
  ): Promise<{ releaseTxHash: string; openTxHash: string; challengeId: number; deadlineMs?: number }> {
    if (mode === "live" && this.isLiveReady()) {
      const { cfg, provider, wallet, vault, market } = this.ensureLiveContracts();
      const bountyRaw = parseUnits(params.bountyUsdc, 6);

      const releaseTx = await vault.release(
        normalizeAddress(cfg.contracts.challengeMarket),
        bountyRaw,
        keccakId(params.memo)
      );
      const releaseRec = (await releaseTx.wait()) as TransactionReceipt | null;
      const releaseOutcome = this.parseReleaseReceipt(vault, releaseRec);
      if (releaseOutcome.blocked) {
        throw new Error(`BudgetVault.release blocked bounty (reason=${releaseOutcome.reasonCode})`);
      }

      const marketAddr = normalizeAddress(cfg.contracts.challengeMarket);
      const usdc = new Contract(
        cfg.usdc,
        [
          "function approve(address spender, uint256 amount) returns (bool)",
          "function allowance(address owner, address spender) view returns (uint256)",
        ],
        wallet
      );
      const allowance: bigint = await usdc.allowance(wallet.address, marketAddr);
      if (allowance < bountyRaw) {
        await (await usdc.approve(marketAddr, bountyRaw)).wait(1);
      }

      const nextId = Number(await market.nextId());
      const openTx = await market.open(
        normalizeAddress(cfg.contracts.budgetVault),
        normalizeAddress(params.payee),
        parseUnits(params.amountUsdc, 6),
        params.artifactHash,
        params.harnessHash,
        bountyRaw,
        params.windowSeconds
      );
      const openRec = (await openTx.wait()) as TransactionReceipt | null;
      let challengeId = nextId;
      if (openRec) {
        for (const log of openRec.logs) {
          try {
            const parsed = market.interface.parseLog({
              topics: [...log.topics],
              data: log.data,
            });
            if (parsed?.name === "Opened") {
              challengeId = Number(parsed.args.id);
              break;
            }
          } catch {
            // ignore unrelated logs
          }
        }
      }

      // Deadline THAT cua phien (challenges(id).deadline, tinh theo dong ho chain). Doi ra moc thoi gian cua may
      // bang cach lay deadline tru thoi diem khoi mo phien, de Dashboard dem nguoc dung ca khi dong ho chain lech.
      let deadlineMs: number | undefined;
      try {
        const ch = await market.challenges(BigInt(challengeId));
        const openBlock = openRec ? await provider.getBlock(openRec.blockNumber) : null;
        if (openBlock) deadlineMs = Date.now() + (Number(ch.deadline) - openBlock.timestamp) * 1000;
      } catch (err) {
        console.error("[BuyerAgent] Khong doc duoc deadline cua phien:", (err as Error).message);
      }

      return {
        releaseTxHash: releaseRec?.hash || releaseTx.hash,
        openTxHash: openRec?.hash || openTx.hash,
        challengeId,
        deadlineMs,
      };
    }

    return {
      releaseTxHash: fakeTxHash(),
      openTxHash: fakeTxHash(),
      challengeId: params.defaultChallengeId,
    };
  }

  public async finalizeAndExecuteLarge(
    mode: DemoRunMode,
    challengeId: number
  ): Promise<{ clearedTxHash: string; largeTxHash: string }> {
    if (mode === "live" && this.isLiveReady()) {
      const { provider, vault, market } = this.ensureLiveContracts();
      const ch = await market.challenges(BigInt(challengeId));
      const deadline = Number(ch.deadline);

      const waitStarted = Date.now();
      while (Date.now() - waitStarted < 75_000) {
        const latestBlock = await provider.getBlock("latest");
        if (latestBlock && latestBlock.timestamp >= deadline + 1) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }

      const finTx = await market.finalize(BigInt(challengeId));
      const finRec = (await finTx.wait()) as TransactionReceipt | null;

      const execTx = await vault.executeLarge(BigInt(challengeId));
      const execRec = (await execTx.wait()) as TransactionReceipt | null;

      return {
        clearedTxHash: finRec?.hash || finTx.hash,
        largeTxHash: execRec?.hash || execTx.hash,
      };
    }

    return {
      clearedTxHash: fakeTxHash(),
      largeTxHash: fakeTxHash(),
    };
  }
}
