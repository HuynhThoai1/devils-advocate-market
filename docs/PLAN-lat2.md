# Kế hoạch triển khai lát 2: lớp phản biện

Tài liệu này dành cho Claude Code. Đặt nó ở `docs/PLAN-lat2.md` trong repo `devils-advocate-market`, rồi bắt đầu phiên Claude Code bằng câu lệnh ở mục "Cách dùng" cuối file.

## 0. Bối cảnh

Dự án: **Devil's Advocate Market**, dự thi Team1 Vietnam UniHack (Avalanche). Trước khi một AI agent tiêu một khoản tiền lớn, nó treo thưởng cho bất kỳ agent nào chứng minh được quyết định đó sai. Bằng chứng phải là một **phản ví dụ chạy lại được**, không phải ý kiến.

Hệ thống chia ba lát. Lát 2 (tài liệu này) là **lớp phản biện**:

| Thành phần | Việc |
| --- | --- |
| `ChallengeMarket.sol` | Giữ tiền thưởng USDC, nhận bài nộp của Critic, trả thưởng theo chữ ký Verifier, hoàn thưởng khi hết hạn mà không ai bác được |
| Verifier | Chạy lại phản ví dụ trong tiến trình con, ký kết quả, gọi `resolve` |
| Critic A, Critic B | Dịch vụ phản biện. A chạy các ví dụ có sẵn (không tìm ra lỗi). B dò ngẫu nhiên có seed (tìm ra lỗi) |
| Vendor | Server tĩnh phục vụ artifact và harness |
| Artifact, harness mẫu | Module chia thưởng bản lỗi và bản sửa, cùng bộ kiểm tra |
| `run-challenge.mjs` | Script chạy trọn một phiên Refuted và một phiên Cleared |

Lát 1 (BudgetVault, x402, Paid APIs) và lát 3 (Buyer Agent, dashboard) do người khác làm. **Không sửa mã của hai lát đó.**

Mạng: Avalanche Fuji C-Chain, chainId `43113`, RPC `https://api.avax-test.network/ext/bc/C/rpc`. USDC trên Fuji: `0x5425890298aed601595a70AB815c96711a31Bc65`, 6 chữ số thập phân.

Hạn nộp bài: 23:59 thứ Bảy 21/11/2026. Nhóm định nộp trước 18:00 thứ Bảy.

## 1. Quy tắc cho Claude Code

1. **Khám phá trước, viết sau.** Phase 0 chỉ đọc repo và báo cáo. Nếu cấu trúc hoặc công cụ có sẵn khác với tài liệu này (Hardhat thay vì Foundry, CommonJS thay vì ESM, thư mục khác), **theo repo**, rồi ghi lại chỗ khác biệt.
2. **Không đổi giao kèo** ở mục 2 khi chưa có người xác nhận. Được phép **thêm** hàm view và trường trả về, không được **đổi** hay **xóa** những gì đã có.
3. **Bí mật:** khóa riêng chỉ nằm trong `.env`. Kiểm tra `.env` có trong `.gitignore` trước commit đầu tiên. Không bao giờ in khóa riêng ra terminal, log hay file khác.
4. **Hỏi trước** khi chạy bất kỳ lệnh nào gửi giao dịch lên Fuji (deploy, chạy script e2e trên Fuji). Chạy thoải mái trên anvil cục bộ.
5. **Git:** làm trên nhánh `feat/lat2-challenge-market`. Commit nhỏ theo từng phase. Mô tả PR viết bằng tiếng Việt. Không push lên `main`.
6. **Không tạo file thừa:** không file backup, không `*.Zone.Identifier`, không thư mục output tạm trong repo.
7. Mỗi phase kết thúc bằng phần **"Xong khi"**. Chạy lệnh kiểm tra, báo kết quả thật, rồi dừng chờ xác nhận trước khi sang phase sau.

## 2. Giao kèo với hai lát còn lại

### 2.1 ABI của ChallengeMarket (đã chốt với nhóm)

```solidity
enum Status { Open, Refuted, Cleared }

struct Challenge {
    address opener;
    address refundTo;
    address payee;
    uint256 amount;
    bytes32 artifactHash;
    bytes32 harnessHash;
    uint256 bounty;
    uint64  deadline;
    Status  status;
}

function open(address refundTo, address payee, uint256 amount,
              bytes32 artifactHash, bytes32 harnessHash,
              uint256 bounty, uint64 window) external returns (uint256 id);
function submit(uint256 id, bytes32 witnessHash) external;
function resolve(uint256 id, address critic, bytes32 witnessHash,
                 bool valid, bytes calldata verifierSig) external;
function finalize(uint256 id) external;
function statusOf(uint256 id) external view returns (Status);

event Opened(uint256 indexed id, address indexed opener, uint256 bounty, uint64 deadline);
event Submitted(uint256 indexed id, address indexed critic, bytes32 witnessHash);
event Refuted(uint256 indexed id, address indexed critic, uint256 payout);
event Rejected(uint256 indexed id, address indexed critic);
event Cleared(uint256 indexed id);
```

