import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileHash, witnessHashOf, witnessToString } from "../../../shared/challenge-crypto.js";
import { runHarness, runSearch, SHRINK_MAX_STEPS } from "../../verifier/src/runner.js";
import { HttpError } from "../../verifier/src/http-error.js";
import { examplesStrategy, EXAMPLE_INPUTS, FUZZ_MAX_CANDIDATES, fuzzCandidates, fuzzStrategy } from "../src/strategies.js";
import { reviewChallenge, type ReviewDeps } from "../src/review.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(__dirname, "../../../shared/artifacts-sample");
const bytes = (n: string) => new Uint8Array(fs.readFileSync(path.join(dir, n)));
const text = (n: string) => fs.readFileSync(path.join(dir, n), "utf8");

const SEED = 42;
// Voi seed 42 (CRITIC_B_SEED mac dinh) Critic B tim ra loi o LAN THU 1: { total: 602, weights: [9, 7, 2] },
// sau do thu gon con { total: 1, weights: [1, 2] } sau 10 buoc (split(1, [1, 2]) -> [0.33, 0.66], tong 0.99).
const SEED_42_ATTEMPTS = 1;
const SEED_42_ORIGINAL = { total: 602, weights: [9, 7, 2] };
const SEED_42_WITNESS = { total: 1, weights: [1, 2] };
const SEED_42_SHRINK_STEPS = 10;

describe("chien luoc", () => {
  it("Critic A: 5 input chia het co dinh", () => {
    assert.equal(EXAMPLE_INPUTS.length, 5);
    assert.deepEqual(examplesStrategy.candidates().map((c) => c.weights), [[1, 1], [1, 3], [2, 2, 4], [1, 4], [5, 5]]);
    assert.ok(examplesStrategy.candidates().every((c) => c.total === 100));
  });

  it("Critic B: PRNG co seed, lap lai duoc, toi da 2000 ung vien, dung mien", () => {
    const a = fuzzCandidates(SEED);
    assert.equal(a.length, FUZZ_MAX_CANDIDATES);
    assert.deepEqual(a, fuzzCandidates(SEED));
    assert.notDeepEqual(a.slice(0, 20), fuzzCandidates(SEED + 1).slice(0, 20));
    for (const c of a) {
      assert.ok(Number.isInteger(c.total) && c.total >= 1 && c.total <= 1000);
      assert.ok(c.weights.length >= 2 && c.weights.length <= 5);
      assert.ok(c.weights.every((w) => Number.isInteger(w) && w >= 1 && w <= 10));
    }
    assert.equal(fuzzStrategy(SEED).candidates().length, FUZZ_MAX_CANDIDATES);
  });
});

