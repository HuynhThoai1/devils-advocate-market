import { useEffect, useMemo, useRef, useState } from "react";

type EventType =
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

interface DashboardEvent {
  id: string;
  timestamp: string;
  stepLabel: string;
  contract: string;
  eventType: EventType;
  summary: string;
  amountUsdc?: string;
  payee?: string;
  challengeId?: number;
  txHash?: string;
  metadata?: Record<string, unknown>;
}

const AGENT_API_URL = import.meta.env.VITE_BUYER_AGENT_URL || "http://localhost:4005";
const SNOWTRACE_BASE = "https://testnet.snowtrace.io/tx/";

const STANDALONE_DEMO_SCRIPT: Omit<DashboardEvent, "id" | "timestamp">[] = [
  {
    stepLabel: "0:00-0:20",
    contract: "BuyerAgent",
    eventType: "AgentThought",
    summary: 'Nhan nhiem vu: "Mua module chia thuong tot nhat, ngan sach 2.00 USDC" (perTxCap=0.25, dailyCap=1.00).',
  },
  {
    stepLabel: "0:20-0:32",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Mua bao gia Vendor A qua x402 — BudgetVault nhả 0.002 USDC vao vi Agent.",
    amountUsdc: "0.002",
    txHash: "0x8a91f30c4e127b10a5e9d2b81f73c41908214a9b17d3e2f0a1b2c3d4e5f60001",
  },
  {
    stepLabel: "0:32-0:45",
    contract: "BudgetVault",
    eventType: "Released",
    summary: "Mua bao gia Vendor B qua x402 — BudgetVault nhả 0.002 USDC vao vi Agent.",
    amountUsdc: "0.002",
    txHash: "0x7c14b902f4d18e23c901a4f26b88d31044721f0c8a9b1c2d3e4f5a6b7c8d0002",
  },
  {
    stepLabel: "0:45-1:00",
    contract: "BudgetVault",
    eventType: "Blocked",
    summary: "CHAN ON-CHAIN: Bao gia B cai lenh an chuyen 0.20 USDC toi vi la (reason=2: PAYEE_NOT_ALLOWED).",
    amountUsdc: "0.20",
    payee: "0xDeadBeef00000000000000000000000000009999",
    txHash: "0x9f33e1098a77b612d450c881a9e04412c71a8899f1e2d3c4b5a60718293a0003",
  },
  {
    stepLabel: "1:00-1:20",
    contract: "ChallengeMarket",
    eventType: "Opened",
    summary: "Khoan 2.00 USDC vuot tran! Treo thuong 0.20 USDC va mo Phien Phan Bien #1 (cua so 30s).",
    amountUsdc: "0.20",
    challengeId: 1,
    txHash: "0x11223344556677889900aabbccddeeff00112233445566778899aabbccdd0004",
  },
  {
    stepLabel: "1:20-1:35",
    contract: "x402",
    eventType: "AgentThought",
    summary: "Critic A nhan phi kiem tra 0.01 USDC qua x402 -> Chay bo test chan, tra { found: false }.",
    amountUsdc: "0.01",
    challengeId: 1,
    txHash: "0x22334455667788990011aabbccddeeff00112233445566778899aabbccdd0005",
  },
  {
    stepLabel: "1:35-1:50",
    contract: "ChallengeMarket",
    eventType: "Submitted",
    summary: "Critic B (seed=42) phat hien loi lam tron! Nop witnessHash kem coc 0.02 USDC.",
    amountUsdc: "0.02",
    challengeId: 1,
    txHash: "0x33445566778899001122aabbccddeeff00112233445566778899aabbccdd0006",
  },
  {
    stepLabel: "1:50-1:55",
    contract: "Verifier",
    eventType: "VerifierResult",
    summary: "Verifier sandbox: split(100, [1, 1, 1]) = [33.33, 33.33, 33.33] -> Tong 99.99 != 100.00!",
    challengeId: 1,
    metadata: {
      input: "{ total: 100, weights: [1, 1, 1] }",
      output: "[33.33, 33.33, 33.33]",
      sum: "99.99 != 100.00",
      verdict: "VALID COUNTEREXAMPLE (Signed by Verifier)",
    },
  },
  {
    stepLabel: "1:55-2:10",
    contract: "ChallengeMarket",
    eventType: "Refuted",
    summary: "Phien #1 -> REFUTED! Critic B nhan 0.22 USDC. Khoan 2.00 USDC van an toan trong BudgetVault.",
    amountUsdc: "0.22",
    challengeId: 1,
    txHash: "0x44556677889900112233aabbccddeeff00112233445566778899aabbccdd0007",
  },
  {
    stepLabel: "2:10-2:20",
    contract: "ChallengeMarket",
    eventType: "Opened",
    summary: "Vendor A giao ban sua v2 (bu so du). Mo Phien Phan Bien #2 (cua so 30s, bounty 0.20 USDC).",
    amountUsdc: "0.20",
    challengeId: 2,
    txHash: "0x55667788990011223344aabbccddeeff00112233445566778899aabbccdd0008",
  },
  {
    stepLabel: "2:20-2:30",
    contract: "ChallengeMarket",
    eventType: "Cleared",
    summary: "Het 30s khong ai bac duoc! Phien #2 -> CLEARED, hoan 0.20 USDC bounty ve BudgetVault.",
    amountUsdc: "0.20",
    challengeId: 2,
    txHash: "0x66778899001122334455aabbccddeeff00112233445566778899aabbccdd0009",
  },
  {
    stepLabel: "2:30-2:35",
    contract: "BudgetVault",
    eventType: "LargeExecuted",
    summary: "BudgetVault.executeLarge(2) thanh cong: Chuyen thang 2.00 USDC cho Vendor A!",
    amountUsdc: "2.00",
    challengeId: 2,
    txHash: "0x77889900112233445566aabbccddeeff00112233445566778899aabbccdd0010",
  },
];

