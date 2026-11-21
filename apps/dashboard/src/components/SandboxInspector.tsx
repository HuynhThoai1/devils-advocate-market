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
}`;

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
}`;

export function SandboxInspector({ events }: Props) {
  const [codeTab, setCodeTab] = useState<"proof" | "diff">("proof");

  const simulatedTag = (e?: DashboardEvent) => (e?.metadata?.simulated ? " (simulated)" : "");
  // Moi Critic co the co su kien o vong 1 (ban loi) va vong 2 (ban sua); thieu `round` thi coi la vong 1.
  const criticEvent = (critic: "A" | "B", round: number) =>
    events.find((e) => e.metadata?.critic === critic && Number(e.metadata?.round ?? 1) === round);
  const criticAEvent = criticEvent("A", 1);
  const criticBEvent = events.find((e) => e.eventType === "Submitted");
  const criticAPatched = criticEvent("A", 2);
  const criticBPatched = criticEvent("B", 2);
  const roundLine = (e?: DashboardEvent) =>
    e
      ? `{ found: ${String(e.metadata?.found ?? false)} } after ${String(e.metadata?.attempts ?? "?")} candidates${simulatedTag(e)}`
      : "";
  const criticARan = Boolean(criticAEvent);
  const criticBSubmitted = Boolean(criticBEvent);
  const refuted = events.some((e) => e.eventType === "Refuted");
  const clearedEvent = events.find((e) => e.eventType === "Cleared");
  const verifierEvent = [...events].reverse().find((e) => e.eventType === "VerifierResult");

  // Phan vi du that Critic B tim ra (tu phan hoi /review: witness), dinh dang { total: n, weights: [..] }.
  const witness = criticBEvent?.metadata?.witness as { total: number; weights: number[] } | undefined;
  const counterexampleText = witness
    ? `{ total: ${witness.total}, weights: [${witness.weights.join(", ")}] }`
    : String(verifierEvent?.metadata?.input ?? "");

  return (
    <div className="inspector-wrap">
      {/* Critic A vs Critic B Duel Cards */}
      <div className="critic-duel-grid">
        <div className={`critic-card ${criticARan ? "critic-done" : ""}`}>
          <div className="critic-head">
            <span>Critic A · Basic Suite</span>
            <span className="critic-fee">$0.01 review fee</span>
          </div>
          <div className="critic-body">
            {criticARan ? (
              <span style={{ color: "var(--muted)" }}>
                <strong>{`{ found: ${String(criticAEvent?.metadata?.found ?? false)} }`}</strong>
                {criticAEvent?.metadata?.notes ? ` — ${String(criticAEvent.metadata.notes)}` : ""}
                {simulatedTag(criticAEvent)}
                {criticAPatched && (
                  <div style={{ marginTop: 4 }}>
                    <strong>Round #2 (patched v2):</strong> {roundLine(criticAPatched)}
                  </div>
                )}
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
              {refuted ? "WON $0.22 USDC" : "$0.01 fee + $0.02 Stake"}
            </span>
          </div>
          <div className="critic-body">
            {criticBSubmitted ? (
              <span style={{ color: refuted ? "var(--green)" : "var(--amber)" }}>
                Found <code>{counterexampleText}</code>
                {simulatedTag(criticBEvent)} →{" "}
                <strong>{refuted ? "Refuted & Rewarded!" : "Submitted witnessHash"}</strong>
                {criticBPatched && (
                  <div style={{ marginTop: 4, color: "var(--muted)" }}>
                    <strong>Round #2 (patched v2):</strong> {roundLine(criticBPatched)}
                  </div>
                )}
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
              <div>Input: {String(verifierEvent.metadata?.input ?? "n/a")}</div>
              <div>Output: {String(verifierEvent.metadata?.output ?? "n/a")}</div>
              <div style={{ color: "var(--red)", fontWeight: 700 }}>
                Invariant Check (sum == total): {String(verifierEvent.metadata?.sum ?? "n/a")}
                {simulatedTag(verifierEvent)}
              </div>
              {(criticAPatched || criticBPatched || clearedEvent) && (
                <div style={{ color: "var(--green)", fontWeight: 700, marginTop: 6 }}>
                  Round #2 (Patched v2):
                  {criticAPatched && <div>Critic A {roundLine(criticAPatched)}</div>}
                  {criticBPatched && <div>Critic B {roundLine(criticBPatched)}</div>}
                  {clearedEvent && (
                    <div>
                      Challenge #{clearedEvent.challengeId} CLEARED on-chain — window expired with no valid counterexample
                      submitted.
                    </div>
                  )}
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