Hàm được **thêm** (không phá giao kèo): `getChallenge(uint256 id) returns (Challenge)`, `submissionOf(uint256 id, address critic) returns (bytes32 witnessHash, bool resolved)`, `challengeCount()`, và các biến public `usdc`, `verifier`, `criticStake`.

BudgetVault của lát 1 chỉ đọc `statusOf` và `getChallenge` (để lấy `opener`, `payee`, `amount`).

### 2.2 Giao kèo HTTP

| Dịch vụ | Endpoint | Vào | Ra |
| --- | --- | --- | --- |
| Critic | `POST /review` | `{ challengeId, artifactUrl, harnessUrl }` | `{ found, witnessHash, submitTx?, verify? }` |
| Verifier | `POST /verify` | `{ challengeId, critic, witness }` | `{ valid, signature, resolveTx? }` |
| Vendor | `GET /files/:name` | | Nội dung file |

`found` và `witnessHash` là bắt buộc theo giao kèo. Các trường có dấu `?` là thêm.

### 2.3 Artifact, harness, hash

- Artifact là một file ES module, export `split(total, weights)` trả về mảng số tiền.
- Harness là một file ES module, export `check(input, artifact)` trả về `{ ok: boolean, detail: string }`. `artifact` là đối tượng module của artifact do runner nạp vào.
  - Giao kèo gốc ghi `check(input)`. Tham số thứ hai là phần mở rộng để runner truyền artifact vào. **Báo nhóm về thay đổi này.**
- `artifactHash` và `harnessHash` là `keccak256` của **byte nội dung file** (`ethers.keccak256(fs.readFileSync(path))`).

### 2.4 Phản ví dụ và chữ ký

- `witness` là một chuỗi JSON, ví dụ `{"total":100,"weights":[1,1,1]}`. Hash luôn tính trên **đúng chuỗi được gửi**, không parse lại rồi stringify.
- `witnessHash` gắn với địa chỉ Critic để chép bài vô ích:
  ```js
  witnessHash = ethers.solidityPackedKeccak256(["address", "string"], [critic, witness]);
  ```
- Digest mà Verifier ký, phải khớp từng byte giữa Solidity và JS:
  ```solidity
  bytes32 digest = keccak256(abi.encode(block.chainid, address(this), id, critic, witnessHash, valid));
  address signer = ECDSA.recover(MessageHashUtils.toEthSignedMessageHash(digest), verifierSig);
  ```
  ```js
  const digest = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256", "address", "uint256", "address", "bytes32", "bool"],
    [chainId, marketAddress, id, critic, witnessHash, valid]));
  const signature = await verifierWallet.signMessage(ethers.getBytes(digest));
  ```

## 3. Thiết kế chi tiết ChallengeMarket

Constructor: `constructor(IERC20 usdc, address verifier, uint256 criticStake)`. Demo: `criticStake = 20_000` (0,02 USDC).

Dùng OpenZeppelin v5: `SafeERC20`, `ECDSA`, `MessageHashUtils`, `ReentrancyGuard`. Theo thứ tự kiểm tra, cập nhật trạng thái, rồi mới chuyển tiền.

| Hàm | Điều kiện | Tác dụng |
| --- | --- | --- |
| `open` | `bounty > 0`, `window > 0`, `refundTo != 0` | Kéo `bounty` USDC từ `msg.sender` (cần approve trước). `opener = msg.sender`, `deadline = now + window`, `status = Open`. Phát `Opened` |
| `submit` | Phiên `Open`, `now < deadline`, Critic này chưa nộp cho phiên này | Kéo `criticStake` từ Critic. Lưu `witnessHash`, tăng `pendingCount`. Phát `Submitted` |
| `resolve` | Bài nộp tồn tại, chưa phân xử, `witnessHash` khớp bản đã lưu, chữ ký là của `verifier` | Đánh dấu đã phân xử, giảm `pendingCount`, rồi xem bảng dưới |
| `finalize` | Phiên `Open`, `now >= deadline`, `pendingCount == 0` | `status = Cleared`, trả `bounty` về `refundTo`. Phát `Cleared` |

Kết quả của `resolve`:

