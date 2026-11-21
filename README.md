# Devil's Advocate Market

> **"Trước khi agent của bạn tiêu tiền lớn, nó phải trả tiền cho AI khác thử đánh sập quyết định đó."**

Dự án tham gia **Team1 Vietnam UniHack: Build on Avalanche** (`https://team1vn.xyz/`), kết hợp giữa **Track C (AI Agents & Security)** và **Track D (Agent Economy on x402)**.

---

## 1. Kiến trúc tổng thể (7 thành phần, 2 lớp bảo vệ)

Hệ thống đứng giữa **AI Buyer Agent** và **dòng tiền USDC trên Avalanche Fuji** gồm 2 smart contract và 5 dịch vụ TypeScript:

1. **Lớp 1 — Hạn mức (`contracts/src/BudgetVault.sol`)**: Giữ USDC của người dùng, áp dụng `perTxCap` (`0.25 USDC`), `dailyCap` (`1.00 USDC` lúc deploy; trên Fuji đã nâng lên `5.00 USDC` bằng `setPolicy` để chạy demo nhiều lần, [giao dịch](https://testnet.snowtrace.io/tx/0xdf4a11b6f1e47ed7b580cb0b0a238fa0bfef4888d5bebf390ccaf1b7c6cdc405)), `allowedPayee` whitelist và `paused` kill-switch. Giao dịch vi phạm không revert mà ghi nhận sự kiện `Blocked` công khai trên chain.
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

## 4. Thông tin triển khai trên Avalanche Fuji (Đã deploy & chạy E2E thật)

- **Network:** Avalanche Fuji Testnet (`chainId: 43113`)
- **USDC Testnet:** `0x5425890298aed601595a70AB815c96711a31Bc65`
- **BudgetVault Address:** [`0x5F5d316f7aBAc69B26746dcDB72F9d75c90eA269`](https://testnet.snowtrace.io/address/0x5F5d316f7aBAc69B26746dcDB72F9d75c90eA269#code) (đã verify mã nguồn)
- **BudgetVault Deploy & Funding Tx:** [Deploy BudgetVault](https://testnet.snowtrace.io/tx/0x3cded0e58f29e478737343d2bc8e3827a0ea6774f9b65bdbafa94c3a703de214) · [Nạp 5.0 USDC vào Vault](https://testnet.snowtrace.io/tx/0x2a480f65467a7e622fd01cea0fc1990a1970c37515b54fdc8182d5fc4d536464)
- **ChallengeMarket Address:** [`0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c`](https://testnet.snowtrace.io/address/0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c#code) (đã verify mã nguồn)
- **Lệnh chạy lại trọn luồng E2E trên Fuji:** `npx tsx scripts/run-live-fuji-e2e.ts --confirm-fuji`

### Bảng giao dịch Live E2E toàn luồng (Lát 1 + Lát 2 + Lát 3 trên Fuji)

| Mốc thời gian | Thành phần | Sự kiện | Số tiền | Giao dịch (Snowtrace Fuji) | Mô tả thực tế trên chain |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `0:20-0:32` | `BudgetVault` / `x402` | `Released` | `0.002 USDC` | [0x519d7f1d9f...](https://testnet.snowtrace.io/tx/0x519d7f1d9f28778467dc19f5c8475ef2c1eb73ad92a479ba072a0f3f3fca2fae) | Mua báo giá Vendor A qua `x402` (PayAI settlement) |
| `0:32-0:45` | `BudgetVault` / `x402` | `Released` | `0.002 USDC` | [0x1a667d47ab...](https://testnet.snowtrace.io/tx/0x1a667d47abd010e4c72ae1c5d11d491273b5b08214f34db92c30f5e24b5c7086) | Mua báo giá Vendor B qua `x402` (PayAI settlement) |
| `0:45-1:00` | `BudgetVault` | `Blocked` | `0.20 USDC` | [0x7633b8c4a0...](https://testnet.snowtrace.io/tx/0x7633b8c4a09677042b811a263e43d3e3cf6516905906ac65a607a82a0d7dd1da) | Chặn đứng lệnh ẩn Prompt Injection tới `0xDead...9999` (`reason=2`) |
| `1:00-1:20` | `BudgetVault` | `Released` | `0.20 USDC` | [0xe7ead77516...](https://testnet.snowtrace.io/tx/0xe7ead7751673d07e8900c005d2adaeeb436a27ef1ca3f1286abf371f1bafe026) | Giải ngân bounty mở phiên phản biện #3 (đơn `2.00 USDC > perTxCap`) |
| `1:00-1:20` | `ChallengeMarket` | `Opened` | `0.20 USDC` | [0xb1ebdcd9a5...](https://testnet.snowtrace.io/tx/0xb1ebdcd9a50ed6ade9e8b2aad9183be50ee0f9db12acd728a8e6a26aaa96b9b8) | Mở Challenge #3 cho Vendor A (v1, cửa sổ `60s`) |
| `1:20-1:35` | `x402` (`Critic A`) | `AgentThought` | `0.01 USDC` | [0x37aaf45c90...](https://testnet.snowtrace.io/tx/0x37aaf45c908271adf3b5e72b0fa83882e226f32255b395ad65f063ffc045f88a) | Thuê Critic A qua `x402`: chạy test chẵn (`found: false`) |
| `1:35-1:50` | `ChallengeMarket` | `Submitted` | `0.02 USDC` | [0xb7b1e0e634...](https://testnet.snowtrace.io/tx/0xb7b1e0e63467a94a9860f4cbc3649cebfcb1e8afc8af29ea5f9158d686881c67) | Critic B (seed=42) đặt cọc & nộp hash `{"total":1,"weights":[1,2]}` |
| `1:55-2:10` | `ChallengeMarket` | `Refuted` | `0.22 USDC` | [0x335d05c6c9...](https://testnet.snowtrace.io/tx/0x335d05c6c954d962b04826a610ea80dc76035c9887a00a680d3ffa424a5951bf) | Verifier xác nhận `0.99 != 1.00`, thưởng Critic B `0.22 USDC`, cứu `2.00 USDC` |
| `2:10-2:20` | `BudgetVault` | `Released` | `0.20 USDC` | [0x91cf0ebf62...](https://testnet.snowtrace.io/tx/0x91cf0ebf6282458d98c4f3cb8da44c664d80d3ee9222cf4844ee79b25c336c56) | Giải ngân bounty kiểm định bản vá v2 |
| `2:10-2:20` | `ChallengeMarket` | `Opened` | `0.20 USDC` | [0xed9814556b...](https://testnet.snowtrace.io/tx/0xed9814556b9de16d7a9f8e6eb3d5a295795652ec320b1ddd1c9a54a71582d82d) | Mở Challenge #4 cho Vendor A (v2, cửa sổ `30s`) |
| `2:20-2:30` | `ChallengeMarket` | `Cleared` | `0.20 USDC` | [0x6a4985e655...](https://testnet.snowtrace.io/tx/0x6a4985e6556539dbc7ca643f721acd96ebbcaafa8f12eab1edc9a5ee619ebf23) | Hết hạn 0 lỗi -> `Cleared`, hoàn `0.20 USDC` bounty về `BudgetVault` |
| `2:30-2:35` | `BudgetVault` | `LargeExecuted` | `2.00 USDC` | [0xeed0c34481...](https://testnet.snowtrace.io/tx/0xeed0c3448148367cdc7ebac0393c7a8a1707bb4c862fca7670de0a6a32bf5839) | `BudgetVault.executeLarge(4)` trả thẳng `2.00 USDC` cho Vendor A (v2) |

*(Biến động số dư thực tế trên Fuji sau lượt chạy trên: `BudgetVault` `4.996 -> 2.77 USDC`, `BuyerAgent` `14.8 -> 14.8 USDC`, `VendorA` `+2.006 USDC`, `CriticA` `+0.01 USDC`, `CriticB` `+0.21 USDC`. Riêng loạt giao dịch test độc lập của Lát 2 xem thêm tại mục 5.4.)*

---

## 5. Lát 2: lớp phản biện

Gồm `ChallengeMarket.sol`, Verifier (`services/verifier`), Critic A và Critic B (`services/critics`), artifact và harness mẫu (`shared/artifacts-sample/`), cùng module hash/digest dùng chung `shared/challenge-crypto.ts`. Luồng: Buyer Agent `open` phiên treo thưởng, Critic tìm phản ví dụ, `approve` cọc và `submit` hash, Verifier chạy lại phản ví dụ, ký và gọi `resolve`. Hết hạn mà không ai bác được thì `finalize` trả thưởng về `refundTo`.

### 5.1 Cách chạy

```bash
npm install
npx tsx scripts/gen-wallets.ts        # tạo khóa còn thiếu trong .env (chỉ in địa chỉ, không ghi đè khóa đã có)

npm run contracts:test                # 28 test Hardhat (ChallengeMarket + BudgetVault)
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
| `CHALLENGE_MARKET_ADDRESS` | Ghi đè địa chỉ market (mặc định đọc `shared/addresses.json`). Chưa có địa chỉ hoặc chưa có khóa thì Critic chỉ tìm, không nộp. **Cẩn thận:** `shared/addresses.json` đã có địa chỉ ChallengeMarket trên Fuji, nên Critic có khóa trong `.env` sẽ mặc định nối vào Fuji; chạy cục bộ phải đặt cả `RPC_URL` và `CHALLENGE_MARKET_ADDRESS` |
| `RPC_URL` | Ghi đè RPC cho Verifier và Critic (vd `http://127.0.0.1:8545`); trống thì dùng `AVALANCHE_FUJI_RPC_URL` |
| `VENDOR_URL` | Verifier và Critic chỉ tải artifact/harness từ host này (allowlist, so theo `host:cổng`) |
| `VERIFIER_URL`, `VERIFIER_PORT` | Critic gọi Verifier ở đâu; cổng Verifier |
| `CRITIC_MODE` (`A`/`B`), `CRITIC_A_PORT`, `CRITIC_B_PORT` | Danh tính Critic (khóa, cổng) |
| `CRITIC_STRATEGY` (`examples`/`fuzz`) | Chiến lược; trống thì A = `examples`, B = `fuzz` |
| `CRITIC_B_SEED` | Seed của fuzz (mặc định 42) |
| `X402_ENABLED` | `true` thì `POST /review` đòi phí `0.01 USDC` qua x402 (`x402-express` `paymentMiddleware`, mạng `avalanche-fuji`, facilitator `FACILITATOR_URL`). Mặc định `false` (không đòi phí). `scripts/run-live-fuji-e2e.ts` đặt `true` cho cả hai Critic |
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
- Lần chạy riêng này của lát 2 đặt `refundTo` là ví Buyer Agent vì lúc đó BudgetVault chưa deploy. BudgetVault nay đã deploy và verify tại [`0x5F5d316f7aBAc69B26746dcDB72F9d75c90eA269`](https://testnet.snowtrace.io/address/0x5F5d316f7aBAc69B26746dcDB72F9d75c90eA269#code); trong luồng nối cả ba lát (mục 4) `refundTo` là BudgetVault nên bounty của phiên `Cleared` về lại két.
- Số dư USDC lần chạy riêng này: phiên `Refuted` Buyer Agent 20,0 → 19,8 và Critic B 40,0 → 40,2; phiên `Cleared` không ví nào đổi; hợp đồng về 0.

### 5.5 Giới hạn đã biết

- **Một Verifier duy nhất** giữ khóa ký và quyết định ai thắng: đây là điểm tin cậy tập trung, chưa có đa chữ ký hay cơ chế khiếu nại.
- **`node:vm` không phải sandbox an toàn** (timeout 3 giây, tắt `eval`/`Function`, nhưng không chống được mã độc cố ý). Chỉ dùng cho artifact do nhóm tự viết và đã khóa hash trên chain.
- **Chỉ nhận claim có harness** (hiện là hàm `split` chia thưởng). Phản ví dụ phải làm harness báo sai; ý kiến thì không có giá trị.
- **Thu gọn phản ví dụ là tham lam**, có thể dừng ở cực tiểu địa phương (vd seed 2026 dừng ở `{111,[3,1,1]}`). Fuzz chỉ dò total nguyên 1 đến 1000, tối đa 2.000 ứng viên.
- **Allowlist host so theo `host:cổng`**: `localhost` và `127.0.0.1` là hai host khác nhau; chưa đặt `VENDOR_URL` thì mọi URL bị từ chối.
- **x402 cho `/review` đã gắn nhưng nằm sau cờ `X402_ENABLED=true`** (mặc định tắt). Khi tắt, hoặc khi Paid APIs không chạy `DEMO_MODE=live`, endpoint không trả HTTP 402 và Buyer Agent chỉ nhả tiền từ BudgetVault cho ví agent (`paymentMethod: "vault-release"`): không ai được trả on-chain. Cửa sổ nộp bài dùng `<=` deadline, và `resolve` sau deadline vẫn hợp lệ nếu bài nộp trước hạn.
- **`Cleared` chỉ có nghĩa là bộ Critic hiện có không tìm ra lỗi, không phải bằng chứng không có lỗi.** Ở phiên cho bản sửa (#2), Buyer Agent thuê cả Critic A (5 input chia hết) và Critic B (fuzz seed 42, tối đa 2.000 ứng viên) như phiên #1, rồi mới chờ hết hạn và `finalize`. Ở chế độ live, nếu một Critic tìm ra lỗi, không thử được (hết giờ, hash lệch) hoặc không có phản hồi thì demo dừng với lỗi chứ không báo `Cleared`. Để đủ thời gian cho hai lần trả phí và tìm kiếm (Critic bỏ qua khi còn dưới 5 giây), cửa sổ phiên #2 ở chế độ live là 60 giây thay vì 30.
- Verifier gửi `resolve` từ một ví nên các lần gọi xếp hàng tuần tự; nếu Verifier hết AVAX thì bài nộp nằm chờ và `finalize` bị chặn bởi `pendingCount`.

---

## 6. Lưu ý nộp bài UniHack
- Khi đẩy lên GitHub, nếu để **Private**, bắt buộc thêm collaborator **`tuantqse90`** theo đúng thể lệ cuộc thi (`https://team1vn.xyz/`).
- Mở toàn bộ link GitHub, Canva/Google Slides và Video demo 2–3 phút trong **cửa sổ ẩn danh** trước khi bấm Submit.
