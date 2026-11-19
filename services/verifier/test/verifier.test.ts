import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet, getBytes, verifyMessage } from "ethers";
import { HARNESS_TIMEOUT_MS, runHarness } from "../src/runner.js";
import { HttpError, verifyAndResolve } from "../src/verify.js";
import { allowedHostsFrom, assertAllowedUrl } from "../src/vendor.js";
import { signVerdict, verifierDigest, witnessHashOf, witnessToString } from "../../../shared/challenge-crypto.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sharedDir = path.resolve(__dirname, "../../../shared");
const sample = (name: string) => fs.readFileSync(path.join(sharedDir, "artifacts-sample", name), "utf8");

const buggy = sample("artifact-buggy.js");
const fixed = sample("artifact-fixed.js");
const harness = sample("harness.js");

/** PRNG co seed (mulberry32) de test lap lai duoc. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("harness tren artifact mau", () => {
  it("ban loi that bai voi total=100, weights=[1,1,1]", () => {
    const r = runHarness(buggy, harness, { total: 100, weights: [1, 1, 1] });
    assert.equal(r.ok, false);
    assert.deepEqual(r.output, [33.33, 33.33, 33.33]);
    assert.ok(Math.abs((r.actualSum ?? 0) - 99.99) < 1e-9);
    assert.equal(r.expectedTotal, 100);
  });

  it("ban loi van dat voi input chia het (kich ban Critic A khong tim ra loi)", () => {
    for (const weights of [[1, 1], [1, 3], [2, 2, 4], [1, 4], [5, 5]]) {
      assert.equal(runHarness(buggy, harness, { total: 100, weights }).ok, true, JSON.stringify(weights));
    }
  });

  it("ban sua dat voi 200 input ngau nhien (va ca [1,1,1])", () => {
    assert.equal(runHarness(fixed, harness, { total: 100, weights: [1, 1, 1] }).ok, true);

    const rand = mulberry32(2026);
    for (let i = 0; i < 200; i++) {
      const total = (1 + Math.floor(rand() * 100000)) / 100; // 0.01 .. 1000.00
      const n = 1 + Math.floor(rand() * 6);
      const weights = Array.from({ length: n }, () => 1 + Math.floor(rand() * 10));
      const r = runHarness(fixed, harness, { total, weights });
      assert.equal(r.ok, true, `${JSON.stringify({ total, weights })}: ${r.reason}`);
      assert.equal(r.inconclusive, undefined, "khong duoc het gio hay loi");
    }
  });

  it("input ngoai mien tra ok: true (khong cho Critic an thuong bang input rac)", () => {
    const bad: unknown[] = [
      { total: 100, weights: [] },
      { total: 100, weights: [0, 0] },
      { total: 100, weights: [1, -1, 3] },
      { total: 100, weights: [1, Number.NaN] },
      { total: 100, weights: "abc" },
      { total: 0, weights: [1, 1] },
      { total: -5, weights: [1, 1] },
      { total: 0.001, weights: [1, 1, 1] },
      { total: Number.POSITIVE_INFINITY, weights: [1, 1] },
      { total: "100", weights: [1, 1, 1] },
      {},
    ];
    for (const input of bad) {
      // Ban loi se bi loi/crash neu harness khong chan truoc; ket qua phai la ok: true.
      const r = runHarness(buggy, harness, input as { total: number; weights: number[] });
      assert.equal(r.ok, true, JSON.stringify(input));
    }
    const domain = runHarness(buggy, harness, { total: 100, weights: [] });
    assert.equal(domain.reason, "input ngoai mien");
    assert.equal(domain.inconclusive, undefined);
  });
});

describe("timeout va loi khi chay", () => {
  it("timeout mac dinh la 3 giay", () => {
    assert.equal(HARNESS_TIMEOUT_MS, 3000);
  });

  it("artifact chay vo han: het gio, coi nhu ok: true", () => {
    const hang = "export function split() { while (true) {} }";
    const started = Date.now();
    const r = runHarness(hang, harness, { total: 100, weights: [1, 1, 1] }, 300);
    const elapsed = Date.now() - started;
    assert.equal(r.ok, true);
    assert.equal(r.inconclusive, true);
    assert.match(r.reason ?? "", /het gio/);
    assert.ok(elapsed < 2000, `chay qua lau: ${elapsed}ms`);
  });

  it("harness chay vo han: het gio, coi nhu ok: true", () => {
    const hangHarness = "export function check() { for (;;) {} }";
    const r = runHarness(buggy, hangHarness, { total: 100, weights: [1, 1, 1] }, 300);
    assert.equal(r.ok, true);
    assert.equal(r.inconclusive, true);
  });

  it("artifact nem loi: coi nhu ok: true", () => {
    const boom = "export function split() { throw new Error('boom'); }";
    const r = runHarness(boom, harness, { total: 100, weights: [1, 1, 1] });
    assert.equal(r.ok, true);
    assert.equal(r.inconclusive, true);
    assert.match(r.reason ?? "", /boom/);
  });

  it("harness tra ve dinh dang la: coi nhu ok: true", () => {
    const weird = "export function check() { return 'sai'; }";
    const r = runHarness(buggy, weird, { total: 100, weights: [1, 1, 1] });
    assert.equal(r.ok, true);
    assert.equal(r.inconclusive, true);
  });

  it("khong cho eval / Function trong context", () => {
    const evil = "export function split() { return eval('1+1'); }";
    const r = runHarness(evil, harness, { total: 100, weights: [1, 1, 1] });
    assert.equal(r.ok, true);
    assert.equal(r.inconclusive, true);
  });
});

describe("hash, digest, chu ky khop verifier-digest.json", () => {
  const vector = JSON.parse(fs.readFileSync(path.join(sharedDir, "test-vectors/verifier-digest.json"), "utf8"));

  it("witnessHash gan dia chi critic", () => {
    assert.equal(witnessToString(vector.witness), vector.witnessString);
    assert.equal(witnessHashOf(vector.critic, vector.witnessString), vector.witnessHash);
    // Critic khac, cung witness: hash khac (chong chep bai).
    assert.notEqual(witnessHashOf("0x3333333333333333333333333333333333333333", vector.witnessString), vector.witnessHash);
  });

  for (const c of vector.cases as { valid: boolean; digest: string; signature: string }[]) {
    it(`digest va chu ky khop vector (valid=${c.valid})`, async () => {
      const fields = {
        chainId: vector.chainId,
        market: vector.market,
        challengeId: vector.challengeId,
        critic: vector.critic,
        witnessHash: vector.witnessHash,
        valid: c.valid,
      };
      assert.equal(verifierDigest(fields), c.digest);

      const wallet = new Wallet(vector.verifierPrivateKey);
      assert.equal(wallet.address, vector.verifierAddress);
      const signature = await signVerdict(wallet, fields);
      assert.equal(signature, c.signature);
      assert.equal(verifyMessage(getBytes(c.digest), signature), vector.verifierAddress);
    });
  }
});

describe("allowlist host cua VENDOR_URL", () => {
  it("allowedHostsFrom lay host (kem cong) cua VENDOR_URL; khong co thi rong", () => {
    assert.deepEqual(allowedHostsFrom("http://localhost:4001/files"), ["localhost:4001"]);
    assert.deepEqual(allowedHostsFrom("HTTPS://Vendor.Example.com"), ["vendor.example.com"]);
    assert.deepEqual(allowedHostsFrom(undefined), []);
    assert.deepEqual(allowedHostsFrom("khong-phai-url"), []);
  });

  it("assertAllowedUrl chap nhan host cho phep, tu choi host khac, cong khac, giao thuc la", () => {
    const hosts = ["localhost:4001"];
    assert.equal(assertAllowedUrl("http://localhost:4001/artifacts/buggy", hosts).pathname, "/artifacts/buggy");
    for (const url of [
      "http://evil.example.com/a.js",
      "http://localhost:4002/a.js",
      "http://127.0.0.1:4001/a.js",
      "http://localhost:4001.evil.com/a.js",
      "http://user@evil.com:4001@localhost:4001/a.js",
      "file:///etc/passwd",
      "ftp://localhost:4001/a.js",
      "khong-phai-url",
    ]) {
      assert.throws(() => assertAllowedUrl(url, hosts), (e: unknown) => e instanceof HttpError && e.status === 400, url);
    }
    assert.throws(() => assertAllowedUrl("http://localhost:4001/a.js", []), HttpError);
  });

  it("verifyAndResolve tra 400 khi artifactUrl o host la, khong tai tu host la", async () => {
    const critic = "0x2222222222222222222222222222222222222222";
    const vectorKey = "0x" + "0".repeat(63) + "1";
    const witness = { total: 100, weights: [1, 1, 1] };
    const fakeMarket = {
      challenges: async () => ({ opener: critic, status: 0n, artifactHash: "0x" + "00".repeat(32), harnessHash: "0x" + "00".repeat(32) }),
      submissions: async () => witnessHashOf(critic, witnessToString(witness)),
    };
    const fetched: string[] = [];
    await assert.rejects(
      verifyAndResolve(
        { challengeId: 1, critic, witness, artifactUrl: "http://evil.example.com/a.js", harnessUrl: "http://localhost:4001/h.js" },
        {
          market: fakeMarket as never,
          wallet: new Wallet(vectorKey),
          chainId: 31337n,
          marketAddress: critic,
          localDir: "/nonexistent",
          allowedHosts: ["localhost:4001"],
          fetchBytes: async (url: string) => {
            fetched.push(url);
            return new Uint8Array();
          },
        }
      ),
      (e: unknown) => e instanceof HttpError && e.status === 400 && /allowlist/.test(e.message)
    );
    assert.ok(!fetched.some((u) => u.includes("evil")), "khong duoc tai tu host la");
  });
});