| `valid` | Trạng thái phiên | Tác dụng |
| --- | --- | --- |
| true | `Open` | `status = Refuted`. Trả `bounty + criticStake` cho Critic. Phát `Refuted(id, critic, payout)` |
| true | đã `Refuted` | Chỉ trả lại `criticStake` cho Critic (đã có người thắng trước). Không phát `Refuted` lần hai |
| false | bất kỳ | Tịch thu `criticStake`, chuyển về `refundTo`. Phát `Rejected` |

Ghi chú:
- `resolve` gọi được sau `deadline`, miễn bài nộp được gửi trước `deadline`.
- `resolve` ai gọi cũng được, vì quyền nằm ở chữ ký. Trong demo, chính Verifier gọi.
- Dùng custom error (`error NotOpen(); error DeadlinePassed(); ...`) để log dễ đọc.

## 4. Cấu trúc thư mục đề xuất

Điều chỉnh theo cấu trúc đã có trong repo.

```
contracts/
  src/ChallengeMarket.sol
  test/ChallengeMarket.t.sol
  test/mocks/MockUSDC.sol          # dùng lại nếu lát 1 đã có
  script/DeployChallengeMarket.s.sol
services/challenge/                # package Node riêng của lát 2
  package.json                     # "type": "module", ethers v6, express, dotenv
  .env.example
  lib/config.mjs                   # đọc .env, shared/addresses.json, shared/abi/
  lib/hash.mjs                     # fileHash, witnessHash, verifierDigest
  lib/runner.mjs                   # chạy harness trong tiến trình con, có timeout
  lib/runner-child.mjs
  lib/market.mjs                   # đối tượng contract ethers, helper approve
  artifacts/split-buggy.mjs
  artifacts/split-fixed.mjs
  artifacts/harness-split.mjs
  vendor/server.mjs                # GET /files/:name
  verifier/server.mjs              # POST /verify
  critic/server.mjs                # POST /review, chọn chiến lược bằng CRITIC_STRATEGY
  critic/strategies/examples.mjs   # Critic A
  critic/strategies/fuzz.mjs       # Critic B, PRNG có seed
  scripts/gen-wallets.mjs
  scripts/export-abi.mjs           # ghi shared/abi/ChallengeMarket.json
  scripts/run-challenge.mjs        # e2e: --network local|fuji --scenario refuted|cleared|both
  test/*.test.mjs                  # node --test
shared/
  abi/ChallengeMarket.json
  addresses.json                   # thêm khóa "ChallengeMarket", giữ nguyên các khóa khác
```

## 5. Các phase

### Phase 0: khám phá và chuẩn bị (khoảng 30 phút)

- Đọc README, `shared/`, `contracts/`, `services/`, `.gitignore`, `CLAUDE.md` nếu có, và 20 commit gần nhất.
- Báo cáo: công cụ contract (Foundry hay Hardhat), phiên bản Node, cấu trúc `shared/`, lát 1 đã có `MockUSDC` chưa, có xung đột nào với tài liệu này không.
- Tạo nhánh `feat/lat2-challenge-market`.
- Viết `services/challenge/scripts/gen-wallets.mjs`: tạo 4 ví (OPENER, CRITIC_A, CRITIC_B, VERIFIER), ghi khóa riêng vào `services/challenge/.env`, **chỉ in địa chỉ**. Tạo `.env.example` không chứa khóa thật.

**Xong khi:** có báo cáo khám phá, nhánh mới, `.env` nằm trong `.gitignore`, in ra 4 địa chỉ ví để người dùng nạp tiền.

Việc của người dùng sau phase này: nạp vào mỗi ví khoảng 0,1 AVAX testnet. Nạp vào OPENER khoảng 1 USDC, và vào mỗi ví Critic khoảng 0,1 USDC.

### Phase 1: ChallengeMarket và test (khoảng 2 giờ)

- Nếu repo dùng Foundry: `forge install OpenZeppelin/openzeppelin-contracts`, remapping `@openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/`.
- Viết contract đúng mục 2.1 và mục 3.
- Test tối thiểu, dùng `MockUSDC` 6 chữ số thập phân và `vm.sign` cho chữ ký:
  - [ ] `open` kéo đúng `bounty`, đặt đúng `deadline`, phát `Opened`
  - [ ] `submit` bị từ chối sau `deadline`, khi phiên không `Open`, và khi Critic nộp lần hai
  - [ ] Phản ví dụ hợp lệ trả `bounty + criticStake` cho Critic, phiên thành `Refuted`
  - [ ] Phản ví dụ không hợp lệ tịch thu cọc về `refundTo`, phát `Rejected`
  - [ ] Hợp lệ lần hai sau khi đã `Refuted` chỉ hoàn cọc
  - [ ] `resolve` từ chối chữ ký không phải của Verifier, chữ ký của phiên khác, chữ ký cho Critic khác, `witnessHash` không khớp, và phân xử hai lần
  - [ ] `finalize` thất bại trước `deadline` và khi còn bài chờ phân xử. Sau đó trả `bounty` về `refundTo`, phiên thành `Cleared`
