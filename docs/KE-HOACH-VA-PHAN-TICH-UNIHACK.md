# Phân tích Cuộc thi UniHack & Kế hoạch Thực hiện (Devil's Advocate Market)

Tài liệu này tổng hợp kết quả nghiên cứu chi tiết từ trang chính thức **Team1 Vietnam UniHack** (`https://team1vn.xyz/`) kết hợp với tài liệu thiết kế sản phẩm [Devils-Advocate-Market-thiết-kế-cho-UniHack.pdf](./Devils-Advocate-Market-thiết-kế-cho-UniHack.pdf), đồng thời vạch rõ lộ trình 7 ngày cho nhóm 3 người (đặc biệt chi tiết cho **Công việc 3: Agent và trình diễn**).

---

## Phần 1: Giải mã 4 câu hỏi "Việc cần kiểm tra ngay" & Thể lệ UniHack

### 1. Tổng quan cuộc thi Team1 Vietnam UniHack
- **Tên cuộc thi:** Team1 Vietnam UniHack: Build on Avalanche (`https://team1vn.xyz/`).
- **Chủ đề:** *"30 days to build on Avalanche"* (02/11/2026 – 30/11/2026).
- **Hạn nộp bài (Cứng):** **23:59 ICT Thứ Bảy, 21/11/2026** (nhóm chốt **đóng băng tính năng tối Thứ Năm 19/11** và **nộp trước 18:00 Thứ Bảy 21/11**).
- **Công bố Top 10 Finalists:** Thứ Hai, 23/11/2026.
- **Final Demo Day:** Thứ Hai, 30/11/2026 (09:00–11:30) tại Greenwich Vietnam, 20 Cộng Hòa, TP.HCM.
- **Cơ cấu giải thưởng ($3,500):** Top 10 nhận $3,000 (Nhất 30 triệu VNĐ, Nhì 20 triệu, Ba 11 triệu, 7 Khuyến khích x 2 triệu) + $500 Builder Pass Minigame.

