export type EventType =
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

export interface DashboardEvent {
  id: string;
  timestamp: string;
  stepLabel: string;
  stageId?: DemoStageId;
  contract: "BudgetVault" | "ChallengeMarket" | "x402" | "BuyerAgent" | "Verifier" | string;
  eventType: EventType;
  summary: string;
  amountUsdc?: string;
  payee?: string;
  challengeId?: number;
  reasonCode?: number;
  txHash?: string;
  metadata?: Record<string, unknown>;
}

/** Phan Dashboard dung tu GET /state cua Buyer Agent (cac truong chain chi co khi balanceSource = "chain"). */
export interface DashboardState {
  vaultBalanceUsdc: string;
  releasedCount?: number;
  blockedCount?: number;
  balanceSource?: "chain" | "simulated" | "unavailable";
  chainId?: number;
  perTxCapUsdc?: string;
  dailyCapUsdc?: string;
}
