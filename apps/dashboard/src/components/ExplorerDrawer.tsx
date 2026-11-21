import { useState } from "react";
import type { DashboardEvent } from "../types.ts";

interface Props {
  events: DashboardEvent[];
  contracts: {
    budgetVault: string;
    challengeMarket: string;
    usdc: string;
  };
  /** chainId Buyer Agent dang noi; chi 43113 (Fuji) moi co Snowtrace. */
  chainId?: number;
}

const SNOWTRACE_BASE = "https://testnet.snowtrace.io";

export function ExplorerDrawer({ events, contracts, chainId }: Props) {
  const isFuji = chainId === 43113;
  const [copied, setCopied] = useState(false);

  const txEvents = events.filter((e) => Boolean(e.txHash));

  function buildMarkdownTable(): string {
    const rows = txEvents.map(
      (e) =>
        `| ${e.stepLabel} | \`${e.contract}\` | \`${e.eventType}\` | ${e.amountUsdc ? `${e.amountUsdc} USDC` : "-"} | ${isFuji ? `[${e.txHash?.slice(0, 12)}...](${SNOWTRACE_BASE}/tx/${e.txHash})` : `\`${e.txHash?.slice(0, 12)}...\``} |`
    );

    return [
      isFuji ? "### Avalanche Fuji Deployment & Demo Transactions" : `### Demo Transactions (chainId ${chainId ?? "n/a"}, no public explorer)`,
      "",
      `- **BudgetVault:** \`${contracts.budgetVault}\``,
      `- **ChallengeMarket:** \`${contracts.challengeMarket}\``,
      `- **USDC${isFuji ? " (Fuji)" : ""}:** \`${contracts.usdc}\``,
      "",
      "| Timeline | Component | Event | Amount | Snowtrace Tx |",
      "| :--- | :--- | :--- | :--- | :--- |",
      ...(rows.length > 0 ? rows : ["| - | - | No transactions recorded yet | - | - |"]),
    ].join("\n");
  }

  async function handleCopyMarkdown() {
    await navigator.clipboard.writeText(buildMarkdownTable());
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section className="card" style={{ marginTop: 20 }}>
      <div className="card-header">
        <div>
          <h2 className="card-title">
            {isFuji ? "Avalanche Fuji Explorer & Submission Export" : "Contracts & Transactions Export"}
          </h2>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
            BudgetVault: <code>{contracts.budgetVault}</code> · ChallengeMarket:{" "}
            <code>{contracts.challengeMarket}</code>
          </div>
        </div>
        <button className="btn btn-sm" onClick={handleCopyMarkdown}>
          {copied ? "Copied Markdown!" : "Copy Markdown Tx Table for README"}
        </button>
      </div>

      <div className="explorer-chips">
        {isFuji && (
          <>
        <a
          className="explorer-chip"
          href={`${SNOWTRACE_BASE}/address/${contracts.usdc}`}
          target="_blank"
          rel="noreferrer"
        >
          USDC Fuji ↗
        </a>
        <a
          className="explorer-chip"
          href={`${SNOWTRACE_BASE}/address/${contracts.budgetVault}`}
          target="_blank"
          rel="noreferrer"
        >
          BudgetVault Contract ↗
        </a>
        <a
          className="explorer-chip"
          href={`${SNOWTRACE_BASE}/address/${contracts.challengeMarket}`}
          target="_blank"
          rel="noreferrer"
        >
          ChallengeMarket Contract ↗
        </a>
          </>
        )}
        <span className="explorer-chip-muted">{txEvents.length} recorded transactions</span>
      </div>
    </section>
  );
}
