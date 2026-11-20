import { useState } from "react";
import type { DashboardEvent } from "../types.ts";

interface Props {
  events: DashboardEvent[];
}

const BUGGY_SNIPPET = `// Artifact v1 (Buggy Rounding)
export function split(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) =>
    Math.floor(((total * w) / sum) * 100) / 100
  );
}
// split(100, [1, 1, 1]) => [33.33, 33.33, 33.33] (Sum = 99.99)`;

const FIXED_SNIPPET = `// Artifact v2 (Patched Remainder Compensation)
export function split(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = [];
  let allocated = 0;
  for (let i = 0; i < weights.length; i++) {
    if (i === weights.length - 1) {
      shares.push(Math.round((total - allocated) * 100) / 100);
    } else {
      const s = Math.floor(((total * weights[i]) / sum) * 100) / 100;
      shares.push(s);
      allocated = Math.round((allocated + s) * 100) / 100;
    }
  }
  return shares;
}
// split(100, [1, 1, 1]) => [33.33, 33.33, 33.34] (Sum = 100.00)`;

export function SandboxInspector({ events }: Props) {
  const [codeTab, setCodeTab] = useState<"proof" | "diff">("proof");

  const criticARan = events.some((e) => e.summary.includes("Critic A"));
  const criticBSubmitted = events.some(
    (e) => e.eventType === "Submitted" || e.summary.includes("Critic B")
  );
  const refuted = events.some((e) => e.eventType === "Refuted");
  const cleared = events.some((e) => e.eventType === "Cleared");
  const verifierEvent = [...events].reverse().find((e) => e.eventType === "VerifierResult");
  const counterexampleText = String(
    verifierEvent?.metadata?.input ?? "{ total: 100, weights: [1, 1, 1] }"
  );

  return (
    <div className="inspector-wrap">
      {/* Critic A vs Critic B Duel Cards */}
      <div className="critic-duel-grid">
        <div className={`critic-card ${criticARan ? "critic-done" : ""}`}>
          <div className="critic-head">
            <span>Critic A · Basic Suite</span>
            <span className="critic-fee">$0.01 x402</span>
          </div>
          <div className="critic-body">
            {criticARan ? (
              <span style={{ color: "var(--muted)" }}>
                Tested even inputs <code>[1,1]</code>, <code>[2,3]</code> →{" "}
                <strong>{`{ found: false }`}</strong>
              </span>
            ) : (
              <span style={{ color: "var(--muted)" }}>Waiting for challenge review...</span>
            )}
          </div>
        </div>

        <div className={`critic-card ${refuted ? "critic-winner" : criticBSubmitted ? "critic-done" : ""}`}>
          <div className="critic-head">
            <span>Critic B · Fuzzer (seed=42)</span>
            <span className="critic-fee">
              {refuted ? "WON $0.22 USDC" : "$0.01 x402 + $0.02 Stake"}
            </span>
          </div>
          <div className="critic-body">
            {criticBSubmitted ? (
              <span style={{ color: refuted ? "var(--green)" : "var(--amber)" }}>
                Found <code>{counterexampleText}</code> →{" "}
                <strong>{refuted ? "Refuted & Rewarded!" : "Submitted witnessHash"}</strong>
              </span>
            ) : (
              <span style={{ color: "var(--muted)" }}>Waiting for challenge review...</span>
            )}
          </div>
        </div>
      </div>

      {/* Tab Header: Verifier Proof vs Code Diff */}
      <div className="inspector-tabs">
        <button
          className={`tab-btn ${codeTab === "proof" ? "tab-active" : ""}`}
          onClick={() => setCodeTab("proof")}
        >
          Verifier Sandbox Proof
        </button>
        <button
          className={`tab-btn ${codeTab === "diff" ? "tab-active" : ""}`}
          onClick={() => setCodeTab("diff")}
        >
          Artifact v1 (Buggy) vs v2 (Patched)
        </button>
      </div>

      {codeTab === "proof" ? (
        <div className="sandbox-box">
          {verifierEvent ? (
            <>
              <div style={{ color: "#f472b6", fontWeight: 700, marginBottom: 4 }}>
                Deterministic Verifier Result ({String(verifierEvent.metadata?.verdict ?? "VERIFIED")}):
              </div>
              <div>Input: {String(verifierEvent.metadata?.input ?? "{ total: 100, weights: [1, 1, 1] }")}</div>
              <div>Output: {String(verifierEvent.metadata?.output ?? "[33.33, 33.33, 33.33]")}</div>
              <div style={{ color: "var(--red)", fontWeight: 700 }}>
                Invariant Check (sum == total): {String(verifierEvent.metadata?.sum ?? "99.99 != 100.00")}
              </div>
              {cleared && (
                <div style={{ color: "var(--green)", fontWeight: 700, marginTop: 6 }}>
                  Round #2 (Patched v2): split(100, [1, 1, 1]) → [33.33, 33.33, 33.34] → Sum 100.00 == 100.00 (CLEARED)
                </div>
              )}
            </>
          ) : (
            <div style={{ color: "var(--muted)" }}>
              No counterexample verified yet. Click <strong>Run Full Demo</strong> to watch Critics &amp; Verifier execute.
            </div>
          )}
        </div>
      ) : (
        <div className="diff-grid">
          <pre className="sandbox-box diff-bad">{BUGGY_SNIPPET}</pre>
          <pre className="sandbox-box diff-good">{FIXED_SNIPPET}</pre>
        </div>
      )}
    </div>
  );
}