### 2. Trả lời câu hỏi trang 16 PDF: *20 chủ đề trên trang cuộc thi có trùng hướng với chúng ta không?*
Qua rà soát toàn bộ danh sách đề tài trên `https://team1vn.xyz/`:
- **Track C (AI Agents & Security):** Có 4 chủ đề (*AI Agent Treasury with Guardrails*, *DeFi Copilot*, *Tx Guardian*, *PayrollFloat*). Track C **bắt buộc phải có Rule Engine**, LLM không được tự ý chuyển tiền nếu thiếu hợp đồng chính sách (policy contract với hạn mức ngày, whitelist, kill switch). -> **Lớp 1 (`BudgetVault`) đáp ứng trọn vẹn tiêu chí bắt buộc của Track C.**
- **Track D (Agent Economy on x402):** Có 5 chủ đề (*StockAgent Launchpad*, *x402 Micropayment Rails*, *ActorBazaar*, *TalkMeter*, *AskPay*). Track D yêu cầu sử dụng chuẩn **x402** (thanh toán vi mô HTTP 402 bằng USDC `transferWithAuthorization` trên Avalanche). -> **Paid APIs + Critic `/review` đáp ứng trọn vẹn Track D.**
- **Kết luận về độ trùng lặp:** **Không có chủ đề nào trong 20 đề tài của ban tổ chức làm cơ chế "treo thưởng để AI khác phản biện quyết định chi tiêu trước khi giải ngân"** (*Devil's Advocate Market*). Ý tưởng của nhóm vừa chạm đúng trọng tâm Track C + Track D, vừa không bị trùng với bài mẫu có sẵn.
- **Chiến lược chọn Track nộp:** Có thể chọn **Track C (AI Agents & Security)** hoặc **Track D (Agent Economy on x402)** (hoặc Open Track *"My Own Idea"*). Khuyên chọn **Track D** nếu muốn nhấn mạnh x402 là trụ cột, hoặc **Track C** nếu muốn nhấn mạnh lớp bảo mật chặn Prompt Injection + phản biện. Cả hai track đều khớp 100% thiết kế hiện tại.

### 3. Tiêu chí chấm điểm (100 điểm) & Quy tắc loại trực tiếp
| Hạng mục chấm điểm | Điểm | Cách Devil's Advocate Market ăn điểm tối đa |
| :--- | :---: | :--- |
| **Technical Implementation** | 25 | 2 smart contract tự viết (`BudgetVault`, `ChallengeMarket`) + 5 dịch vụ TypeScript + Verifier sandbox + ECDSA signature |
| **Avalanche Integration** | 25 | Chia 5 tiêu chí x 5 điểm: Dùng USDC Fuji + x402 EIP-3009 thật + quyết toán nhanh 30s khả thi nhờ finality dưới 2 giây của Avalanche |
| **Creativity & Innovation** | 15 | Góc nhìn "agent bị phản biện bằng tiền thật trước khi chi lớn", chặn được cả khi LLM bị prompt injection |
| **Impact & Use Case** | 15 | Giải quyết bài toán thực tế nhất của AI Agent Commerce: làm sao giao ví cho AI mà không sợ mất tiền |
| **Presentation & Pitching** | 10 | Trả lời rành mạch 3 câu hỏi bắt buộc + minh bạch giới hạn hệ thống và pháp lý |
| **UI/UX & Demo** | 10 | Kịch bản demo 1 lệnh, Dashboard real-time thấy rõ tiền bị chặn đỏ và tiền thưởng Critic nhảy số |

> **CẢNH BÁO QUY TẮC LOẠI TRỰC TIẾP & HARD RULES:**
> 1. **Nếu giám khảo không mở được bất kỳ link nào (GitHub, Slide, Video), đội BỊ LOẠI.** Nếu repo để Private, **BẮT BUỘC** mời GitHub user **`tuantqse90`** làm collaborator.
> 2. **Cấm yếu tố ngẫu nhiên / may rủi (No gambling/randomness):** Nhờ thiết kế Critic B dùng **seed cố định** (`CRITIC_B_SEED=42`) và Verifier kiểm tra **tất định (deterministic)**, dự án tuân thủ tuyệt đối luật chơi.
> 3. **Không lưu dữ liệu cá nhân / payload thô on-chain:** Chỉ lưu `artifactHash`, `harnessHash`, `witnessHash` trên `ChallengeMarket`.
> 4. **Bắt buộc công bố mọi mock/dev toggle ngay đầu pitch** (ví dụ: ở đoạn Prompt Injection, agent được cấu hình mô phỏng tình huống bị đánh lừa để chứng minh `BudgetVault` vẫn chặn được ở tầng contract; và số tiền demo thu nhỏ do giới hạn faucet 1 USDC / 2 giờ).
> 5. **3 câu hỏi bắt buộc phải có trong Slide & Pitch:**
>    - *Why on-chain?* Bên mua và Critic không quen nhau; contract giữ thưởng trước nên không quỵt được, và nhật ký `Blocked`/`Released` là công khai.
>    - *Why Avalanche?* USDC + x402 sẵn sàng trên Fuji, phí rất nhỏ phù hợp thanh toán `0.002 USDC`, chốt giao dịch tức thì giúp phiên phản biện 30 giây khả thi.
>    - *Where does the money come from?* Từ ngân sách thực thi nhiệm vụ của người dùng nạp vào `BudgetVault`; Critic kiếm tiền từ phí kiểm tra x402 (`0.01 USDC`) + tiền thưởng bounty (`0.20 USDC`) khi bắt được lỗi thật.

### 4. Việc cần kiểm tra thực địa ngay hôm nay (CN 15/11)
1. **Xin USDC & AVAX Testnet:** Cả 3 thành viên vào `https://team1vn.xyz/faucet.html` và Circle Faucet (1 USDC / 2 giờ / địa chỉ) để tích lũy đủ USDC cho các ví: `Owner/Vault`, `BuyerAgent`, `Critic B` (cần tối thiểu 0.02 USDC tiền cọc).
2. **Test 1 giao dịch x402 thật trên Fuji:** Thành viên Lát 1 test ngay facilitator (`https://facilitator.payai.network` hoặc Thirdweb / Ultravioleta DAO — **lưu ý không dùng Coinbase CDP vì không hỗ trợ Avalanche**) với **x402 phiên bản 1 (`network: "avalanche-fuji"`)**.
3. **Hỏi Mentor trên Telegram:** Xác nhận xem đã có nhóm nào gặp lỗi CORS/nonce/facilitator với `x402-express` + `x402-client` trên Fuji chưa.

---

## Phần 2: Kế hoạch 7 ngày chi tiết cho team 3 người & Điểm cắt rủi ro

| Ngày | Lát 1: Lớp hạn mức | Lát 2: Lớp phản biện | **Lát 3: Agent & Trình diễn (Của bạn)** | Mốc cuối ngày |
| :--- | :--- | :--- | :--- | :--- |
| **CN 15/11** | Test 1 tx x402 thật trên Fuji, hoàn thiện test `BudgetVault.sol` | Hoàn thiện test `ChallengeMarket.sol` với `MockUSDC` | **Chốt repo & Giao kèo Chủ Nhật (`shared/`), dựng Dashboard khung + chạy `scripts/mock-events.ts` đọc sự kiện giả theo ABI** | Giao kèo chốt xong, có 1 tx x402 trên Fuji |
| **T2 16/11** | Deploy `BudgetVault` lên Fuji, chạy `paid-apis` với x402 thật, viết hàm `payWithBudget` thật | Hoàn thiện `verifier` sandbox + ký ECDSA, test `artifact` & `harness` | **Buyer Agent gọi `payWithBudgetMock` mua dữ liệu, Dashboard đọc sự kiện `Released` & `Blocked` real-time qua SSE** | **Ghép lần 1: Bậc 1 xong** |
| **T3 17/11** | Test `executeLarge` với market giả, gắn logic đoạn chặn lệnh ẩn | Deploy `ChallengeMarket` lên Fuji, dựng `Critic A` & `Critic B`, chạy 1 phiên bằng script | **Buyer Agent mở phiên phản biện, Dashboard hiển thị đồng hồ đếm ngược 30s & dòng thời gian của phiên** | Mỗi lát tự chạy độc lập trên Fuji |
| **T4 18/11** | Nối `BudgetVault` với `ChallengeMarket` thật, gắn phí x402 cho Critic `/review` | Hoàn thiện 2 luồng `Refuted` (Critic B) và `Cleared` (bản sửa v2) | **Nối kịch bản 1 lệnh (`scripts/run-demo.ts`) chạy xuyên suốt cả 3 lát từ mua báo giá -> chặn lệnh ẩn -> Refuted -> Cleared -> LargeExecuted** | **Ghép lần 2: Bậc 2 xong (Bản đầy đủ)** |
| **T5 19/11** | Sửa lỗi tích hợp Lát 1, viết README phần Lát 1 | Sửa lỗi tích hợp Lát 2, viết README phần Lát 2 | **Hoàn thiện giao diện Dashboard (tối ưu quay video), nháp toàn bộ Slide Canva/Google Slides** | **ĐÓNG BĂNG TÍNH NĂNG lúc 22:00** |
| **T6 20/11** | Chạy thử demo 5 lần liên tiếp trên Fuji, lưu tx hash thật | Chạy thử demo 5 lần liên tiếp, kiểm tra ổn định | **Quay video demo chuẩn 2:30–3:00 (cắt nhịp chờ 30s ở đoạn 2:10–2:35), hoàn thiện Slide** | Video & Slide hoàn tất |
| **T7 21/11** | Rà soát `README.md` (gắn địa chỉ Fuji + tx hash thật) | Dự phòng & hỗ trợ kiểm tra cuối | **Mở mọi link (Repo, Slide, Video) ở cửa sổ ẩn danh, xác nhận quyền `tuantqse90`, nộp bài trước 18:00** | **NỘP BÀI TRƯỚC 18:00** |

### Điểm cắt an toàn (Fallback Checkpoints)
- **Cuối T2 (16/11):** Nếu Bậc 1 chưa chạy thật được trên Fuji -> Bỏ Critic A, Lát 2 sang hỗ trợ Lát 1 gỡ x402 trong ngày T3.
- **Cuối T4 (18/11):** Nếu chưa có phiên `Refuted` chạy thật trên Fuji -> Bỏ luồng `Cleared` và tiền cọc phức tạp, tập trung 1 luồng `Refuted` thật sắc nét.
- **Cuối T5 (19/11):** Nếu Bậc 2 vẫn chưa ổn định -> Cắt bỏ Bậc 2, nộp **Bậc 1 (Pay-As-You-Browse qua x402 + `BudgetVault` chặn lệnh ẩn Prompt Injection)** để chắc chắn có sản phẩm chạy thật nộp đúng hạn.

---

## Phần 3: Lộ trình chi tiết cho công việc của bạn — Lát 3 (Agent và trình diễn)

Bạn là người giữ "bộ mặt" của sản phẩm trước ban giám khảo (chiếm trực tiếp 20 điểm Presentation + UI/UX & giúp phô diễn 50 điểm Technical + Avalanche Integration).

### Các đầu việc bạn nắm giữ trong sườn code vừa tạo:
1. **Giao kèo Chủ Nhật (`shared/`):** Đã chốt sẵn `shared/abi/BudgetVault.json`, `shared/abi/ChallengeMarket.json`, `shared/addresses.json`, `shared/types.ts`, và `shared/mocks/payWithBudget.mock.ts`. Bạn không cần chờ Lát 1 hay Lát 2 làm xong contract mới code được Dashboard.
2. **Script phát sự kiện giả (`scripts/mock-events.ts`):** Phát đúng 9 sự kiện theo ABI (`Released`, `Blocked`, `Opened`, `Submitted`, `Refuted`, `Cleared`, `LargeExecuted`) đúng khung giờ kịch bản 3 phút.
3. **Buyer Agent & SSE Stream (`services/buyer-agent/src/index.ts`):**
   - Hiện đã chạy hoàn chỉnh ở chế độ `mock` (tự động fallback nếu Paid APIs/Critics chưa bật).
   - Đến **T3–T4**, khi Lát 1 có hàm `payWithBudget` thật và Lát 2 deploy `ChallengeMarket` lên Fuji, bạn chỉ cần thêm nhánh `DEMO_MODE === "live"` dùng `ethers.Contract` lắng nghe sự kiện thật từ `BudgetVault` & `ChallengeMarket` rồi đẩy qua hàm `pushEvent()` để Dashboard hiển thị y hệt không phải sửa giao diện.
4. **React Dashboard (`apps/dashboard/src/App.tsx`):**
   - Đã có sẵn nút **1-Click Demo**, đồng hồ đếm ngược 30 giây, bảng trạng thái 2 lớp, hộp **Sandbox Counterexample Inspector** làm nổi bật `99.99 != 100.00`, và link Snowtrace Fuji.
   - Đến T4–T5, bạn bổ sung phần đọc event thật từ SSE và tinh chỉnh hiển thị tx hash thật.
5. **Kịch bản 1 lệnh (`scripts/run-demo.ts`), Slide & Video 3 phút:**
   - Tuân thủ tuyệt đối timeline trang 10–11 PDF:
     - `0:00–0:20`: Câu pitch 1 câu + dashboard trống.
     - `0:20–0:45`: Mua 2 báo giá qua x402 (2 dòng `Released` xanh).
     - `0:45–1:00`: Vendor B cài lệnh ẩn -> dòng `Blocked` đỏ rực.
     - `1:00–1:20`: Chọn Vendor A (2 USDC) -> mở phiên #1, đồng hồ 30s chạy.
     - `1:20–1:55`: Critic A miss, Critic B tìm ra `[1, 1, 1]` -> Verifier chứng minh `99.99 != 100`.
     - `1:55–2:10`: `Refuted` -> Critic B nhận `0.22 USDC`, khoản `2 USDC` được cứu trong Vault.
     - `2:10–2:35`: Vendor A giao bản vá v2 -> Phiên #2 `Cleared` -> `LargeExecuted` chuyển `2 USDC` (khi dựng video, cắt bớt đoạn chờ 30s).
     - `2:35–2:50`: Mở Snowtrace Fuji khoe các tx hash và event thật.
     - `2:50–3:00`: Chốt lại câu pitch & tên nhóm.