- Thêm một test xác nhận digest trong Solidity khớp với digest JS ở mục 2.4: dùng một vector cố định, ghi kết quả mong đợi vào cả test Solidity và test JS ở phase 3.

**Xong khi:** `forge test` chạy xanh. Dán số test đạt và tên test vào báo cáo.

### Phase 2: deploy lên Fuji và bàn giao ABI (khoảng 30 phút)

- Script deploy đọc `USDC_ADDRESS`, `VERIFIER_ADDRESS`, `CRITIC_STAKE` từ env.
- **Hỏi người dùng trước khi broadcast.**
- Sau khi deploy: ghi địa chỉ vào `shared/addresses.json` (thêm khóa, giữ nguyên khóa khác), xuất ABI ra `shared/abi/ChallengeMarket.json`.
- Thử verify mã nguồn trên explorer của Fuji (Routescan). Nếu lệnh verify không chạy được sau hai lần thử, bỏ qua và ghi chú vào README, không tốn thêm thời gian.

**Xong khi:** có địa chỉ contract trên Fuji, `statusOf(0)` gọi được qua RPC (revert hoặc trả giá trị đều được, miễn contract phản hồi), ABI và địa chỉ đã commit. **Báo người dùng gửi địa chỉ cho lát 1 và lát 3 ngay**, vì cả hai đang chờ.

### Phase 3: artifact, harness, runner, Verifier (khoảng 2 giờ)

Artifact và harness:
- `split-buggy.mjs`: chia theo tỷ lệ và làm tròn xuống từng phần tới 2 chữ số thập phân. Với `total = 100, weights = [1,1,1]`, kết quả là `[33.33, 33.33, 33.33]`.
- `split-fixed.mjs`: tính bằng đơn vị cent nguyên, chia phần dư theo phương pháp phần dư lớn nhất. Tổng luôn bằng `total`.
- `harness-split.mjs`: đổi từng phần sang cent bằng `Math.round(x * 100)`, kiểm tra tổng cent bằng `total * 100` và không phần nào âm. Từ chối input không hợp lệ (weights rỗng, tổng weights bằng 0, total không phải số dương) bằng `{ ok: true, detail: "input ngoài miền" }`, để Critic không ăn thưởng bằng input rác.

Runner:
- `runner.mjs` tạo tiến trình con chạy `runner-child.mjs`, truyền đường dẫn artifact, harness và chuỗi witness. Timeout 3 giây, `--max-old-space-size=128`. Hết giờ hoặc lỗi thì coi như `ok: true` (không chứng minh được lỗi).
- Đây **không phải sandbox an toàn**. Chỉ dùng cho artifact do nhóm tự viết. Ghi rõ trong README.

Verifier `POST /verify`:
1. Đọc `getChallenge(id)` và `submissionOf(id, critic)` từ chain.
2. Tính lại `witnessHash` từ `critic` và `witness`, đối chiếu với bản on-chain. Không khớp thì trả 400.
3. Tải artifact và harness theo tên file đã biết (`VENDOR_URL`), đối chiếu `keccak256` với `artifactHash`, `harnessHash`. Không khớp thì trả 400.
4. Chạy runner. `valid = !result.ok`.
5. Ký digest theo mục 2.4, gọi `resolve`, chờ 1 xác nhận, trả `{ valid, signature, resolveTx }`.

Vendor: server tĩnh, phục vụ `services/challenge/artifacts/` ở `GET /files/:name`.

Test JS (`node --test`):
- [ ] Bản lỗi thất bại với `[1,1,1]`, bản sửa đạt với 200 input ngẫu nhiên
- [ ] Runner trả `ok: true` khi artifact chạy vô hạn (timeout)
- [ ] Digest JS khớp vector cố định của phase 1, chữ ký phục hồi đúng địa chỉ Verifier

**Xong khi:** test JS chạy xanh. Trên anvil, gọi tay `/verify` với một bài nộp hợp lệ thì phiên thành `Refuted`.

### Phase 4: Critic A và Critic B (khoảng 1,5 giờ)

Một codebase, hai tiến trình, chọn chiến lược bằng `CRITIC_STRATEGY` và cổng bằng `PORT`. Khóa riêng mỗi Critic khác nhau.