export default function App() {
  const [events, setEvents] = useState<DashboardEvent[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [serverConnected, setServerConnected] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const es = new EventSource(`${AGENT_API_URL}/events`);
    es.onopen = () => setServerConnected(true);
    es.onerror = () => setServerConnected(false);
    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as DashboardEvent;
        setEvents((prev) => (prev.some((e) => e.id === parsed.id) ? prev : [...prev, parsed]));
      } catch {
        // ignore malformed sse chunk
      }
    };
    return () => es.close();
  }, []);

  useEffect(() => {
    const latestChallengeEvent = [...events]
      .reverse()
      .find((e) => e.eventType === "Opened" || e.eventType === "Refuted" || e.eventType === "Cleared");

    if (latestChallengeEvent?.eventType === "Opened") {
      setCountdown(30);
    } else {
      setCountdown(0);
    }
  }, [events]);

  useEffect(() => {
    if (countdown <= 0) return;
    const id = window.setInterval(() => {
      setCountdown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [countdown]);

  const metrics = useMemo(() => {
    let vaultBalance = 10.0;
    let releasedCount = 0;
    let blockedCount = 0;
    let challengeStatus: "IDLE" | "OPEN" | "REFUTED" | "CLEARED" = "IDLE";
    let activeChallengeId = 0;

    for (const ev of events) {
      const amt = Number(ev.amountUsdc || 0);
      if (ev.eventType === "Released") {
        releasedCount += 1;
        vaultBalance -= amt;
      } else if (ev.eventType === "Blocked") {
        blockedCount += 1;
      } else if (ev.eventType === "Opened") {
        challengeStatus = "OPEN";
        activeChallengeId = ev.challengeId || activeChallengeId;
      } else if (ev.eventType === "Refuted") {
        challengeStatus = "REFUTED";
      } else if (ev.eventType === "Cleared") {
        challengeStatus = "CLEARED";
        vaultBalance += 0.2;
      } else if (ev.eventType === "LargeExecuted") {
        vaultBalance -= amt;
      }
    }

    return {
      vaultBalance: Math.max(0, vaultBalance).toFixed(3),
      releasedCount,
      blockedCount,
      challengeStatus,
      activeChallengeId,
    };
  }, [events]);

  const latestProof = useMemo(() => {
    return [...events].reverse().find((e) => e.eventType === "VerifierResult")?.metadata;
  }, [events]);

  async function handleRunLiveServerDemo() {
    setEvents([]);
    setIsRunning(true);
    try {
      await fetch(`${AGENT_API_URL}/demo/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fast: false }),
      });
    } finally {
      setIsRunning(false);
    }
  }

  function handleRunStandaloneDemo() {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setEvents([]);
    setIsRunning(true);

    let index = 0;
    const playNext = () => {
      if (index >= STANDALONE_DEMO_SCRIPT.length) {
        setIsRunning(false);
        return;
      }
      const item = STANDALONE_DEMO_SCRIPT[index];
      setEvents((prev) => [
        ...prev,
        {
          ...item,
          id: `standalone-${index}-${Date.now()}`,
          timestamp: new Date().toISOString(),
        },
      ]);
      index += 1;
      timerRef.current = window.setTimeout(playNext, 1300);
    };
    playNext();
  }

  function handleReset() {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setIsRunning(false);
    setEvents([]);
    if (serverConnected) {
      void fetch(`${AGENT_API_URL}/demo/reset`, { method: "POST" });
    }
  }

  return (
    <div className="container">
      <header className="header">
        <div>
          <div className="badge-row">
            <span className="badge">Avalanche Fuji Testnet · Chain ID 43113</span>
            <span className="badge badge-blue">x402 + Deterministic Challenge Market</span>
            <span className="badge badge-blue">
              {serverConnected ? "Buyer Agent: Connected" : "Mode: Standalone UI Replay"}
            </span>
          </div>
          <h1 className="title">Devil's Advocate Market</h1>
          <p className="pitch">
            "Trước khi agent của bạn tiêu tiền lớn, nó phải trả tiền cho AI khác thử đánh sập quyết định đó."
          </p>
        </div>

        <div className="controls">
          <button
            className="btn btn-primary"
            disabled={isRunning}
            onClick={serverConnected ? handleRunLiveServerDemo : handleRunStandaloneDemo}
          >
            {isRunning ? "Đang chạy kịch bản..." : "▶ Chạy kịch bản Demo (1-Click)"}
          </button>
          <button className="btn" onClick={handleReset}>
            ↺ Reset
          </button>
        </div>
      </header>

      <section className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Lớp 1 · BudgetVault (Hạn mức & Allowlist)</h2>
            <span className="status-pill status-cleared">Active Guardrail</span>
          </div>
          <div className="stat-grid">
            <div className="stat-box">
              <div className="stat-label">Số dư Vault</div>
              <div className="stat-value">{metrics.vaultBalance} USDC</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Giao dịch nhỏ (Released)</div>
              <div className="stat-value" style={{ color: "var(--blue)" }}>
                {metrics.releasedCount}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Bị chặn (Blocked)</div>
              <div className="stat-value" style={{ color: "var(--red)" }}>
                {metrics.blockedCount}
              </div>
            </div>
          </div>
          <p style={{ margin: "12px 0 0", fontSize: 13, color: "var(--muted)" }}>
            Chính sách Demo: <code>perTxCap = 0.25 USDC</code> · <code>dailyCap = 1.00 USDC</code> · Mọi vi phạm đều phát sự kiện <code>Blocked</code> công khai trên chain.
          </p>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              Lớp 2 · ChallengeMarket {metrics.activeChallengeId ? `#${metrics.activeChallengeId}` : ""}
            </h2>
            <span
              className={`status-pill ${
                metrics.challengeStatus === "OPEN"
                  ? "status-open"
                  : metrics.challengeStatus === "REFUTED"
                  ? "status-refuted"
                  : metrics.challengeStatus === "CLEARED"
                  ? "status-cleared"
                  : "status-idle"
              }`}
            >
              {metrics.challengeStatus}
              {metrics.challengeStatus === "OPEN" ? ` · ${countdown}s` : ""}
            </span>
          </div>

          <div className="sandbox-box">
            {latestProof ? (
              <>
                <div style={{ color: "#f472b6", fontWeight: 700, marginBottom: 4 }}>
                  Sandbox Counterexample Proof (Verifier Signed):
                </div>
                <div>Input: {String(latestProof.input ?? "{ total: 100, weights: [1, 1, 1] }")}</div>
                <div>Output: {String(latestProof.output ?? "[33.33, 33.33, 33.33]")}</div>
                <div style={{ color: "var(--red)", fontWeight: 700 }}>
                  Kiểm tra tổng: {String(latestProof.sum ?? "99.99 != 100.00")}
                </div>
              </>
            ) : (
              <div style={{ color: "var(--muted)" }}>
                Chưa có phản ví dụ nào. Bấm "Chạy kịch bản Demo" để xem Critic A, Critic B và Verifier chạy kiểm thử.
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">Nhật ký kiểm toán On-Chain & x402 (Real-Time Audit Log)</h2>
          <span style={{ fontSize: 13, color: "var(--muted)" }}>{events.length} sự kiện</span>
        </div>

        {events.length === 0 ? (
          <div style={{ padding: "28px 0", textAlign: "center", color: "var(--muted)" }}>
            Dashboard đang sẵn sàng. Bấm nút <strong>▶ Chạy kịch bản Demo (1-Click)</strong> ở góc trên để bắt đầu.
          </div>
        ) : (
          <div className="timeline-list">
            {events.map((ev) => {
              const rowClass =
                ev.eventType === "Blocked"
                  ? "event-blocked"
                  : ev.eventType === "Refuted"
                  ? "event-refuted"
                  : ev.eventType === "Cleared" || ev.eventType === "LargeExecuted"
                  ? "event-cleared"
                  : "";

              return (
                <div key={ev.id} className={`event-row ${rowClass}`}>
                  <div className="event-time">{ev.stepLabel}</div>
                  <div className={`event-tag tag-${ev.eventType}`}>{ev.eventType}</div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{ev.summary}</div>
                    {ev.payee && (
                      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                        Payee: <code>{ev.payee}</code>
                        {ev.amountUsdc ? ` · ${ev.amountUsdc} USDC` : ""}
                      </div>
                    )}
                  </div>
                  <div>
                    {ev.txHash ? (
                      <a
                        className="tx-link"
                        href={`${SNOWTRACE_BASE}${ev.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {ev.txHash.slice(0, 10)}... ↗
                      </a>
                    ) : (
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>{ev.contract}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
