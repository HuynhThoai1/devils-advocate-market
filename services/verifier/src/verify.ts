import fs from "node:fs";
import path from "node:path";
import { getAddress, isAddress, type Contract, type Wallet } from "ethers";
import type { VerifyRequest, VerifyResponse } from "../../../shared/types.js";
import { fileHash, signVerdict, witnessHashOf, witnessToString } from "../../../shared/challenge-crypto.js";
import { runHarness } from "./runner.js";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

const STATUS_CLEARED = 2n;

export interface VerifyDeps {
  /** Contract ChallengeMarket da noi voi vi Verifier (de goi resolve). */
  market: Contract;
  wallet: Wallet;
  chainId: bigint;
  marketAddress: string;
  /** Thu muc chua artifact/harness mau, dung khi request khong kem URL. */
  localDir: string;
  /** Tai noi dung file theo URL; co the thay the khi test. */
  fetchBytes?: (url: string) => Promise<Uint8Array>;
}

async function defaultFetchBytes(url: string): Promise<Uint8Array> {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "chi chap nhan URL http hoac https");
  }
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(400, `khong tai duoc ${url}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Lay file theo URL; neu khong co URL thi tim trong thu muc mau file nao khop hash tren chain. */
async function loadByHash(
  label: string,
  url: string | undefined,
  localNames: string[],
  expectedHash: string,
  deps: VerifyDeps
): Promise<Buffer | Uint8Array> {
  if (url) {
    const bytes = await (deps.fetchBytes ?? defaultFetchBytes)(url);
    if (fileHash(bytes) !== expectedHash) throw new HttpError(400, `hash ${label} khong khop tren chain`);
    return bytes;
  }
  for (const name of localNames) {
    const file = path.join(deps.localDir, name);
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file);
    if (fileHash(bytes) === expectedHash) return bytes;
  }
  throw new HttpError(400, `khong co ${label} nao khop hash tren chain (can ${label}Url)`);
}

// Moi lan resolve gui giao dich tu cung mot vi, nen xep hang de tranh trung nonce.
let sendQueue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = sendQueue.then(fn, fn);
  sendQueue = run.catch(() => undefined);
  return run;
}

export async function verifyAndResolve(req: VerifyRequest, deps: VerifyDeps): Promise<VerifyResponse> {
  // 1. Kiem tra dau vao
  if (!req || typeof req !== "object") throw new HttpError(400, "body khong hop le");
  if (!Number.isInteger(Number(req.challengeId)) || Number(req.challengeId) < 0) {
    throw new HttpError(400, "challengeId khong hop le");
  }
  if (typeof req.critic !== "string" || !isAddress(req.critic)) throw new HttpError(400, "critic khong phai dia chi");
  const w = req.witness;
  if (!w || typeof w.total !== "number" || !Array.isArray(w.weights) || !w.weights.every((x) => typeof x === "number")) {
    throw new HttpError(400, "witness phai co dang { total: number, weights: number[] }");
  }
  const id = BigInt(req.challengeId);
  const critic = getAddress(req.critic);

  // 2. Doc phien va bai nop tu chain
  const challenge = await deps.market.challenges(id);
  if (challenge.opener === "0x0000000000000000000000000000000000000000") throw new HttpError(400, "phien khong ton tai");
  if (challenge.status === STATUS_CLEARED) throw new HttpError(409, "phien da Cleared");

  const onChainHash: string = await deps.market.submissions(id, critic);
  if (/^0x0*$/.test(onChainHash)) throw new HttpError(400, "Critic khong co bai nop dang cho phan xu");

  // 3. Doi chieu witnessHash
  const witnessHash = witnessHashOf(critic, witnessToString(w));
  if (witnessHash !== onChainHash) throw new HttpError(400, "witnessHash khong khop bai nop tren chain");

  // 4. Doi chieu hash artifact va harness voi chain
  const [artifactBytes, harnessBytes] = await Promise.all([
    loadByHash("artifact", req.artifactUrl, ["artifact-buggy.js", "artifact-fixed.js"], challenge.artifactHash, deps),
    loadByHash("harness", req.harnessUrl, ["harness.js"], challenge.harnessHash, deps),
  ]);

  // 5. Chay harness. Phan vi du hop le khi harness phat hien artifact SAI. Het gio hoac loi coi nhu ok: true.
  const result = runHarness(Buffer.from(artifactBytes).toString("utf8"), Buffer.from(harnessBytes).toString("utf8"), w);
  const valid = !result.ok;

  // 6. Ky digest, goi resolve, cho 1 xac nhan
  const signature = await signVerdict(deps.wallet, {
    chainId: deps.chainId,
    market: deps.marketAddress,
    challengeId: id,
    critic,
    witnessHash,
    valid,
  });

  const resolveTxHash = await serial(async () => {
    const tx = await deps.market.resolve(id, critic, witnessHash, valid, signature);
    const receipt = await tx.wait(1);
    if (!receipt || receipt.status !== 1) throw new HttpError(502, "giao dich resolve that bai");
    return tx.hash as string;
  });

  return {
    valid,
    witnessHash,
    signature,
    actualOutput: result.output,
    actualSum: result.actualSum,
    expectedTotal: result.expectedTotal,
    reason: result.reason,
    resolveTxHash,
  };
}
