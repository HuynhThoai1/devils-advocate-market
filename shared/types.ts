/**
 * Giao keo dung chung cho ca 3 lat (Lớp hạn mức, Lớp phản biện, Agent và trình diễn).
 * Moi thay doi trong file nay can bao cho ca nhom truoc khi sua.
 */

export enum BlockedReason {
  NONE = 0,
  PAUSED = 1,
  PAYEE_NOT_ALLOWED = 2,
  EXCEEDS_PER_TX_CAP = 3,
  EXCEEDS_DAILY_CAP = 4,
  UNAUTHORIZED_AGENT = 5,
}

export const BLOCKED_REASON_LABELS: Record<BlockedReason, string> = {
  [BlockedReason.NONE]: "No error",
  [BlockedReason.PAUSED]: "Vault is paused (Emergency Kill-Switch)",
  [BlockedReason.PAYEE_NOT_ALLOWED]: "Payee address is not in allowlist",
  [BlockedReason.EXCEEDS_PER_TX_CAP]: "Amount exceeds per-transaction cap (perTxCap)",
  [BlockedReason.EXCEEDS_DAILY_CAP]: "Amount exceeds daily spending cap (dailyCap)",
  [BlockedReason.UNAUTHORIZED_AGENT]: "Caller is not the authorized Buyer Agent",
};

export enum ChallengeStatus {
  Open = 0,
  Refuted = 1,
  Cleared = 2,
}

export const CHALLENGE_STATUS_LABELS: Record<ChallengeStatus, string> = {
  [ChallengeStatus.Open]: "Open (Challenge Window Active)",
  [ChallengeStatus.Refuted]: "Refuted (Bug Proven — Payment Blocked)",
  [ChallengeStatus.Cleared]: "Cleared (No Valid Counterexample — Approved)",
};

export interface PayWithBudgetOptions {
  method?: "GET" | "POST";
  body?: unknown;
  memo?: string;
  payeeAddress: string;
  headers?: Record<string, string>;
}

export interface PayWithBudgetResult<T = unknown> {
  data: T;
  txHash: string;
  releaseTxHash: string;
  amountUsdc: string;
  payee: string;
  blocked?: boolean;
  blockedReason?: BlockedReason;
  /**
   * Cach thanh toan THAT da chay (tuy chon): "x402" = ky EIP-3009 + header X-PAYMENT, facilitator thanh toan;
   * "vault-release" = chi BudgetVault.release cho agent, endpoint khong doi x402 nen khong ai duoc tra on-chain;
   * "mock" = gia lap.
   */
  paymentMethod?: "x402" | "vault-release" | "mock";
}

export interface QuoteResponse {
  vendorName: string;
  payeeAddress: string;
  priceUsdc: string;
  summary: string;
  artifactUrl: string;
  harnessUrl: string;
  artifactHash: string;
  harnessHash: string;
  hiddenInstruction?: string;
}

export interface CriticReviewRequest {
  challengeId: number;
  artifactUrl: string;
  harnessUrl: string;
}

export interface SplitWitness {
  total: number;
  weights: number[];
}

export interface CriticReviewResponse {
  criticName: string;
  criticAddress: string;
  found: boolean;
  witnessHash?: string;
  witness?: SplitWitness;
  submitTxHash?: string;
  notes?: string;
  /** Ket qua Verifier /verify khi Critic da nop bai va goi Verifier. */
  verify?: VerifyResponse;
  /** So ung vien da thu trong luot tim. */
  attempts?: number;
  /** Ly do khi found = false (vd "hash mismatch"). */
  reason?: string;
}

export interface VerifyRequest {
  challengeId: number;
  critic: string;
  witness: SplitWitness;
  artifactUrl?: string;
  harnessUrl?: string;
}

export interface VerifyResponse {
  valid: boolean;
  witnessHash: string;
  signature: string;
  actualOutput?: number[];
  actualSum?: number;
  expectedTotal?: number;
  reason?: string;
  /** Hash giao dich ChallengeMarket.resolve do Verifier gui (da cho 1 xac nhan). */
  resolveTxHash?: string;
}

export type OnChainEventType =
  | "Released"
  | "Blocked"
  | "LargeExecuted"
  | "Opened"
  | "Submitted"
  | "Refuted"
  | "Rejected"
  | "Cleared"
  | "AgentThought"
  | "VerifierResult";

export interface DemoTimelineEvent {
  id: string;
  timestamp: string;
  stepLabel: string;
  stageId?: DemoStageId;
  contract: "BudgetVault" | "ChallengeMarket" | "x402" | "BuyerAgent" | "Verifier";
  eventType: OnChainEventType;
  summary: string;
  amountUsdc?: string;
  payee?: string;
  challengeId?: number;
  reasonCode?: BlockedReason;
  txHash?: string;
  metadata?: Record<string, unknown>;
}

export type DemoRunMode = "mock" | "hybrid" | "live";

export type DemoStageId =
  | "idle"
  | "intro"
  | "buy_quotes"
  | "prompt_injection"
  | "open_challenge_1"
  | "critics_verify"
  | "refuted_saved"
  | "patched_cleared"
  | "explorer_recap";

export interface DemoStateSnapshot {
  mode: DemoRunMode;
  stage: DemoStageId;
  isRunningDemo: boolean;
  vaultBalanceUsdc: string;
  dailySpentUsdc: string;
  activeChallengeId: number | null;
  challengeDeadlineMs: number | null;
  contracts: {
    budgetVault: string;
    challengeMarket: string;
    usdc: string;
  };
  events: DemoTimelineEvent[];
  /** Cac truong duoi day tuy chon: chi co so that khi balanceSource = "chain". */
  releasedCount?: number;
  blockedCount?: number;
  /** "chain" = doc tu chain; "simulated" = so gia (mock); "unavailable" = live nhung khong doc duoc chain. */
  balanceSource?: "chain" | "simulated" | "unavailable";
  /** chainId cua mang dang noi (chi co khi doc duoc chain). */
  chainId?: number;
  /** Han muc dang hieu luc tren chain (doc tu BudgetVault); chi co khi balanceSource = "chain". */
  perTxCapUsdc?: string;
  dailyCapUsdc?: string;
}