`POST /review`:
1. Tải artifact và harness từ URL, đối chiếu hash với chain. Không khớp thì trả `{ found: false, reason: "hash mismatch" }`.
2. Chạy chiến lược tìm phản ví dụ trong **một** tiến trình con cho cả lượt tìm (thêm hàm `runSearch` vào runner), không tạo một tiến trình cho mỗi ứng viên: 2.000 lần khởi tiến trình sẽ vượt cửa sổ 30 giây. Timeout của cả lượt là `deadline - 5 giây`. Khi tìm thấy, chạy lại ứng viên đó một lần qua `runner` thường để chắc chắn trước khi nộp.
3. Không tìm thấy thì trả `{ found: false }`.
4. Tìm thấy thì approve `criticStake`, gọi `submit(id, witnessHash)`, rồi gọi Verifier `/verify`. Trả `{ found: true, witnessHash, submitTx, verify }`.

Chiến lược:
- `examples` (Critic A): chạy 5 input chia hết, ví dụ `total=100` với `[1,1]`, `[1,3]`, `[2,2,4]`, `[1,4]`, `[5,5]`. Với bản lỗi vẫn ra `found: false`, đúng kịch bản demo.
- `fuzz` (Critic B): PRNG có seed cố định (`FUZZ_SEED`, ví dụ mulberry32). Thử `total` trong khoảng 1 đến 1000, độ dài weights từ 2 đến 5, mỗi weight từ 1 đến 10. Giới hạn 2.000 ứng viên. Với seed đã chọn, ghi lại số lần thử tới khi gặp lỗi để demo lặp lại được.

Hook x402 cho lát 1: export `app` từ `critic/server.mjs` và để sẵn một chỗ gắn middleware bị khóa bằng biến `X402_ENABLED`. **Không tự cài x402.** Lát 1 sẽ gắn phí 0,01 USDC vào `/review`.

**Xong khi:** trên anvil, Critic A trả `found: false` và Critic B trả `found: true` với bản lỗi. Cả hai trả `found: false` với bản sửa.

### Phase 5: e2e trên anvil rồi Fuji (khoảng 1,5 giờ)

`scripts/run-challenge.mjs --network local|fuji --scenario refuted|cleared|both`:
1. Trên local: khởi anvil, deploy `MockUSDC` và `ChallengeMarket`, mint USDC cho các ví. Trên Fuji: dùng địa chỉ trong `shared/addresses.json`.
2. Khởi Vendor, Verifier, Critic A, Critic B (hoặc dùng các tiến trình đang chạy nếu biến `SERVICES_RUNNING=1`).
3. **refuted:** OPENER approve rồi `open` với bản lỗi, `bounty = 200_000` (0,2 USDC), `window = 30`. Gọi `/review` tới hai Critic. Chờ phiên thành `Refuted`.
4. **cleared:** như trên với bản sửa. Không ai tìm ra lỗi. Chờ quá `deadline` rồi gọi `finalize`. Chờ phiên thành `Cleared`.
5. In bảng tóm tắt: id phiên, trạng thái, số dư trước và sau của từng ví, và link explorer cho từng tx (`https://testnet.snowtrace.io/tx/<hash>` khi chạy Fuji).

`refundTo` mặc định là OPENER. Khi BudgetVault của lát 1 đã deploy, đổi sang địa chỉ vault bằng cờ `--refund-to`.

**Xong khi:** chạy trên anvil 3 lần liên tiếp không lỗi. Sau khi người dùng đồng ý, chạy `both` trên Fuji một lần và dán các link tx.

### Phase 6: tài liệu và bàn giao (khoảng 30 phút)

- Thêm phần "Lát 2: lớp phản biện" vào README: cách chạy, biến môi trường, địa chỉ contract, link tx demo, các giới hạn đã biết (một Verifier, runner không phải sandbox an toàn, chỉ nhận claim có harness).
- Mở PR mô tả bằng tiếng Việt: đã làm gì, giao kèo nào được thêm (`getChallenge`, `submissionOf`, tham số thứ hai của `check`), lát 1 và lát 3 cần làm gì để nối vào.

**Xong khi:** PR mở, README cập nhật.

## 6. Thứ tự cắt nếu thiếu giờ

Cắt từ trên xuống, giữ nguyên những gì còn lại:

1. Verify mã nguồn trên explorer
2. Hook x402 trong Critic (lát 1 có thể bỏ phí kiểm tra trong demo)
3. Critic A (demo chỉ còn một Critic)
4. Tiền cọc và tịch thu (deploy với `criticStake = 0`, giữ nguyên ABI)

