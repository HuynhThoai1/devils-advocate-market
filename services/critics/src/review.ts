import fs from "node:fs";
import path from "node:path";
import { getAddress, type Contract } from "ethers";
import type { CriticReviewRequest, CriticReviewResponse, SplitWitness, VerifyResponse } from "../../../shared/types.js";
import { fileHash, witnessHashOf, witnessToString } from "../../../shared/challenge-crypto.js";
import { runHarness, runSearch, SHRINK_MAX_STEPS } from "../../verifier/src/runner.js";
import { HttpError } from "../../verifier/src/http-error.js";
import { assertAllowedUrl, createSerialQueue, fetchVendorBytes } from "../../verifier/src/vendor.js";
import type { Strategy } from "./strategies.js";

const STATUS_OPEN = 0n;
/** Chua lai cho nop bai truoc deadline (muc 8.4): timeout ca luot tim = deadline - 5 giay. */
export const DEADLINE_MARGIN_MS = 5000;
/** Tran thoi gian cua mot luot tim, ke ca khi deadline con xa. */
export const DEFAULT_SEARCH_MAX_MS = 20000;

export interface ChainDeps {
  market: Contract;
  /** Hop dong USDC (ERC-20) dung de approve tien coc. */
  usdc: Contract;
  /** Dia chi Critic (vi dang ky tx) */
  address: string;
}

export interface ReviewDeps {
  name: string;
  address: string;
  strategy: Strategy;
  /** Khong co chain = che do chi tim (chua cau hinh ChallengeMarket): khong submit, khong goi Verifier. */
  chain?: ChainDeps;
  verifierUrl: string;
  allowedHosts: string[];
  searchMaxMs?: number;
  /** Thay the khi test. */
  fetchBytes?: (url: string) => Promise<Uint8Array>;
  now?: () => number;
  fetchVerify?: (url: string, body: unknown) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>;
}

// Approve + submit gui tu cung mot vi nen xep hang de tranh trung nonce.
const serial = createSerialQueue();

async function loadFile(url: string, deps: ReviewDeps): Promise<Uint8Array> {
  assertAllowedUrl(url, deps.allowedHosts);
  return (deps.fetchBytes ?? ((u: string) => fetchVendorBytes(u, deps.allowedHosts)))(url);
}

