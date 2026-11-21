import { test } from "node:test";
import assert from "node:assert/strict";
import { challengeOutcome, reviewedCleanly } from "../src/outcome.js";

const base = { criticName: "c", criticAddress: "0x0" };
const verify = (valid: boolean) => ({ valid, witnessHash: "0x", signature: "0x" });

test("chi valid === true moi la refuted", () => {
  assert.equal(challengeOutcome(verify(true)), "refuted");
});
test("valid === false la rejected (bai bi bac), khong phai refuted", () => {
  assert.equal(challengeOutcome(verify(false)), "rejected");
});
test("khong co ket qua Verifier la unknown", () => {
  assert.equal(challengeOutcome(null), "unknown");
  assert.equal(challengeOutcome(undefined), "unknown");
});
test("Critic thu that va khong thay loi la sach", () => {
  const r = reviewedCleanly({ ...base, found: false, attempts: 2000, notes: "Khong tim thay loi sau 2000 ung vien (fuzz)." });
  assert.equal(r.clean, true);
});
test("found: true tren ban sua khong sach", () => {
  assert.equal(reviewedCleanly({ ...base, found: true, attempts: 1 }).clean, false);
});
test("found: false nhung khong thu duoc (het gio, hash mismatch, thieu phan hoi) khong tinh la sach", () => {
  assert.equal(reviewedCleanly({ ...base, found: false, attempts: 12, notes: "het gio sau 300ms (da thu 12 ung vien)" }).clean, false);
  assert.equal(reviewedCleanly({ ...base, found: false, notes: "hash mismatch", reason: "hash mismatch" }).clean, false);
  assert.equal(reviewedCleanly({ ...base, found: false, notes: "khong du thoi gian truoc deadline de tim phan vi du" }).clean, false);
  assert.equal(reviewedCleanly(null).clean, false);
});