Không cắt: `open`, `submit`, `resolve` có chữ ký, `finalize`, Verifier, Critic B, một phiên `Refuted` trên Fuji.

**Mốc dừng cứng:** nếu đến **18:00 thứ Sáu 20/11** vẫn chưa có một phiên `Refuted` trên Fuji, báo nhóm để quyết định có bỏ bậc 2 không.

## 7. Cách dùng với Claude Code

1. Lưu file này vào `docs/PLAN-lat2.md` trong repo, commit lên nhánh `feat/lat2-challenge-market`.
2. Mở Claude Code ở thư mục gốc repo, bật plan mode (Shift+Tab hai lần), rồi gửi:

> Đọc docs/PLAN-lat2.md. Làm Phase 0 theo đúng mục 1 và mục 5, rồi dừng lại báo cáo những gì trong repo khác với kế hoạch. Không làm phase sau khi tôi chưa xác nhận.

3. Sau mỗi phase, đọc báo cáo, chạy lại lệnh kiểm tra trong "Xong khi" nếu cần, rồi gõ "Làm Phase N".

## 8. Điều chỉnh theo repo

Các quyết định dưới đây **thay thế** những chỗ mâu thuẫn trong các mục 1 đến 7. Các phase sau làm theo mục này. Quyết định ngày 19/11/2026, sau Phase 0.

### 8.1 Công cụ và cấu trúc

- Theo repo: **Hardhat + TypeScript**. Sửa `services/verifier` và `services/critics`, **không tạo `services/challenge`**. Không dùng Foundry, `forge`, `anvil`.
- Test contract viết bằng Hardhat (TypeScript), chạy bằng `npm run contracts:test`. Chạy cục bộ trên mạng `hardhat` hoặc `npx hardhat node`, thay cho anvil.
- Nhánh làm việc là nhánh hiện tại `feat/challenge-market` (không tạo `feat/lat2-challenge-market`). Vẫn không push lên `main`.
- Khóa riêng nằm trong `.env` ở **gốc repo**, dùng tên biến có sẵn (`CRITIC_A_PRIVATE_KEY`, `CRITIC_B_PRIVATE_KEY`, `VERIFIER_PRIVATE_KEY`, `BUYER_AGENT_PRIVATE_KEY`). Tạo bằng `npx tsx scripts/gen-wallets.ts` (chỉ tạo khóa còn thiếu, không ghi đè, chỉ in địa chỉ). Không có ví OPENER: **Buyer Agent là bên mở phiên**.
- `.gitignore` đã chặn `*:Zone.Identifier`.

### 8.2 ChallengeMarket

- Sửa file hiện có `contracts/src/ChallengeMarket.sol`. **Giữ nguyên mọi biến public và chữ ký hàm** (`challenges`, `submissions`, `nextId`, `stakeAmount`, `pendingCount`, `open`, `submit`, `resolve`, `finalize`, `statusOf`) vì `BudgetVault` đang dùng.
- Sửa `resolve`: sau khi phiên đã `Refuted`, bài hợp lệ thì hoàn `stakeAmount` cho Critic (không phát `Refuted` lần hai), bài không hợp lệ thì tịch thu cọc về `refundTo` (phát `Rejected`). Vẫn xóa bài nộp và giảm `pendingCount` để không phân xử hai lần.
- Thêm `ReentrancyGuard` (OpenZeppelin v5).
- **Không** thêm custom error, `getChallenge`, `submissionOf` (bỏ khỏi mục 2.1 và mục 3). Vẫn dùng `require` kèm chuỗi như hiện tại.
- Mọi thay đổi ABI phải cập nhật `shared/abi/ChallengeMarket.json`.

### 8.3 Witness, harness, artifact

- `witness` giữ dạng **object** như `shared/types.ts`, không đổi thành chuỗi JSON.
- Gắn `witnessHash` với địa chỉ Critic: `solidityPackedKeccak256(["address","string"], [critic, JSON.stringify(witness)])`. Kết quả kiểm tra lát 3 (Phase 0): buyer-agent **không tự tính lại** `witnessHash`, chỉ đọc từ phản hồi của Critic (`services/buyer-agent/src/index.ts`); chỉ có chuỗi mô tả trong `scripts/mock-events.ts` ghi `keccak256({...})`. Vì vậy được phép đổi cách tính. Báo nhóm trước khi merge.
- Harness giữ `check(input, splitFn)` (tham số thứ hai là **hàm split**) và các trường trả về hiện có. Chỉ thêm nhánh trả `ok: true` cho input ngoài miền: `total` hữu hạn, dương, tối đa 2 chữ số thập phân; `weights` là mảng không rỗng các số hữu hạn, không âm, tổng dương (Phase 3 siết thêm "không âm" và "tối đa 2 chữ số thập phân" để Critic B không ăn thưởng trên bản sửa bằng input rác). Artifact giữ như repo (`shared/artifacts-sample/`).

