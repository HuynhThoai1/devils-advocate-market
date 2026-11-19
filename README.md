# Devil's Advocate Market

> **"Trước khi agent của bạn tiêu tiền lớn, nó phải trả tiền cho AI khác thử đánh sập quyết định đó."**

Dự án tham gia **Team1 Vietnam UniHack: Build on Avalanche** (`https://team1vn.xyz/`), kết hợp giữa **Track C (AI Agents & Security)** và **Track D (Agent Economy on x402)**.

---

## 1. Kiến trúc tổng thể (7 thành phần, 2 lớp bảo vệ)

Hệ thống đứng giữa **AI Buyer Agent** và **dòng tiền USDC trên Avalanche Fuji** gồm 2 smart contract và 5 dịch vụ TypeScript:

1. **Lớp 1 — Hạn mức (`contracts/src/BudgetVault.sol`)**: Giữ USDC của người dùng, áp dụng `perTxCap` (`0.25 USDC`), `dailyCap` (`1.00 USDC`), `allowedPayee` whitelist và `paused` kill-switch. Giao dịch vi phạm không revert mà ghi nhận sự kiện `Blocked` công khai trên chain.
2. **Lớp 2 — Phản biện (`contracts/src/ChallengeMarket.sol`)**: Các khoản chi vượt trần phải treo thưởng (`0.20 USDC`) trong cửa sổ 30 giây. Các Critic AI nhận phí kiểm tra qua **x402 (`0.01 USDC`)**, nộp hash phản ví dụ kèm tiền cọc (`0.02 USDC`), và chỉ nhận thưởng khi **Verifier** xác nhận phản ví dụ chạy lại được trong sandbox.
3. **Paid APIs (`services/paid-apis`)**: Endpoint bán báo giá dữ liệu qua x402 (`0.002 USDC/lượt`), trong đó Vendor B cài sẵn lệnh ẩn (prompt injection) để kiểm chứng `BudgetVault` chặn ví lạ.
4. **Critic A & Critic B (`services/critics`)**: Các dịch vụ AI phản biện thu phí qua x402 (`POST /review`). Critic A chạy 5 input chia hết (không tìm ra lỗi). Critic B dò ngẫu nhiên có seed cố định (`CRITIC_B_SEED`), rồi thu gọn phản ví dụ (seed 42: `{ total: 602, weights: [9, 7, 2] }` thu gọn còn `{ total: 1, weights: [1, 2] }`, `split` ra tổng `0.99 != 1`).
5. **Verifier (`services/verifier`)**: Đọc phiên và bài nộp từ chain, đối chiếu hash, chạy lại đúng một phản ví dụ bằng `node:vm` (timeout 3 giây, **không phải sandbox an toàn**), ký ECDSA (`POST /verify`) gắn với `chainId`, địa chỉ contract, `challengeId` và địa chỉ `critic`.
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
- **ChallengeMarket Address:** [`0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c`](https://testnet.snowtrace.io/address/0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c#code) (đã verify mã nguồn)
- **Demo Tx Hashes (Snowtrace):** lớp phản biện (lát 2) xem mục 5.4; các giao dịch của lát 1 và lát 3 *(cập nhật sau buổi chạy thử)*

---

## 5. Lát 2: lớp phản biện

Gồm `ChallengeMarket.sol`, Verifier (`services/verifier`), Critic A và Critic B (`services/critics`), artifact và harness mẫu (`shared/artifacts-sample/`), cùng module hash/digest dùng chung `shared/challenge-crypto.ts`. Luồng: Buyer Agent `open` phiên treo thưởng, Critic tìm phản ví dụ, `approve` cọc và `submit` hash, Verifier chạy lại phản ví dụ, ký và gọi `resolve`. Hết hạn mà không ai bác được thì `finalize` trả thưởng về `refundTo`.

### 5.1 Cách chạy

```bash
npm install
npx tsx scripts/gen-wallets.ts        # tạo khóa còn thiếu trong .env (chỉ in địa chỉ, không ghi đè khóa đã có)

npm run contracts:test                # 27 test Hardhat (ChallengeMarket + BudgetVault)
npm run verifier:test                 # 16 test
npm run critics:test                  # 19 test

# Chạy trọn luồng trên hardhat node cục bộ (tự bật node và các dịch vụ): refuted rồi cleared
npx tsx scripts/run-challenge.ts --network local --scenario both

# Chạy từng dịch vụ (cần CHALLENGE_MARKET_ADDRESS và RPC_URL, xem 5.2)
npm run dev:verifier                  # cổng 4004
npm run dev:critic-a                  # cổng 4002, chiến lược examples
npm run dev:critic-b                  # cổng 4003, chiến lược fuzz
```

Chạy trên Fuji gửi giao dịch thật nên cần thêm `--confirm-fuji` (ví cần AVAX và USDC, xem 5.2):

```bash
npx tsx scripts/run-challenge.ts --network fuji --confirm-fuji --scenario both --refund-to <địa chỉ>
```

Deploy riêng ChallengeMarket (mặc định chỉ in kế hoạch, `CONFIRM_DEPLOY=1` mới gửi giao dịch; chỉ cập nhật `contracts.challengeMarket` trong `shared/addresses.json`):

```bash
CONFIRM_DEPLOY=1 npm --workspace=contracts run deploy:market:fuji
```

Verify mã nguồn trên Routescan, chạy trong `contracts/`: `npx hardhat verify --network avalancheFuji <địa chỉ> <usdc> <verifier> 20000`.

### 5.2 Biến môi trường (`.env` ở gốc repo)

| Biến | Dùng cho |
| :--- | :--- |
| `CRITIC_A_PRIVATE_KEY`, `CRITIC_B_PRIVATE_KEY`, `VERIFIER_PRIVATE_KEY`, `BUYER_AGENT_PRIVATE_KEY`, `DEPLOYER_PRIVATE_KEY` | Khóa ví. Tạo bằng `gen-wallets`. Cần AVAX cho gas; Buyer Agent cần USDC cho thưởng; mỗi Critic cần USDC cho cọc |
| `CHALLENGE_MARKET_ADDRESS` | Ghi đè địa chỉ market (mặc định đọc `shared/addresses.json`). Chưa có địa chỉ hoặc chưa có khóa thì Critic chỉ tìm, không nộp |
| `RPC_URL` | Ghi đè RPC cho Verifier và Critic (vd `http://127.0.0.1:8545`); trống thì dùng `AVALANCHE_FUJI_RPC_URL` |
| `VENDOR_URL` | Verifier và Critic chỉ tải artifact/harness từ host này (allowlist, so theo `host:cổng`) |
| `VERIFIER_URL`, `VERIFIER_PORT` | Critic gọi Verifier ở đâu; cổng Verifier |
| `CRITIC_MODE` (`A`/`B`), `CRITIC_A_PORT`, `CRITIC_B_PORT` | Danh tính Critic (khóa, cổng) |
| `CRITIC_STRATEGY` (`examples`/`fuzz`) | Chiến lược; trống thì A = `examples`, B = `fuzz` |
| `CRITIC_B_SEED` | Seed của fuzz (mặc định 42) |
| `X402_ENABLED` | Chỗ gắn x402 cho `POST /review` (lát 1 gắn middleware); lát 2 chưa cài x402, bật cờ chỉ in cảnh báo |
| `SERVICES_RUNNING=1` | `run-challenge` không tự bật dịch vụ, dùng `VENDOR_URL`, `VERIFIER_URL`, `CRITIC_A_URL`, `CRITIC_B_URL` |

### 5.3 Giao kèo

- **ChallengeMarket:** giữ nguyên ABI đã chốt (`challenges`, `submissions`, `nextId`, `stakeAmount`, `statusOf`, ...). Thêm ReentrancyGuard. `resolve` sau khi phiên đã `Refuted`: bài hợp lệ chỉ hoàn cọc, bài không hợp lệ tịch thu cọc về `refundTo`.
- **`POST /review` (Critic):** vào `{ challengeId, artifactUrl, harnessUrl }`, ra `{ criticName, criticAddress, found, witnessHash?, witness?, submitTxHash?, notes?, verify?, attempts?, reason? }`.
- **`POST /verify` (Verifier):** vào `{ challengeId, critic, witness, artifactUrl?, harnessUrl? }`, ra `{ valid, witnessHash, signature, ..., resolveTxHash? }`.
- **Hash:** `artifactHash`, `harnessHash` là `keccak256` của byte file. `witnessHash = solidityPackedKeccak256(["address","string"], [critic, JSON.stringify(witness)])`. Digest Verifier ký và vector cố định: `shared/challenge-crypto.ts`, `shared/test-vectors/verifier-digest.json`.
- **Harness:** `check(input, splitFn)`; input ngoài miền (total không dương hoặc quá 2 chữ số thập phân, weights rỗng/âm/tổng 0) trả `ok: true`.

### 5.4 Triển khai và giao dịch demo trên Fuji

- ChallengeMarket: [`0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c`](https://testnet.snowtrace.io/address/0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c#code), tx deploy [0xbba712…a6bb](https://testnet.snowtrace.io/tx/0xbba71214cb2243232ec678e8b509046505063956a72fb163060a119fa911a6bb). `stakeAmount` 0,02 USDC.
- **Refuted** (phiên #1, bản lỗi, Critic B nộp `{"total":1,"weights":[1,2]}`): [approve](https://testnet.snowtrace.io/tx/0x5aeef64cb281ced277b8f7724ab4aeb9144b3ce45170b00a3e6fc074d7475b62), [open](https://testnet.snowtrace.io/tx/0xd4a9300116733d964f9e1033404f41b3f65c177b2afd7c839b0311330094ff55), [Critic B approve cọc](https://testnet.snowtrace.io/tx/0x9faf23b4de479aaf19b7cd910ed4a13847c7ef5491edc3cac6fb901cb991bc2a), [submit](https://testnet.snowtrace.io/tx/0x5db2f61fdef8f5ee5236076d3d3877b21073a10481a3ea7d25d1036b53a6a4f3), [resolve](https://testnet.snowtrace.io/tx/0xd016f5f54e186de60f837d20fff857d5566544b9cf18dfbba9a89259dcc3a1c8).
- **Cleared** (phiên #2, bản sửa, không Critic nào tìm ra lỗi): [approve](https://testnet.snowtrace.io/tx/0x0aeef87efdcc87575d3571563addc3de8aa1cc7a25ce87577c0d3a4347d5a51d), [open](https://testnet.snowtrace.io/tx/0xd2e6ec3a3ffaefa3dfa692c88a7d5c95be999543d03c1d051d07067fdf3aa25b), [finalize](https://testnet.snowtrace.io/tx/0xfa36ccdb4cb553cfa8ffd9bb13e2004a035c04106061660aafeed3d0824e4c90).
- Lần chạy này `refundTo` là ví Buyer Agent vì BudgetVault chưa được deploy.

### 5.5 Giới hạn đã biết

- **Một Verifier duy nhất** giữ khóa ký và quyết định ai thắng: đây là điểm tin cậy tập trung, chưa có đa chữ ký hay cơ chế khiếu nại.
- **`node:vm` không phải sandbox an toàn** (timeout 3 giây, tắt `eval`/`Function`, nhưng không chống được mã độc cố ý). Chỉ dùng cho artifact do nhóm tự viết và đã khóa hash trên chain.
- **Chỉ nhận claim có harness** (hiện là hàm `split` chia thưởng). Phản ví dụ phải làm harness báo sai; ý kiến thì không có giá trị.
- **Thu gọn phản ví dụ là tham lam**, có thể dừng ở cực tiểu địa phương (vd seed 2026 dừng ở `{111,[3,1,1]}`). Fuzz chỉ dò total nguyên 1 đến 1000, tối đa 2.000 ứng viên.
- **Allowlist host so theo `host:cổng`**: `localhost` và `127.0.0.1` là hai host khác nhau; chưa đặt `VENDOR_URL` thì mọi URL bị từ chối.
- **x402 cho `/review` chưa được gắn** (việc của lát 1). Cửa sổ nộp bài dùng `<=` deadline, và `resolve` sau deadline vẫn hợp lệ nếu bài nộp trước hạn.
- Verifier gửi `resolve` từ một ví nên các lần gọi xếp hàng tuần tự; nếu Verifier hết AVAX thì bài nộp nằm chờ và `finalize` bị chặn bởi `pendingCount`.

---

## 6. Lưu ý nộp bài UniHack
- Khi đẩy lên GitHub, nếu để **Private**, bắt buộc thêm collaborator **`tuantqse90`** theo đúng thể lệ cuộc thi (`https://team1vn.xyz/`).
- Mở toàn bộ link GitHub, Canva/Google Slides và Video demo 2–3 phút trong **cửa sổ ẩn danh** trước khi bấm Submit.
