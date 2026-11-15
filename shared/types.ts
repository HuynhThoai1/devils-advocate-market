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
  [BlockedReason.NONE]: "Khong co loi",
  [BlockedReason.PAUSED]: "Vault dang tam dung (Emergency Pause)",
  [BlockedReason.PAYEE_NOT_ALLOWED]: "Dia chi nhan khong nam trong Allowlist",
  [BlockedReason.EXCEEDS_PER_TX_CAP]: "Vuot han muc toi da moi giao dich (perTxCap)",
  [BlockedReason.EXCEEDS_DAILY_CAP]: "Vuot han muc chi tieu trong ngay (dailyCap)",
  [BlockedReason.UNAUTHORIZED_AGENT]: "Nguoi goi khong phai Buyer Agent duoc uy quyen",
};

export enum ChallengeStatus {
  Open = 0,
  Refuted = 1,
  Cleared = 2,
}

export const CHALLENGE_STATUS_LABELS: Record<ChallengeStatus, string> = {
  [ChallengeStatus.Open]: "Open (Dang phan bien)",
  [ChallengeStatus.Refuted]: "Refuted (Da tim ra loi - Chan chi)",
  [ChallengeStatus.Cleared]: "Cleared (Khong ai bac duoc - Cho qua)",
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