export async function reviewChallenge(req: CriticReviewRequest, deps: ReviewDeps): Promise<CriticReviewResponse> {
  const base = { criticName: deps.name, criticAddress: deps.address };
  const notFound = (notes: string, extra: Record<string, unknown> = {}) =>
    ({ ...base, found: false, challengeId: req?.challengeId, notes, ...extra }) as CriticReviewResponse;

  if (!req || !Number.isInteger(Number(req.challengeId)) || Number(req.challengeId) < 0) {
    throw new HttpError(400, "challengeId khong hop le");
  }
  if (typeof req.artifactUrl !== "string" || typeof req.harnessUrl !== "string") {
    throw new HttpError(400, "thieu artifactUrl hoac harnessUrl");
  }
  const id = BigInt(req.challengeId);
  const now = deps.now ?? Date.now;

  // 1. Doc phien tren chain (neu co): phai Open, con han, Critic chua nop.
  let deadlineMs: number | undefined;
  let challenge: any;
  let stake = 0n;
  if (deps.chain) {
    challenge = await deps.chain.market.challenges(id);
    if (challenge.opener === "0x0000000000000000000000000000000000000000") return notFound("phien khong ton tai");
    if (challenge.status !== STATUS_OPEN) return notFound("phien khong con Open");
    deadlineMs = Number(challenge.deadline) * 1000;
    const existing: string = await deps.chain.market.submissions(id, deps.chain.address);
    if (!/^0x0*$/.test(existing)) return notFound("Critic nay da nop bai cho phien nay");
    stake = await deps.chain.market.stakeAmount();
  }

  // 2. Tai artifact va harness (chi tu host trong allowlist), doi chieu hash voi chain.
  const [artifactBytes, harnessBytes] = await Promise.all([loadFile(req.artifactUrl, deps), loadFile(req.harnessUrl, deps)]);
  if (challenge && (fileHash(artifactBytes) !== challenge.artifactHash || fileHash(harnessBytes) !== challenge.harnessHash)) {
    return notFound("hash mismatch", { reason: "hash mismatch" });
  }
  const artifactCode = Buffer.from(artifactBytes).toString("utf8");
  const harnessCode = Buffer.from(harnessBytes).toString("utf8");

  // 3. Tim phan vi du trong MOT lan goi vm. Timeout ca luot = min(deadline - 5s, tran).
  const maxMs = deps.searchMaxMs ?? DEFAULT_SEARCH_MAX_MS;
  const budgetMs = deadlineMs === undefined ? maxMs : Math.min(maxMs, deadlineMs - now() - DEADLINE_MARGIN_MS);
  if (budgetMs <= 0) return notFound("khong du thoi gian truoc deadline de tim phan vi du");

  const candidates = deps.strategy.candidates();
  const search = runSearch(
    artifactCode,
    harnessCode,
    candidates,
    budgetMs,
    deps.strategy.shrink ? { shrink: { maxSteps: SHRINK_MAX_STEPS } } : {}
  );
  if (search.foundIndex < 0) {
    const why = search.timedOut
      ? `het gio sau ${budgetMs}ms (da thu ${search.attempts} ung vien)`
      : search.error
        ? `loi khi tim: ${search.error}`
        : `Khong tim thay loi sau ${search.attempts} ung vien (${deps.strategy.name}).`;
    return notFound(why, { attempts: search.attempts });
  }

  // 4. Chay lai MOT lan qua runner thuong de chac chan truoc khi nop: uu tien ban da thu gon,
  //    neu khong tai lap duoc thi quay ve phan vi du goc.
  const original: SplitWitness = candidates[search.foundIndex];
  let witness: SplitWitness = original;
  let shrinkNote = "";
  if (search.shrunk && !runHarness(artifactCode, harnessCode, search.shrunk).ok) {
    witness = search.shrunk;
    shrinkNote = ` Phan vi du goc ${witnessToString(original)} da thu gon con ${witnessToString(witness)} sau ${search.shrinkSteps} buoc.`;
  } else if (runHarness(artifactCode, harnessCode, original).ok) {
    return notFound("ung vien khong tai lap duoc khi chay lai, bo qua", { attempts: search.attempts });
  }
  const foundNote = `Tim thay sau ${search.attempts} lan thu (${deps.strategy.name}).${shrinkNote}`;

  const critic = getAddress(deps.address);
  const witnessHash = witnessHashOf(critic, witnessToString(witness));
  const found = { ...base, found: true, challengeId: req.challengeId, witnessHash, witness, attempts: search.attempts };

  if (!deps.chain) {
    return { ...found, notes: `${foundNote} Chua cau hinh ChallengeMarket: chi tim, khong nop bai.` } as CriticReviewResponse;
  }

  // 5. Approve tien coc, submit.
  const { market, usdc } = deps.chain;
  const submitTxHash = await serial(async () => {
    const balance: bigint = await usdc.balanceOf(critic);
    if (balance < stake) throw new HttpError(502, `khong du USDC de dat coc (${balance} < ${stake})`);
    if (stake > 0n) {
      const allowance: bigint = await usdc.allowance(critic, await market.getAddress());
      if (allowance < stake) {
        await (await usdc.approve(await market.getAddress(), stake)).wait(1);
      }
    }
    try {
      const tx = await market.submit(id, witnessHash);
      await tx.wait(1);
      return tx.hash as string;
    } catch (err) {
      throw new HttpError(502, `submit that bai: ${(err as Error).message}`);
    }
  });

  // 6. Goi Verifier /verify (Verifier se goi resolve).
  let verify: VerifyResponse | undefined;
  let notes = `${foundNote} Da nop bai va gui sang Verifier.`;
  try {
    const post =
      deps.fetchVerify ??
      ((url: string, body: unknown) =>
        fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const res = await post(`${deps.verifierUrl}/verify`, {
      challengeId: Number(req.challengeId),
      critic,
      witness,
      artifactUrl: req.artifactUrl,
      harnessUrl: req.harnessUrl,
    });
    const body = await res.json();
    if (res.ok) verify = body as VerifyResponse;
    else notes = `${foundNote} Da nop bai nhung Verifier tra loi HTTP ${res.status}: ${body?.error ?? "khong ro"}`;
  } catch (err) {
    notes = `${foundNote} Da nop bai nhung khong goi duoc Verifier: ${(err as Error).message}`;
  }

  return { ...found, submitTxHash, verify, notes } as CriticReviewResponse;
}

/** Doc ABI ChallengeMarket dung chung. */
export function loadMarketAbi(sharedDir: string) {
  return JSON.parse(fs.readFileSync(path.join(sharedDir, "abi/ChallengeMarket.json"), "utf8"));
}