### 8.4 Verifier và Critic

- Verifier giữ `node:vm`, **thêm timeout 3 giây**. Thêm đối chiếu `keccak256` của artifact và harness với `artifactHash`, `harnessHash` trên chain, và gọi `resolve` sau khi ký.
- Hash và digest dùng chung nằm ở `shared/challenge-crypto.ts` (`fileHash`, `witnessHashOf`, `verifierDigest`, `signVerdict`); Critic ở Phase 4 import lại, không tự tính. Vector cố định: `shared/test-vectors/verifier-digest.json`.
- `VerifyResponse` thêm trường tùy chọn `resolveTxHash`. Verifier đọc RPC từ `RPC_URL` (nếu có), nếu không thì `AVALANCHE_FUJI_RPC_URL`; chainId lấy từ RPC, không lấy từ env.
- Critic giữ cấu trúc hiện có (`CRITIC_MODE=A|B` chọn danh tính, khóa và cổng 4002/4003; seed `CRITIC_B_SEED`). `CRITIC_STRATEGY=examples|fuzz` chọn chiến lược, mặc định A = `examples`, B = `fuzz`. Một lượt tìm chạy trong một lần gọi vm (`runSearch` ở `services/verifier/src/runner.ts`), timeout cả lượt = `min(deadline - 5 giây, 20 giây)`; tìm thấy thì chạy lại ứng viên qua `runHarness`, rồi `approve` cọc, `submit`, gọi Verifier `/verify`.
- Verifier và Critic chỉ tải artifact/harness từ host của `VENDOR_URL` (so sánh theo `host:cổng`, `localhost` khác `127.0.0.1`); host khác trả 400 (Verifier) hoặc lỗi 400 (Critic).
- Thu gọn (shrinking, chỉ chiến lược `fuzz`): sau khi tìm ra phản ví dụ, `runSearch` thu gọn ngay trong cùng lần gọi vm, tối đa `SHRINK_MAX_STEPS = 200` bước (mỗi bước = một lần chạy harness trên ứng viên thu gọn). Thứ tự thử: bỏ bớt một phần tử của `weights`, giảm `total` (về 1, một nửa, trừ 1), giảm từng weight (về 1, một nửa, trừ 1); nhận ứng viên nhỏ hơn đầu tiên mà harness vẫn báo sai, lặp đến khi không giảm được nữa. Hết giờ giữa chừng thì giữ bản thu gọn tốt nhất đã có. Critic nộp **bản đã thu gọn** (đã chạy lại qua `runHarness`; không tái lập được thì quay về bản gốc); `notes` ghi số lần thử, phản ví dụ gốc, bản thu gọn và số bước.
- Kết quả Critic B với seed mặc định `CRITIC_B_SEED=42` trên bản lỗi: tìm ra lỗi ở **lần thử thứ 1** với `{ "total": 602, "weights": [9, 7, 2] }`, thu gọn còn `{ "total": 1, "weights": [1, 2] }` sau **10 bước** (`split(1, [1, 2])` ra `[0.33, 0.66]`, tổng 0,99). Các seed khác: seed 1 lần 3, còn `{1,[1,2]}` sau 14 bước; seed 7 lần 1, còn `{1,[1,2]}` sau 23 bước; seed 2026 lần 2, còn `{ "total": 111, "weights": [3, 1, 1] }` sau 14 bước (thu gọn tham lam nên có thể dừng ở cực tiểu địa phương). Không còn là `{ total: 100, weights: [1,1,1] }` như README/dashboard mô tả. Trên bản sửa, 2.000 ứng viên không tìm ra lỗi.
- Lát 3 hiện tự gọi Verifier `/verify` sau `/review` của Critic B (`services/buyer-agent/src/index.ts`). Vì Critic đã nộp bài và gọi Verifier, lần gọi thứ hai sẽ trả 400 ("không có bài nộp đang chờ"). Lát 3 nên đọc `verify` trong phản hồi `/review` thay vì gọi lại.
- `shared/types.ts`: **chỉ được thêm trường tùy chọn**, không đổi hay xóa trường đã có.

### 8.5 Các chỗ cần nhớ khi làm theo

