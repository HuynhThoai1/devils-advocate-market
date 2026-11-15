# Devil's Advocate Market

> **"Trước khi agent của bạn tiêu tiền lớn, nó phải trả tiền cho AI khác thử đánh sập quyết định đó."**

Dự án tham gia **Team1 Vietnam UniHack: Build on Avalanche** (`https://team1vn.xyz/`), kết hợp giữa **Track C (AI Agents & Security)** và **Track D (Agent Economy on x402)**.

---

## 1. Kiến trúc tổng thể (7 thành phần, 2 lớp bảo vệ)

Hệ thống đứng giữa **AI Buyer Agent** và **dòng tiền USDC trên Avalanche Fuji** gồm 2 smart contract và 5 dịch vụ TypeScript:

1. **Lớp 1 — Hạn mức (`contracts/src/BudgetVault.sol`)**: Giữ USDC của người dùng, áp dụng `perTxCap` (`0.25 USDC`), `dailyCap` (`1.00 USDC`), `allowedPayee` whitelist và `paused` kill-switch. Giao dịch vi phạm không revert mà ghi nhận sự kiện `Blocked` công khai trên chain.
2. **Lớp 2 — Phản biện (`contracts/src/ChallengeMarket.sol`)**: Các khoản chi vượt trần phải treo thưởng (`0.20 USDC`) trong cửa sổ 30 giây. Các Critic AI nhận phí kiểm tra qua **x402 (`0.01 USDC`)**, nộp hash phản ví dụ kèm tiền cọc (`0.02 USDC`), và chỉ nhận thưởng khi **Verifier** xác nhận phản ví dụ chạy lại được trong sandbox.
3. **Paid APIs (`services/paid-apis`)**: Endpoint bán báo giá dữ liệu qua x402 (`0.002 USDC/lượt`), trong đó Vendor B cài sẵn lệnh ẩn (prompt injection) để kiểm chứng `BudgetVault` chặn ví lạ.
4. **Critic A & Critic B (`services/critics`)**: Các dịch vụ AI phản biện thu phí qua x402 (`POST /review`). Critic B sử dụng seed cố định để tìm phản ví dụ `{ total: 100, weights: [1, 1, 1] }` làm hàm `split` bị hụt `99.99 != 100`.
5. **Verifier (`services/verifier`)**: Chạy lại đúng một phản ví dụ trong sandbox `node:vm` cô lập và ký ECDSA (`POST /verify`) gắn với `chainId`, địa chỉ contract, `challengeId` và địa chỉ `critic`.
6. **Buyer Agent (`services/buyer-agent`)**: Điều phối luồng mua dữ liệu qua `payWithBudget`, mở phiên phản biện và phát sự kiện real-time qua SSE tới Dashboard.
7. **Dashboard (`apps/dashboard`)**: Giao diện React hiển thị trạng thái 2 lớp bảo vệ, bộ đếm 30s, Sandbox Counterexample Inspector và Nhật ký kiểm toán On-chain theo thời gian thực.

---

## 2. Cấu trúc Monorepo & Phân công 3 lát dọc

```text
unihack/
├── shared/                      # "Giao keo Chu Nhat" dung chung cho ca 3 nguoi
│   ├── abi/                     # ABI chuan cua BudgetVault & ChallengeMarket
│   ├── addresses.json           # Dia chi contract & actor tren Avalanche Fuji
│   ├── types.ts                 # Interface & enum dung chung
│   ├── artifacts-sample/        # artifact-buggy.js, artifact-fixed.js, harness.js
│   └── mocks/                   # payWithBudgetMock() cho Lat 2 & Lat 3 chay doc lap
├── contracts/                   # Smart contracts Solidity + Hardhat tests (Lat 1 & Lat 2)
├── services/
│   ├── paid-apis/               # Lat 1: Paid APIs (x402-express)
│   ├── critics/                 # Lat 2: Critic A & Critic B
│   ├── verifier/                # Lat 2: Verifier Sandbox & Signer
│   └── buyer-agent/             # Lat 3: Buyer Agent + SSE Event Server
├── apps/
│   └── dashboard/               # Lat 3: React Demo Dashboard
└── scripts/
    ├── mock-events.ts           # Lat 3: Script phat su kien gia theo ABI
    └── run-demo.ts              # Lat 3: Kich ban demo 1 lenh
```

| Lát công việc | Thành viên phụ trách | Sở hữu chính |
| :--- | :--- | :--- |
| **1. Lớp hạn mức** | Thành viên 1 | `contracts/src/BudgetVault.sol`, `services/paid-apis`, hàm `payWithBudget` (x402 + `release`) |
| **2. Lớp phản biện** | Thành viên 2 | `contracts/src/ChallengeMarket.sol`, `services/verifier`, `services/critics`, artifact & harness |
| **3. Agent và trình diễn** | Thành viên 3 (Bạn) | `services/buyer-agent`, `apps/dashboard`, `scripts/mock-events.ts`, `scripts/run-demo.ts`, slide & video |

---

## 3. Cài đặt & Chạy thử nhanh (Local / Demo)

### Yêu cầu môi trường
- **Node.js >= 20** và **npm >= 10** (Kiểm tra bằng `node -v` và `npm -v`)
- Ví test có AVAX Fuji & Circle Testnet USDC (`0x5425890298aed601595a70AB815c96711a31Bc65`) khi chạy chế độ `live`

### Bước 1: Cài đặt thư viện & cấu hình biến môi trường
```bash
cp .env.example .env
npm install
```

### Bước 2: Chạy test Smart Contracts (Hardhat)
```bash
npm run contracts:test
```

### Bước 3: Chạy Dashboard & Kịch bản Demo 1 lệnh
Mở các terminal (hoặc dùng standalone replay trực tiếp trên Dashboard):
```bash
# Terminal 1: Khoi dong Buyer Agent (Cong 4005)
npm run dev:agent

# Terminal 2: Khoi dong React Dashboard (Cong 5173)
npm run dev:dashboard

# Terminal 3 (tuy chon): Kich hoat kich ban demo bang 1 lenh
npm run demo
```
*(Nếu muốn test Dashboard độc lập bằng script phát sự kiện giả theo ABI: `npx tsx scripts/mock-events.ts --push`)*

---

## 4. Thông tin triển khai trên Avalanche Fuji (Cập nhật trước 21/11)

- **Network:** Avalanche Fuji Testnet (`chainId: 43113`)
- **USDC Testnet:** `0x5425890298aed601595a70AB815c96711a31Bc65`
- **BudgetVault Address:** *(Cập nhật sau khi deploy)*
- **ChallengeMarket Address:** *(Cập nhật sau khi deploy)*
- **Demo Tx Hashes (Snowtrace):** *(Cập nhật sau buổi chạy thử ngày 20/11)*

---

## 5. Lưu ý nộp bài UniHack
- Khi đẩy lên GitHub, nếu để **Private**, bắt buộc thêm collaborator **`tuantqse90`** theo đúng thể lệ cuộc thi (`https://team1vn.xyz/`).
- Mở toàn bộ link GitHub, Canva/Google Slides và Video demo 2–3 phút trong **cửa sổ ẩn danh** trước khi bấm Submit.
