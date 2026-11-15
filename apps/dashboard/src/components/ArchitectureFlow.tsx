import type { DashboardEvent, DemoStageId } from "../types.ts";

interface Props {
  stage: DemoStageId;
  latestEvent?: DashboardEvent;
}

type NodeStatus = "idle" | "active" | "blocked" | "warning" | "success";

export function ArchitectureFlow({ stage, latestEvent }: Props) {
  const getStatus = (node: string): NodeStatus => {
    if (stage === "idle") return "idle";

    if (node === "user") {
      return stage === "intro" ? "active" : "idle";
    }
    if (node === "vault") {
      if (latestEvent?.eventType === "Blocked" || stage === "prompt_injection") return "blocked";
      if (latestEvent?.eventType === "LargeExecuted" || stage === "explorer_recap") return "success";
      if (latestEvent?.contract === "BudgetVault" || stage === "buy_quotes") return "active";
      return "idle";
    }
    if (node === "agent") {
      if (stage === "intro" || stage === "buy_quotes" || stage === "open_challenge_1") return "active";
      if (stage === "prompt_injection") return "warning";
      return "idle";
    }
    if (node === "apis") {
      if (stage === "buy_quotes") return "active";
      if (stage === "prompt_injection") return "blocked";
      return "idle";
    }
    if (node === "market") {
      if (stage === "open_challenge_1") return "warning";
      if (stage === "refuted_saved") return "blocked";
      if (stage === "patched_cleared" || stage === "explorer_recap") return "success";
      return "idle";
    }
    if (node === "critics") {
      if (stage === "critics_verify") return "active";
      if (stage === "refuted_saved") return "success";
      return "idle";
    }
    if (node === "verifier") {
      if (latestEvent?.contract === "Verifier" || stage === "critics_verify") return "active";
      if (stage === "refuted_saved") return "success";
      return "idle";
    }
    return "idle";
  };

  const renderNode = (key: string, title: string, subtitle: string, tag: string) => {
    const status = getStatus(key);
    return (
      <div className={`arch-node arch-${status}`}>
        <div className="arch-node-tag">{tag}</div>
        <div className="arch-node-title">{title}</div>
        <div className="arch-node-sub">{subtitle}</div>
      </div>
    );
  };

  return (
    <section className="card arch-card">
      <div className="card-header">
        <h2 className="card-title">System Architecture Flow · 7 Components, 2 Protection Layers</h2>
        <span className="arch-legend">
          <span className="dot dot-blue" /> x402 / Release
          <span className="dot dot-red" /> Blocked / Refuted
          <span className="dot dot-amber" /> Open Challenge
          <span className="dot dot-green" /> Cleared / Settled
        </span>
      </div>

      <div className="arch-rows">
        {/* Layer 1 Row */}
        <div className="arch-row">
          {renderNode("user", "User Owner", "Sets policy & caps", "Policy Admin")}
          <div className="arch-arrow">→</div>
          {renderNode("vault", "BudgetVault.sol", "USDC escrow & allowlist", "On-Chain L1")}
          <div className="arch-arrow">→</div>
          {renderNode("agent", "Buyer Agent", "Proposes quotes & spends", "Orchestrator")}
          <div className="arch-arrow">→</div>
          {renderNode("apis", "Paid APIs (x402)", "Vendor A & Vendor B quotes", "$0.002 / req")}
        </div>

        {/* Layer 2 Row */}
        <div className="arch-row arch-row-bottom">
          {renderNode("market", "ChallengeMarket.sol", "Locks bounty & settles", "On-Chain L2")}
          <div className="arch-arrow">↔</div>
          {renderNode("critics", "Critics A & B (x402)", "Hunts counterexamples", "$0.01 / review")}
          <div className="arch-arrow">→</div>
          {renderNode("verifier", "Verifier Sandbox", "Replays 1 input & signs", "Deterministic")}
        </div>
      </div>
    </section>
  );
}
