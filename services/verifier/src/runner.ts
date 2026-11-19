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
