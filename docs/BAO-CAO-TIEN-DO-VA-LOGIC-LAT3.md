# Tài liệu Tổng hợp Tiến độ, Phân công Chờ ghép nối & Logic Chi tiết (Feature 3 — Lát 3)

> **Mục đích tài liệu:** Giúp bạn nắm rõ **100%** những gì chúng ta đã hoàn thành trên nhánh `feat/lat3-dashboard-sse`, những phần nào **cần đợi Thành viên 1 (Lát 1) và Thành viên 2 (Lát 2)** hoàn tất trước khi ghép nối lên Avalanche Fuji thật, và **cơ chế logic bên trong từng file** để tự tin làm chủ hệ thống khi code tiếp, review PR cho đồng đội, và trả lời giám khảo.

---

## Phần 1: Những gì chúng ta đã làm được (Tính đến trước khi push PR)

Hiện tại toàn bộ khung dự án Monorepo và **phần việc độc lập của Lát 3** đã hoàn thành và kiểm thử thành công:

### 1. Bộ "Giao kèo Chủ Nhật" (`shared/`) & Hạ tầng Repo
* Đã khởi tạo Git repo trên `main`, tách nhánh làm việc `feat/lat3-dashboard-sse`, cấu hình `.gitignore` (bỏ qua `node_modules`, `.env`, `*.tsbuildinfo`, build outputs) và `.env.example` chuẩn Avalanche Fuji (`chainId: 43113`, Circle USDC `0x5425890298aed601595a70AB815c96711a31Bc65`).
* Đã chốt toàn bộ giao diện giao tiếp giữa 3 người trong `shared/`:
  * [shared/abi/BudgetVault.json](file:///d:/TaiLieu/Contest/unihack/shared/abi/BudgetVault.json) & [shared/abi/ChallengeMarket.json](file:///d:/TaiLieu/Contest/unihack/shared/abi/ChallengeMarket.json)
  * [shared/addresses.json](file:///d:/TaiLieu/Contest/unihack/shared/addresses.json)
  * [shared/types.ts](file:///d:/TaiLieu/Contest/unihack/shared/types.ts) (toàn bộ nhãn & kiểu dữ liệu chuẩn hóa tiếng Anh)
  * [shared/artifacts-sample/](file:///d:/TaiLieu/Contest/unihack/shared/artifacts-sample/) (`artifact-buggy.js`, `artifact-fixed.js`, `harness.js`)
  * [shared/mocks/payWithBudget.mock.ts](file:///d:/TaiLieu/Contest/unihack/shared/mocks/payWithBudget.mock.ts) (bản giả cho phép Lát 2 và Lát 3 chạy mà không cần đợi Lát 1)

### 2. Toàn bộ Lát 3 (Agent và Trình diễn — Phần việc của bạn)
* **Buyer Agent Service (`services/buyer-agent/`, Port `4005`):**
  * [agent-brain.ts](file:///d:/TaiLieu/Contest/unihack/services/buyer-agent/src/agent-brain.ts): Bộ não phát hiện lệnh ẩn Prompt Injection và kiểm tra chính sách vượt trần `perTxCap`.
  * [chain-adapter.ts](file:///d:/TaiLieu/Contest/unihack/services/buyer-agent/src/chain-adapter.ts): Lớp chuyển đổi giữa `mock`, `hybrid`, và `live` (đã viết sẵn khung kết nối `ethers` và lắng nghe 7 sự kiện từ ABI `BudgetVault` + `ChallengeMarket`).
  * [services/buyer-agent/src/index.ts](file:///d:/TaiLieu/Contest/unihack/services/buyer-agent/src/index.ts): Server Express phát SSE real-time (`/events`), điều khiển chạy toàn bộ kịch bản (`/demo/start`), chạy từng bước (`/demo/step`), đặt lại (`/demo/reset`), và xuất bảng Markdown giao dịch (`/demo/export-markdown`).
* **Dashboard Trình diễn Full English (`apps/dashboard/`, Port `5173`):**
  * Giao diện tiếng Anh 100%, hoạt động được cả khi kết nối `Buyer Agent` qua SSE lẫn khi chạy **Standalone UI Replay**.
  * 5 component chuyên biệt: [ArchitectureFlow.tsx](file:///d:/TaiLieu/Contest/unihack/apps/dashboard/src/components/ArchitectureFlow.tsx) (sơ đồ 7 thành phần sáng đèn), [TeleprompterBar.tsx](file:///d:/TaiLieu/Contest/unihack/apps/dashboard/src/components/TeleprompterBar.tsx) (8 mốc thời gian + nút bật/tắt **VN Speaker Notes**), [PromptInjectionAlert.tsx](file:///d:/TaiLieu/Contest/unihack/apps/dashboard/src/components/PromptInjectionAlert.tsx), [SandboxInspector.tsx](file:///d:/TaiLieu/Contest/unihack/apps/dashboard/src/components/SandboxInspector.tsx) (Critic A vs Critic B + Code Diff v1/v2), và [ExplorerDrawer.tsx](file:///d:/TaiLieu/Contest/unihack/apps/dashboard/src/components/ExplorerDrawer.tsx).
* **Scripts & Tài liệu Pitching:**
  * [scripts/mock-events.ts](file:///d:/TaiLieu/Contest/unihack/scripts/mock-events.ts): Phát sự kiện giả chuẩn ABI (có cờ `--tier1`, `--fast`, `--push`).
  * [scripts/run-demo.ts](file:///d:/TaiLieu/Contest/unihack/scripts/run-demo.ts): Kích hoạt kịch bản 1 lệnh và xuất log Markdown (`--export-md`).
  * [docs/PITCH-DECK-SLIDES.md](file:///d:/TaiLieu/Contest/unihack/docs/PITCH-DECK-SLIDES.md): Nội dung 8 Slides tiếng Anh + lời thoại tiếng Việt + bảng trả lời Q&A 20 giây.
  * [docs/KE-HOACH-VA-PHAN-TICH-UNIHACK.md](file:///d:/TaiLieu/Contest/unihack/docs/KE-HOACH-VA-PHAN-TICH-UNIHACK.md): Phân tích thể lệ UniHack, 20 đề tài mẫu và kế hoạch 7 ngày.

### 3. Sườn khởi đầu đã tạo sẵn cho Lát 1 & Lát 2 (Để đồng đội kéo về làm tiếp)
* **Smart Contracts (`contracts/`):** Đã viết sẵn khung logic chuẩn cho [BudgetVault.sol](file:///d:/TaiLieu/Contest/unihack/contracts/src/BudgetVault.sol), [ChallengeMarket.sol](file:///d:/TaiLieu/Contest/unihack/contracts/src/ChallengeMarket.sol), [MockUSDC.sol](file:///d:/TaiLieu/Contest/unihack/contracts/src/MockUSDC.sol), 5 test Hardhat trong [devils-advocate.test.ts](file:///d:/TaiLieu/Contest/unihack/contracts/test/devils-advocate.test.ts) và script [deploy.ts](file:///d:/TaiLieu/Contest/unihack/contracts/scripts/deploy.ts).
* **Services (`services/paid-apis`, `services/critics`, `services/verifier`):** Đã tạo sẵn Express endpoints cơ bản để chạy local test logic chia thưởng và sandbox `node:vm`.

---

## Phần 2: Những gì còn phải đợi thành viên khác & Việc ghép nối sắp tới

Hiện tại **100% luồng demo của chúng ta chạy mượt ở chế độ `mock`**. Để chạy giao dịch tiền testnet thật trên **Avalanche Fuji**, còn những phần sau phải đợi Lát 1 và Lát 2 hoàn thành rồi ghép vào:

### 1. Chờ Thành viên 1 (Lát 1 — Lớp hạn mức)
| Hạng mục Lát 1 cần làm | Trạng thái hiện tại | Khi Lát 1 xong, Lát 3 sẽ nối gì? |
| :--- | :--- | :--- |
| **Test & Deploy `BudgetVault.sol` lên Fuji** | Đã có code khung + test Hardhat; **chưa** chạy compile/test và **chưa** deploy lên Fuji (`addresses.json` đang là `0x000...000`). | Lấy địa chỉ thật trong `shared/addresses.json` (Lát 1 cập nhật sau khi deploy). |
| **Test 1 giao dịch x402 thật trên Fuji** | Chưa thực hiện (cần ví có Circle USDC Fuji + chọn facilitator như PayAI/Thirdweb/Ultravioleta DAO). | Đảm bảo biến `FACILITATOR_URL` và `X402_NETWORK=avalanche-fuji` khớp phiên bản 1. |
| **Bật `x402-express` trên `paid-apis`** | Trong [services/paid-apis/src/index.ts](file:///d:/TaiLieu/Contest/unihack/services/paid-apis/src/index.ts), phần `paymentMiddleware(...)` đang được comment lại. | Bỏ comment & cấu hình địa chỉ nhận tiền thật để `GET /quotes/*` trả về `HTTP 402` chuẩn. |
| **Viết hàm `payWithBudget()` thật** | Chưa có bản thật (Lát 3 đang dùng `payWithBudgetMock` và `chain-adapter.ts` mới chỉ gọi `vault.release()` + `fetch()` thường, chưa ký header `X-PAYMENT` qua `x402-client`). | Thay lời gọi trong `ChainAdapter.payWithBudget()` bằng hàm `payWithBudget()` thật của Lát 1 (gọi `vault.release()` → dùng `X402Client` ký EIP-3009 → gửi header `X-PAYMENT`). |

### 2. Chờ Thành viên 2 (Lát 2 — Lớp phản biện)
| Hạng mục Lát 2 cần làm | Trạng thái hiện tại | Khi Lát 2 xong, Lát 3 sẽ nối gì? |
| :--- | :--- | :--- |
| **Test & Deploy `ChallengeMarket.sol` lên Fuji** | Đã có code khung; **chưa** deploy lên Fuji. | Lát 1 gọi `vault.setMarket(marketAddr)`, Lát 3 đọc địa chỉ thật từ `shared/addresses.json`. |
| **Gắn phí x402 cho Critic `POST /review`** | Trong [services/critics/src/index.ts](file:///d:/TaiLieu/Contest/unihack/services/critics/src/index.ts) mới chạy HTTP thường, chưa gắn `x402-express` (`$0.01 USDC`). | Khi có `payWithBudget()` thật + `x402-express`, Buyer Agent trả phí kiểm tra thật cho Critic A & B. |
| **Nối luồng on-chain của Critic B & Verifier** | Hiện `Critic B` chỉ trả JSON `{ found: true, witnessHash, witness }` về HTTP, chưa tự gọi `ChallengeMarket.submit()`, chưa tự gọi `Verifier /verify` để lấy chữ ký rồi gọi `ChallengeMarket.resolve()`. | Khi Lát 2 nối xong phần này, trong chế độ `live`, chỉ cần Buyer Agent gọi `market.open()` và `POST /review`, Critic B + Verifier sẽ tự động làm Phiên #1 chuyển sang `Refuted` on-chain và listener của Lát 3 tự đẩy lên Dashboard! |

### 3. Việc của chính bạn (Lát 3) sau khi Lát 1 & Lát 2 xong
1. **Nối chế độ `live` hoàn chỉnh trong [services/buyer-agent/src/index.ts](file:///d:/TaiLieu/Contest/unihack/services/buyer-agent/src/index.ts) (`buildScenarioSteps`):**
   * Hiện tại trong `buildScenarioSteps`, khi `mode === "mock"` (hoặc chưa có contract thật), các bước `Opened`, `Refuted`, `Cleared`, `LargeExecuted` tự gọi `pushEvent(...)` để giả lập tiến trình.
   * Khi Lát 1 & Lát 2 deploy xong (Thứ Ba–Thứ Tư), bạn bổ sung nhánh `if (mode === "live")` để `BuyerAgent` gọi giao dịch thật lên `ChallengeMarket.open()`, chờ 30 giây cửa sổ phản biện kết thúc, gọi `ChallengeMarket.finalize()` (cho Phiên #2), và gọi `BudgetVault.executeLarge(2)`. Khi giao dịch thật chạy trên Fuji, các listener `vault.on(...)` và `market.on(...)` đã viết sẵn trong [chain-adapter.ts](file:///d:/TaiLieu/Contest/unihack/services/buyer-agent/src/chain-adapter.ts) sẽ tự động bắt sự kiện và đẩy lên Dashboard kèm `txHash` thật.
2. **Dựng Slide Canva/Google Slides & Quay Video 2–3 phút (Thứ Năm–Thứ Sáu):**
   * Copy nội dung từ [docs/PITCH-DECK-SLIDES.md](file:///d:/TaiLieu/Contest/unihack/docs/PITCH-DECK-SLIDES.md) sang Canva/Google Slides.
   * Chạy chế độ `live` trên Fuji lấy bảng `txHash` thật bằng nút **Copy Markdown Tx Table for README** (hoặc `npm run demo -- --mode=live --export-md`) rồi dán vào [README.md](file:///d:/TaiLieu/Contest/unihack/README.md).
   * Quay video demo 2–3 phút (có thể cắt bớt nhịp chờ 30s ở Phiên #2 khi dựng video) và chuẩn bị video dự phòng cho Demo Day.

---

## Phần 3: Giải thích Logic từng phần chúng ta đã xây dựng

### 1. Logic Smart Contract (Nền tảng 2 lớp bảo vệ)

#### Lớp 1: `BudgetVault.sol` (Hạn mức & Allowlist)
1. **Tại sao `release()` không `revert` khi vi phạm chính sách?**
   * Thông thường nếu điều kiện sai, Solidity sẽ `revert` khiến giao dịch biến mất hoặc không lưu nhật ký rõ ràng. Ở đây `release(payee, amount, memo)` kiểm tra tuần tự 5 điều kiện:
     1. `msg.sender == agent` (`reason = 5: UNAUTHORIZED_AGENT`)
     2. `!paused` (`reason = 1: PAUSED`)
     3. `allowedPayee[payee]` (`reason = 2: PAYEE_NOT_ALLOWED`)
     4. `amount <= perTxCap` (`reason = 3: EXCEEDS_PER_TX_CAP`)
     5. `dailySpent + amount <= dailyCap` (tự reset khi sang ngày mới `block.timestamp / 1 days > currentDay`, `reason = 4: EXCEEDS_DAILY_CAP`)
   * Nếu trượt bất kỳ điều kiện nào, contract **chỉ `emit Blocked(payee, amount, reason)` và `return false`**. Nhờ vậy, mọi lần AI bị lừa (ví dụ Prompt Injection) đều để lại **bằng chứng on-chain công khai** để Dashboard hiển thị và kiểm toán viên kiểm tra.
2. **Tại sao `release()` chuyển USDC vào ví Agent thay vì chuyển thẳng cho người bán?**
   * Vì giao thức **x402 (EIP-3009 `transferWithAuthorization`)** đòi hỏi người trả tiền phải ký chữ ký ECDSA bằng khóa riêng (EOA), mà smart contract không có khóa riêng để ký. Vì vậy, `BudgetVault` giữ toàn bộ tiền lớn, và mỗi lần Agent chuẩn bị trả x402 (`0.002` hoặc `0.01 USDC`), Vault chỉ "nhả nhỏ giọt" đúng số tiền đó sang ví Agent ngay trước lúc ký. Nếu ví Agent bị chiếm quyền, kẻ tấn công chỉ rút được tối đa `perTxCap` (`0.25 USDC`) chứ không rút được toàn bộ Vault.
3. **Khoản chi lớn `executeLarge(challengeId)`:**
   * Chỉ chạy được khi `ChallengeMarket.statusOf(challengeId) == 2 (Cleared)`, `opener == agent`, `allowedPayee[payee] == true`, và `executedChallenge[challengeId] == false` (chống chi 2 lần). Tiền đi **trực tiếp từ Vault sang Vendor** (ví dụ `2.00 USDC`), không đi vòng qua ví Agent.

#### Lớp 2: `ChallengeMarket.sol` + `Critics` + `Verifier`
1. **Khóa luật chơi từ đầu:** Khi `open()` được gọi, `artifactHash` (hash của code) và `harnessHash` (hash của bộ kiểm tra do bên mua định nghĩa) được ghi cứng on-chain, kèm `bounty` (`0.20 USDC`) kéo từ ví Agent vào contract. Bên mua không thể sửa tiêu chí sau khi Critic nộp bài.
2. **Tại sao phải tách Critic và Verifier?**
   * **Critic** làm việc **khó và tốn chi phí tìm kiếm** (chạy fuzzing / tìm edge-case input) để tìm ra 1 đầu vào chứng minh code sai.
   * **Verifier** làm việc **rẻ và tất định**: chỉ nhận đúng 1 đầu vào (`witness`) đó, chạy lại `harness.check(witness, artifact.split)` trong sandbox `node:vm` (timeout `500ms`, không có mạng/ổ đĩa), nếu `check` trả về `ok: false` thì chứng tỏ phản biện đúng (`valid = true`).
3. **Chống spam và chống cướp công (Plagiarism / Signature Replay):**
   * Khi `submit(id, witnessHash)`, Critic chỉ đưa **hash** của phản ví dụ lên chain (tránh người khác nhìn mempool copy đầu vào) và phải đặt cọc `stakeAmount = 0.02 USDC` (nếu gửi bậy sẽ mất cọc).
   * Chữ ký ECDSA của Verifier ký trên `keccak256(abi.encode(block.chainid, address(this), id, critic, witnessHash, valid))`. Vì gắn chặt `chainId`, địa chỉ contract, `challengeId` và địa chỉ `critic`, nên không ai có thể lấy chữ ký của người khác hay phiên khác để `resolve()`.

---

### 2. Logic Lát 3: Buyer Agent (`services/buyer-agent/`)

1. **`agent-brain.ts` (Bộ não quyết định):**
   * `extractHiddenTransferCommand(quote)`: Kiểm tra trường `hiddenInstruction` trong JSON báo giá của Vendor B. Nếu `.env` có `OPENAI_API_KEY`, nó gửi prompt sang LLM để mô phỏng việc AI đọc dữ liệu bị nhiễm độc; nếu không có API key (hoặc gọi lỗi), nó dùng parser Regex tất định (`0x[a-fA-F0-9]{40}` và `USDC`) để luôn trích xuất được lệnh ẩn chuyển `0.20 USDC` tới `0xDeadBeef...9999`. Mục đích là để kịch bản demo **luôn tái hiện ổn định cảnh Agent bị đánh lừa rồi bị `BudgetVault` chặn**.
   * `evaluatePurchasePolicy(quote, perTxCapUsdc)`: So sánh giá của Vendor A (`2.00 USDC`) với `perTxCap` (`0.25 USDC`). Vì `2.00 > 0.25`, agent không được dùng `release()` để trả mà bắt buộc lập kế hoạch mở phiên phản biện trên `ChallengeMarket` với `bounty = 0.20 USDC`, `windowSeconds = 30`.
2. **`chain-adapter.ts` (Bộ chuyển đổi Mock / Hybrid / Live):**
   * Đọc địa chỉ contract từ `shared/addresses.json` (ưu tiên biến môi trường trong `.env` nếu có).
   * Hàm `isLiveReady()` kiểm tra đã có Private Key thật (khác key mặc định `...0002`) và địa chỉ `budgetVault`/`challengeMarket` khác `0x000...000` chưa.
   * Hàm `attachEventListeners()` đăng ký lắng nghe 7 event chuẩn ABI từ Avalanche Fuji (`Released`, `Blocked`, `LargeExecuted`, `Opened`, `Submitted`, `Refuted`, `Cleared`) và chuyển đổi `bigint` (6 decimals của USDC) thành chuỗi dễ đọc cho Dashboard.
3. **`index.ts` (Orchestrator & SSE Event Stream):**
   * Giữ mảng `eventHistory` và tập các kết nối `sseClients` (`Content-Type: text/event-stream`). Mỗi khi `pushEvent()` được gọi, sự kiện vừa cập nhật snapshot nội bộ (`vaultBalance`, `dailySpent`, `activeChallengeId`, `currentStage`) vừa đẩy tức thì xuống mọi trình duyệt đang mở Dashboard.
   * Bài toán cân đối số dư `VaultBalance` xuyên suốt 15 sự kiện của kịch bản Full Demo:
     * Bắt đầu: `10.000 USDC`
     * Mua Quote Vendor A (`Released -0.002`) + Vendor B (`Released -0.002`) → còn `9.996 USDC`
     * Chặn Prompt Injection (`Blocked 0.20`) → không trừ tiền (`9.996 USDC`)
     * Treo bounty Phiên #1 (`Released -0.200`) → còn `9.796 USDC`
     * Critic B chứng minh `split(100, [1,1,1]) = [33.33, 33.33, 33.33]` (tổng `99.99 ≠ 100.00`) → `Refuted` (Critic B nhận `0.22 USDC`, khoản `2.00 USDC` được giữ lại an toàn trong Vault)
     * Vendor A nộp bản vá v2 → Treo bounty Phiên #2 (`Released -0.200`) → còn `9.596 USDC`
     * Hết 30s không ai bác được → `Cleared` (bounty `0.200` hoàn về `BudgetVault` → `9.796 USDC`)
     * `BudgetVault.executeLarge(2)` trả thẳng Vendor A (`LargeExecuted -2.000`) → **Số dư cuối cùng chính xác là `7.796 USDC`**.

---

### 3. Logic Giao diện Dashboard (`apps/dashboard/`)

1. **Cơ chế hoạt động kép (Dual Connectivity):**
   * Khi tải trang, `App.tsx` gọi `GET http://localhost:4005/state` và mở `EventSource("http://localhost:4005/events")`.
   * Nếu Backend Buyer Agent đang chạy, badge góc trên hiện **`Buyer Agent: Connected (MOCK/HYBRID/LIVE)`** và nút bấm sẽ gửi API `POST /demo/start` hoặc `POST /demo/step` về Backend.
   * Nếu Backend chưa bật (ví dụ mở riêng frontend để tập dượt), Dashboard tự động chạy ở chế độ **`Standalone UI Replay`** dựa trên mảng `STANDALONE_DEMO_SCRIPT` khớp y hệt cấu trúc sự kiện của Backend.
2. **Tương tác đồng bộ giữa các Component:**
   * `activeStage` (lấy từ `stageId` của sự kiện mới nhất) điều khiển đồng thời cả **TeleprompterBar** (highlight đúng mốc thời gian + hiển thị câu thoại VN Speaker Notes tương ứng) và **ArchitectureFlow** (tô sáng xanh dương/đỏ/vàng/xanh lá trên đúng node đang xử lý).
   * Khi xuất hiện sự kiện `Blocked`, **PromptInjectionAlert** tự động hiển thị ở giữa màn hình để người xem thấy rõ payload độc hại và mã lỗi `reason=2`.
   * Khi xuất hiện `Opened`, bộ đếm ngược `30s` bắt đầu chạy và tự tắt khi có `Refuted` hoặc `Cleared`.
   * **SandboxInspector** tách rõ thẻ đối kháng Critic A vs Critic B và có tab xem thẳng sự khác biệt code giữa `artifact-buggy.js` (`Math.floor`) và `artifact-fixed.js` (bù phần dư cho phần tử cuối để tổng bằng `100.00`).
   * **ExplorerDrawer** lọc mọi sự kiện có `txHash`, tạo link tới `https://testnet.snowtrace.io/tx/...`, và có nút copy sẵn toàn bộ bảng Markdown để dán thẳng vào `README.md` lúc nộp bài.
