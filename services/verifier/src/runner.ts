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
}

/**
 * Chay CA LUOT tim phan vi du trong MOT lan goi vm (khong tao context cho tung ung vien).
 * Timeout ap cho ca luot. Ung vien lam artifact nem loi bi bo qua (khong chung minh duoc loi).
 */
export function runSearch(
  artifactCode: string,
  harnessCode: string,
  candidates: SplitWitness[],
  timeoutMs: number
): SearchOutcome {
  const context = vm.createContext(
    { candidatesJson: JSON.stringify(candidates), attempts: 0, foundIndex: -1 },
    { codeGeneration: { strings: false, wasm: false } }
  );
  const state = context as Record<string, number>;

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
}`,
      context,
      { timeout: timeoutMs }
    );
    return { foundIndex: state.foundIndex, attempts: state.attempts, timedOut: false };
  } catch (err) {
    const message = (err as Error)?.message ?? String(err);
    return {
      foundIndex: state.foundIndex,
      attempts: state.attempts,
      timedOut: /timed out/i.test(message),
      error: /timed out/i.test(message) ? undefined : message,
    };
  }
}
