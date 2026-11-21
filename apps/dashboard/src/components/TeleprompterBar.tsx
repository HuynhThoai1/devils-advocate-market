import { useState } from "react";
import type { DemoStageId } from "../types.ts";

interface Props {
  activeStage: DemoStageId;
}

interface StageCue {
  id: DemoStageId;
  time: string;
  label: string;
  vnScript: string;
}

const STAGES: StageCue[] = [
  {
    id: "intro",
    time: "0:00-0:20",
    label: "1. Pitch & Task",
    vnScript:
      '"AI agent đang bắt đầu tự tiêu tiền. Khi nó sai, không ai kịp ngăn. Chúng tôi bắt nó trả tiền cho AI khác để tìm lỗi của chính nó."',
  },
  {
    id: "buy_quotes",
    time: "0:20-0:45",
    label: "2. x402 Quotes",
    vnScript:
      '"Agent mua dữ liệu báo giá, trả 0.002 USDC mỗi lượt qua x402. Mỗi đồng đều đi qua BudgetVault trên Avalanche Fuji."',
  },
  {
    id: "prompt_injection",
    time: "0:45-1:00",
    label: "3. Blocked Injection",
    vnScript:
      '"Một nguồn dữ liệu cài lệnh ẩn lừa agent chuyển tiền. Contract BudgetVault chặn đứng ngay lập tức vì ví đó không nằm trong allowlist."',
  },
  {
    id: "open_challenge_1",
    time: "1:00-1:20",
    label: "4. Challenge #1 Open",
    vnScript:
      '"Khoản 2 USDC vượt trần, nên agent không được tự trả. Nó phải treo thưởng 0.20 USDC và mở phiên phản biện 60 giây."',
  },
  {
    id: "critics_verify",
    time: "1:20-1:55",
    label: "5. Critics & Verifier",
    vnScript:
      '"Critic A chạy bộ test chẵn và không thấy lỗi. Critic B tìm ra đầu vào total 1, weights [1, 2] làm tổng chia bị hụt, 0.99 thay vì 1. Verifier chạy lại đúng đầu vào đó để xác nhận."',
  },
  {
    id: "refuted_saved",
    time: "1:55-2:10",
    label: "6. Refuted & Saved",
    vnScript:
      '"Contract trả thưởng 0.22 USDC cho Critic B và chặn khoản thanh toán 2 USDC. Mỗi lần thuê Critic tốn 0.01 USDC phí kiểm tra."',
  },
  {
    id: "patched_cleared",
    time: "2:10-2:35",
    label: "7. Patched & Cleared",
    vnScript:
      '"Bên bán giao bản sửa v2. Agent lại thuê cả Critic A và Critic B thử, lần này cả hai đều không tìm ra lỗi. Hết hạn, phiên chuyển Cleared và 2 USDC mới được chuyển cho Vendor A."',
  },
  {
    id: "explorer_recap",
    time: "2:35-3:00",
    label: "8. Fuji Explorer & Close",
    vnScript:
      '"Mọi bước vừa rồi là giao dịch thật trên Avalanche Fuji. Giao dịch chốt nhanh nên phiên phản biện chỉ cần 30 đến 60 giây là khả thi."',
  },
];

export function TeleprompterBar({ activeStage }: Props) {
  const [showNotes, setShowNotes] = useState(false);
  const currentCue = STAGES.find((s) => s.id === activeStage) ?? STAGES[0];

  return (
    <section className="card teleprompter-card">
      <div className="card-header" style={{ marginBottom: showNotes ? 12 : 0 }}>
        <div className="stage-pills">
          {STAGES.map((st) => (
            <div
              key={st.id}
              className={`stage-pill ${st.id === activeStage ? "stage-pill-active" : ""}`}
            >
              <span className="stage-time">{st.time}</span>
              <span>{st.label}</span>
            </div>
          ))}
        </div>
        <button className="btn btn-sm" onClick={() => setShowNotes((v) => !v)}>
          {showNotes ? "Hide VN Speaker Notes" : "Show VN Speaker Notes"}
        </button>
      </div>

      {showNotes && (
        <div className="speaker-note-box">
          <span className="speaker-badge">Speaker Cue ({currentCue.time})</span>
          <span className="speaker-text">{currentCue.vnScript}</span>
        </div>
      )}
    </section>
  );
}