describe("runSearch (mot lan goi vm)", () => {
  const harness = text("harness.js");

  it("Critic A khong tim ra loi tren ban loi; Critic B tim ra voi seed 42", () => {
    const a = runSearch(text("artifact-buggy.js"), harness, examplesStrategy.candidates(), 5000);
    assert.equal(a.foundIndex, -1);
    assert.equal(a.attempts, 5);

    const b = runSearch(text("artifact-buggy.js"), harness, fuzzCandidates(SEED), 5000);
    assert.equal(b.attempts, SEED_42_ATTEMPTS);
    assert.deepEqual(fuzzCandidates(SEED)[b.foundIndex], SEED_42_ORIGINAL);
    assert.equal(b.shrunk, undefined, "khong bat shrink thi khong thu gon");
  });

  it("thu gon: seed 42 tu {602,[9,7,2]} con {1,[1,2]} sau 10 buoc, van lam harness bao sai", () => {
    const buggy = text("artifact-buggy.js");
    const r = runSearch(buggy, harness, fuzzCandidates(SEED), 5000, { shrink: { maxSteps: SHRINK_MAX_STEPS } });
    assert.equal(r.attempts, SEED_42_ATTEMPTS);
    assert.deepEqual(r.shrunk, SEED_42_WITNESS);
    assert.equal(r.shrinkSteps, SEED_42_SHRINK_STEPS);
    assert.equal(runHarness(buggy, harness, r.shrunk!).ok, false);
    // Nho hon goc o ca total, so phan tu va tung weight.
    assert.ok(r.shrunk!.total < SEED_42_ORIGINAL.total && r.shrunk!.weights.length < SEED_42_ORIGINAL.weights.length);
  });

  it("thu gon luon cho ket qua van sai o moi seed va khong vuot gioi han buoc", () => {
    const buggy = text("artifact-buggy.js");
    for (const seed of [1, 7, 42, 2026]) {
      const r = runSearch(buggy, harness, fuzzCandidates(seed), 5000, { shrink: { maxSteps: SHRINK_MAX_STEPS } });
      assert.ok(r.shrunk && runHarness(buggy, harness, r.shrunk).ok === false, `seed ${seed}`);
      assert.ok(r.shrinkSteps! >= 1 && r.shrinkSteps! <= SHRINK_MAX_STEPS);
    }
  });

  it("gioi han buoc thu gon duoc ton trong va ban thu gon dang do van hop le", () => {
    // Artifact luon sai: moi ung vien deu thu gon duoc, nen chi gioi han buoc moi dung lai.
    const alwaysWrong = "export function split() { return []; }";
    const r = runSearch(alwaysWrong, harness, fuzzCandidates(SEED), 5000, { shrink: { maxSteps: 3 } });
    assert.equal(r.shrinkSteps, 3);
    assert.ok(runHarness(alwaysWrong, harness, r.shrunk!).ok === false);
    const full = runSearch(alwaysWrong, harness, fuzzCandidates(SEED), 5000, { shrink: { maxSteps: SHRINK_MAX_STEPS } });
    assert.deepEqual(full.shrunk, { total: 1, weights: [1] });
    assert.ok(full.shrinkSteps! <= SHRINK_MAX_STEPS);
  });

  it("ban sua: khong tim thay thi khong co gi de thu gon", () => {
    const r = runSearch(text("artifact-fixed.js"), harness, fuzzCandidates(SEED), 5000, { shrink: { maxSteps: SHRINK_MAX_STEPS } });
    assert.equal(r.foundIndex, -1);
    assert.equal(r.shrunk, undefined);
  });

  it("ban sua: ca hai khong tim ra loi (2000 ung vien)", () => {
    const fixed = text("artifact-fixed.js");
    const a = runSearch(fixed, harness, examplesStrategy.candidates(), 5000);
    const b = runSearch(fixed, harness, fuzzCandidates(SEED), 5000);
    assert.equal(a.foundIndex, -1);
    assert.equal(b.foundIndex, -1);
    assert.equal(b.attempts, FUZZ_MAX_CANDIDATES);
    assert.equal(b.timedOut, false);
  });

  it("timeout ap cho ca luot", () => {
    const started = Date.now();
    const r = runSearch("export function split() { while (true) {} }", harness, fuzzCandidates(SEED), 300);
    assert.equal(r.timedOut, true);
    assert.equal(r.foundIndex, -1);
    assert.equal(r.attempts, 1);
    assert.ok(Date.now() - started < 2000);
  });

  it("ung vien lam artifact nem loi bi bo qua", () => {
    const flaky = `export function split(total, weights) { if (weights.length === 2) throw new Error("x"); return [total]; }`;
    const r = runSearch(flaky, harness, [{ total: 10, weights: [1, 1] }, { total: 10, weights: [1, 1, 1] }], 1000);
    assert.equal(r.foundIndex, 1); // [total] co do dai khac weights -> harness phat hien
    assert.equal(r.attempts, 2);
  });
});

