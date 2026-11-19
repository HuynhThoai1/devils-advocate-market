import vm from "node:vm";
import type { SplitWitness } from "../../../shared/types.js";

/**
 * Chay harness tren artifact bang node:vm.
 *
 * KHONG phai sandbox an toan: node:vm khong chong duoc ma doc hai co y thoat khoi context.
 * Chi dung cho artifact va harness do nhom tu viet / da khoa hash tren chain.
 *
 * Quy tac "khong chung minh duoc loi": het gio (timeout), loi khi chay, hoac ket qua khong dung dinh dang
 * deu tra ve ok: true. Chi khi harness tra ve ok === false thi Critic moi thang.
 */

export const HARNESS_TIMEOUT_MS = 3000;

export interface HarnessResult {
  ok: boolean;
  output?: number[];
  actualSum?: number;
  expectedTotal?: number;
  reason?: string;
}

export interface RunOutcome extends HarnessResult {
  /** true neu ok: true chi vi het gio hoac loi, khong phai vi harness cho dat. */
  inconclusive?: boolean;
}

/** `export function x` -> `function x` de nap thang vao context (artifact/harness la ES module don gian). */
function stripExports(code: string): string {
  return code.replace(/\bexport\s+function\s+/g, "function ");
}

export function runHarness(
  artifactCode: string,
  harnessCode: string,
  witness: SplitWitness,
  timeoutMs: number = HARNESS_TIMEOUT_MS
): RunOutcome {
  const context = vm.createContext(
    { witnessJson: JSON.stringify(witness) },
    { codeGeneration: { strings: false, wasm: false } }
  );

  try {
    vm.runInContext(
      `${stripExports(artifactCode)}
${stripExports(harnessCode)}
this.verdictJson = JSON.stringify(check(JSON.parse(witnessJson), split));`,
      context,
      { timeout: timeoutMs }
    );
    const verdict = JSON.parse(String((context as Record<string, unknown>).verdictJson)) as HarnessResult | null;
    if (!verdict || typeof verdict.ok !== "boolean") {
      return { ok: true, inconclusive: true, reason: "harness tra ve dinh dang khong hop le" };
    }
    return verdict;
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    const timedOut = /timed out/i.test(message);
    return {
      ok: true,
      inconclusive: true,
      reason: timedOut ? `het gio sau ${timeoutMs}ms` : `loi khi chay: ${message}`,
    };
  }
}

export interface SearchOutcome {
  /** Chi so ung vien dau tien lam harness tra ok: false, hoac -1 neu khong co. */
  foundIndex: number;
  /** So ung vien da thu (tinh ca ung vien dang chay khi het gio). */
  attempts: number;
  timedOut: boolean;
  /** Loi khong the chay lan tim (vd artifact khong nap duoc). */
  error?: string;
  /** Phan vi du da thu gon (chi khi bat shrink va co foundIndex >= 0). Van lam harness bao sai. */
  shrunk?: SplitWitness;
  /** So buoc thu gon da dung (moi buoc = mot lan chay harness tren ung vien thu gon). */
  shrinkSteps?: number;
}

export interface SearchOptions {
  /** Bat buoc thu gon sau khi tim thay: toi da `maxSteps` lan chay harness, cung trong lan goi vm. */
  shrink?: { maxSteps: number };
}

export const SHRINK_MAX_STEPS = 200;

/**
 * Chay CA LUOT tim phan vi du trong MOT lan goi vm (khong tao context cho tung ung vien).
 * Timeout ap cho ca luot, ke ca buoc thu gon (het gio giua chung van giu ban thu gon tot nhat da co).
 * Ung vien lam artifact nem loi bi bo qua (khong chung minh duoc loi).
 *
 * Thu gon: lap lai, nhan ung vien nho hon dau tien ma harness van bao sai, theo thu tu
 *   1. bo bot mot phan tu cua weights, 2. giam total (ve 1, mot nua, tru 1), 3. giam tung weight (ve 1, mot nua, tru 1).
 * total va weight luon la so nguyen >= 1.
 */
export function runSearch(
  artifactCode: string,
  harnessCode: string,
  candidates: SplitWitness[],
  timeoutMs: number,
  options: SearchOptions = {}
): SearchOutcome {
  const context = vm.createContext(
    {
      candidatesJson: JSON.stringify(candidates),
      shrinkMax: options.shrink?.maxSteps ?? 0,
      attempts: 0,
      foundIndex: -1,
      shrunkJson: "",
      shrinkSteps: 0,
    },
    { codeGeneration: { strings: false, wasm: false } }
  );
  const state = context as Record<string, any>;

  const collect = (): Pick<SearchOutcome, "foundIndex" | "attempts" | "shrunk" | "shrinkSteps"> => ({
    foundIndex: state.foundIndex,
    attempts: state.attempts,
    ...(state.shrunkJson ? { shrunk: JSON.parse(state.shrunkJson) as SplitWitness, shrinkSteps: state.shrinkSteps } : {}),
  });

  try {
    vm.runInContext(
      `${stripExports(artifactCode)}
${stripExports(harnessCode)}
const cands = JSON.parse(candidatesJson);
for (let i = 0; i < cands.length; i++) {
  this.attempts = i + 1;
  let r;
  try { r = check(cands[i], split); } catch (e) { continue; }
  if (r && r.ok === false) { this.foundIndex = i; break; }
}
if (shrinkMax > 0 && this.foundIndex >= 0) {
  const fails = (c) => {
    try { const r = check(JSON.parse(JSON.stringify(c)), split); return !!r && r.ok === false; } catch (e) { return false; }
  };
  let cur = JSON.parse(JSON.stringify(cands[this.foundIndex]));
  this.shrunkJson = JSON.stringify(cur);
  let steps = 0;
  const tryAccept = (c) => {
    if (steps >= shrinkMax) return false;
    steps++;
    this.shrinkSteps = steps;
    if (!fails(c)) return false;
    cur = c;
    this.shrunkJson = JSON.stringify(cur);
    return true;
  };
  const smaller = (v) => [1, Math.floor(v / 2), v - 1].filter((x, k, a) => x >= 1 && x < v && a.indexOf(x) === k);
  let improved = true;
  while (improved && steps < shrinkMax) {
    improved = false;
    for (let k = 0; k < cur.weights.length && cur.weights.length > 1 && !improved; k++) {
      const w = cur.weights.slice(); w.splice(k, 1);
      improved = tryAccept({ total: cur.total, weights: w });
    }
    if (improved) continue;
    for (const t of smaller(cur.total)) {
      if (tryAccept({ total: t, weights: cur.weights.slice() })) { improved = true; break; }
    }
    if (improved) continue;
    for (let k = 0; k < cur.weights.length && !improved; k++) {
      for (const v of smaller(cur.weights[k])) {
        const w = cur.weights.slice(); w[k] = v;
        if (tryAccept({ total: cur.total, weights: w })) { improved = true; break; }
      }
    }
  }
}`,
      context,
      { timeout: timeoutMs }
    );
    return { ...collect(), timedOut: false };
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    const timedOut = /timed out/i.test(message);
    return { ...collect(), timedOut, error: timedOut ? undefined : message };
  }
}