- Phase 2 và Phase 5 dùng `contracts/scripts/deploy.ts` của Hardhat thay cho script Foundry. `deploy.ts` hiện đọc `BUYER_AGENT_ADDRESS`, `VERIFIER_ADDRESS`, `USDC_FUJI_ADDRESS` từ env và ghi vào `shared/addresses.json` (khóa `contracts.challengeMarket`). Deploy lên Fuji vẫn phải hỏi trước.
- `DEPLOYER_PRIVATE_KEY` vẫn là placeholder. Cần có khóa deployer có AVAX trước Phase 2.

### 8.6 Triển khai và chạy thử trên Fuji (20/11/2026)

- **ChallengeMarket:** [`0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c`](https://testnet.snowtrace.io/address/0x204Ab1cF2E4a9bCD57BDf74b3F5F38576a28B03c#code). Tham số: USDC Fuji `0x5425890298aed601595a70AB815c96711a31Bc65`, verifier `0xA965306Fe7266a160CC28E9f6fd138f1498EeB8B`, `stakeAmount = 20000`. Deploy bằng `contracts/scripts/deploy-challenge-market.ts`, tx [`0xbba712…a6bb`](https://testnet.snowtrace.io/tx/0xbba71214cb2243232ec678e8b509046505063956a72fb163060a119fa911a6bb).
- **Verify mã nguồn:** thành công ở lần thử thứ 2 trên Routescan (lần 1 treo quá 170 giây không có kết quả). Cấu hình ở `contracts/hardhat.config.ts` (`etherscan.customChains`); lệnh: `npx hardhat verify --network avalancheFuji <địa chỉ> <usdc> <verifier> 20000` chạy trong `contracts/`.
- **Chạy `run-challenge --network fuji --confirm-fuji --scenario both --refund-to <Buyer Agent>`, một lần, tất cả kiểm tra đạt.** `refundTo` là ví Buyer Agent `0xFA8C282195b845C96D53E3EBD72166f444f170cd` vì BudgetVault chưa deploy. Phản ví dụ Critic B nộp: `{"total":1,"weights":[1,2]}` (thu gọn từ `{602,[9,7,2]}`).

| Kịch bản | Bước | Giao dịch |
| --- | --- | --- |
| Refuted (phiên #1, bản lỗi) | Buyer Agent `approve` USDC | [0x5aeef6…5b62](https://testnet.snowtrace.io/tx/0x5aeef64cb281ced277b8f7724ab4aeb9144b3ce45170b00a3e6fc074d7475b62) |
| | `open` (bounty 0,20 USDC, cửa sổ 30 giây) | [0xd4a930…4ff55](https://testnet.snowtrace.io/tx/0xd4a9300116733d964f9e1033404f41b3f65c177b2afd7c839b0311330094ff55) |
| | Critic B `approve` cọc 0,02 USDC | [0x9faf23…bc2a](https://testnet.snowtrace.io/tx/0x9faf23b4de479aaf19b7cd910ed4a13847c7ef5491edc3cac6fb901cb991bc2a) |
| | Critic B `submit` | [0x5db2f6…a4f3](https://testnet.snowtrace.io/tx/0x5db2f61fdef8f5ee5236076d3d3877b21073a10481a3ea7d25d1036b53a6a4f3) |
| | Verifier `resolve` (valid = true, phiên thành Refuted) | [0xd016f5…a1c8](https://testnet.snowtrace.io/tx/0xd016f5f54e186de60f837d20fff857d5566544b9cf18dfbba9a89259dcc3a1c8) |
| Cleared (phiên #2, bản sửa) | Buyer Agent `approve` USDC | [0x0aeef8…a51d](https://testnet.snowtrace.io/tx/0x0aeef87efdcc87575d3571563addc3de8aa1cc7a25ce87577c0d3a4347d5a51d) |
| | `open` | [0xd2e6ec…aa25b](https://testnet.snowtrace.io/tx/0xd2e6ec3a3ffaefa3dfa692c88a7d5c95be999543d03c1d051d07067fdf3aa25b) |
| | `finalize` sau deadline (phiên thành Cleared) | [0xfa36cc…4c90](https://testnet.snowtrace.io/tx/0xfa36ccdb4cb553cfa8ffd9bb13e2004a035c04106061660aafeed3d0824e4c90) |

Số dư USDC (Refuted): Buyer Agent 20,0 → 19,8; Critic B 40,0 → 40,2; Critic A và Verifier không đổi; hợp đồng về 0. Cleared: không ví nào đổi (bounty về lại Buyer Agent).

Các ví Fuji vẫn chưa nộp cho lát 1 và lát 3: gửi địa chỉ ChallengeMarket ở trên, và lát 3 cần đọc `verify` trong phản hồi `/review` thay vì tự gọi lại `/verify` (xem 8.4).