describe("reviewChallenge", () => {
  const CRITIC = "0x8D96474461aE3dA5Cf50C078A527155eF13cDFDb";
  const HOST = "http://vendor.test:4001";
  const files: Record<string, Uint8Array> = {
    [`${HOST}/artifacts/buggy`]: bytes("artifact-buggy.js"),
    [`${HOST}/artifacts/fixed`]: bytes("artifact-fixed.js"),
    [`${HOST}/artifacts/harness`]: bytes("harness.js"),
  };
  const fetchBytes = async (u: string) => {
    const f = files[u];
    if (!f) throw new Error("404");
    return f;
  };
  const req = (which: "buggy" | "fixed") => ({
    challengeId: 7,
    artifactUrl: `${HOST}/artifacts/${which}`,
    harnessUrl: `${HOST}/artifacts/harness`,
  });
  const base = (strategy = fuzzStrategy(SEED)): ReviewDeps => ({
    name: "Critic test",
    address: CRITIC,
    strategy,
    verifierUrl: "http://verifier.test",
    allowedHosts: ["vendor.test:4001"],
    fetchBytes,
  });

  function fakeChain(over: { artifact?: string; deadlineInMs?: number; status?: bigint } = {}) {
    const calls: string[] = [];
    const chain = {
      address: CRITIC,
      market: {
        challenges: async () => ({
          opener: "0x1111111111111111111111111111111111111111",
          status: over.status ?? 0n,
          deadline: BigInt(Math.floor((Date.now() + (over.deadlineInMs ?? 28000)) / 1000)),
          artifactHash: over.artifact ?? fileHash(bytes("artifact-buggy.js")),
          harnessHash: fileHash(bytes("harness.js")),
        }),
        submissions: async () => "0x" + "0".repeat(64),
        stakeAmount: async () => 20000n,
        getAddress: async () => "0x2222222222222222222222222222222222222222",
        submit: async (id: bigint, wh: string) => {
          calls.push(`submit:${id}:${wh}`);
          return { hash: "0xabc", wait: async () => ({ status: 1 }) };
        },
      },
      usdc: {
        balanceOf: async () => 1_000_000n,
        allowance: async () => 0n,
        approve: async (_s: string, amount: bigint) => {
          calls.push(`approve:${amount}`);
          return { wait: async () => ({ status: 1 }) };
        },
      },
    };
    return { chain: chain as unknown as ReviewDeps["chain"], calls };
  }

  it("chua co chain: Critic B tim ra loi, witnessHash gan dia chi critic, khong nop bai", async () => {
    const r = await reviewChallenge(req("buggy"), base());
    assert.equal(r.found, true);
    assert.deepEqual(r.witness, SEED_42_WITNESS); // nop ban DA THU GON
    assert.equal(r.witnessHash, witnessHashOf(CRITIC, witnessToString(SEED_42_WITNESS)));
    assert.equal(r.attempts, SEED_42_ATTEMPTS);
    assert.equal(r.submitTxHash, undefined);
    // notes ghi attempts va phan vi du goc
    assert.match(r.notes ?? "", new RegExp(`sau ${SEED_42_ATTEMPTS} lan thu`));
    assert.ok((r.notes ?? "").includes(witnessToString(SEED_42_ORIGINAL)), r.notes ?? "");
    assert.ok((r.notes ?? "").includes(witnessToString(SEED_42_WITNESS)), r.notes ?? "");
    assert.match(r.notes ?? "", new RegExp(`${SEED_42_SHRINK_STEPS} buoc`));
  });

  it("Critic A (examples) khong thu gon va ghi chu khong nhac phan vi du goc", async () => {
    const r = await reviewChallenge(req("buggy"), base(examplesStrategy));
    assert.equal(r.found, false);
  });

  it("Critic A tren ban loi va Critic B tren ban sua deu found: false", async () => {
    assert.equal((await reviewChallenge(req("buggy"), base(examplesStrategy))).found, false);
    const b = await reviewChallenge(req("fixed"), base());
    assert.equal(b.found, false);
    assert.equal(b.attempts, FUZZ_MAX_CANDIDATES);
  });

  it("host ngoai allowlist tra 400", async () => {
    await assert.rejects(
      reviewChallenge({ ...req("buggy"), artifactUrl: "http://evil.test/a.js" }, base()),
      (e: unknown) => e instanceof HttpError && e.status === 400
    );
  });

  it("co chain: approve coc, submit, goi Verifier va tra ve ket qua", async () => {
    const { chain, calls } = fakeChain();
    let posted: any;
    const r = await reviewChallenge(req("buggy"), {
      ...base(),
      chain,
      fetchVerify: async (url, body) => {
        posted = { url, body };
        return { ok: true, status: 200, json: async () => ({ valid: true, witnessHash: "0x1", signature: "0x2", resolveTxHash: "0x3" }) };
      },
    });
    assert.equal(r.found, true);
    assert.equal(r.submitTxHash, "0xabc");
    assert.equal(r.verify?.valid, true);
    assert.deepEqual(calls, ["approve:20000", `submit:7:${r.witnessHash}`]);
    assert.equal(posted.url, "http://verifier.test/verify");
    assert.equal(posted.body.critic, CRITIC);
    assert.deepEqual(posted.body.witness, SEED_42_WITNESS);
  });

  it("hash artifact khong khop chain -> found: false (hash mismatch), khong nop bai", async () => {
    const { chain, calls } = fakeChain({ artifact: "0x" + "ab".repeat(32) });
    const r = await reviewChallenge(req("buggy"), { ...base(), chain });
    assert.equal(r.found, false);
    assert.equal(r.reason, "hash mismatch");
    assert.deepEqual(calls, []);
  });

  it("deadline - 5 giay da het: khong tim, khong nop", async () => {
    const { chain, calls } = fakeChain({ deadlineInMs: 3000 });
    const r = await reviewChallenge(req("buggy"), { ...base(), chain });
    assert.equal(r.found, false);
    assert.match(r.notes ?? "", /thoi gian/);
    assert.deepEqual(calls, []);
  });

  it("phien khong con Open -> found: false", async () => {
    const { chain } = fakeChain({ status: 1n });
    const r = await reviewChallenge(req("buggy"), { ...base(), chain });
    assert.equal(r.found, false);
  });

  it("Verifier loi van tra found: true kem ghi chu, khong mat bai nop", async () => {
    const { chain } = fakeChain();
    const r = await reviewChallenge(req("buggy"), {
      ...base(),
      chain,
      fetchVerify: async () => ({ ok: false, status: 500, json: async () => ({ error: "boom" }) }),
    });
    assert.equal(r.found, true);
    assert.equal(r.submitTxHash, "0xabc");
    assert.equal(r.verify, undefined);
    assert.match(r.notes ?? "", /500.*boom/);
    assert.ok((r.notes ?? "").includes(witnessToString(SEED_42_ORIGINAL)), "notes van ghi phan vi du goc");
  });
});
