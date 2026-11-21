import type { CriticReviewResponse, VerifyResponse } from "../../../shared/types.js";

/** Ket qua phien phan bien theo Verifier: chi `valid === true` moi la Refuted. */
export type ChallengeOutcome = "refuted" | "rejected" | "unknown";

export function challengeOutcome(verify: VerifyResponse | null | undefined): ChallengeOutcome {
  if (!verify) return "unknown";
  if (verify.valid === true) return "refuted";
  if (verify.valid === false) return "rejected";
  return "unknown";
}

/**
 * Critic da THU that su va khong tim ra loi? found:false cung duoc tra khi Critic khong thu duoc
 * (het gio, hash khong khop, phien khong con Open...), nen can attempts > 0 va ghi chu "Khong tim thay loi".
 */
export function reviewedCleanly(res: CriticReviewResponse | null | undefined): { clean: boolean; why: string } {
  if (!res) return { clean: false, why: "khong co phan hoi" };
  if (res.found) return { clean: false, why: "Critic tim ra phan vi du tren ban sua" };
  if (typeof res.attempts !== "number" || res.attempts <= 0 || !/^Khong tim thay loi/.test(res.notes ?? "")) {
    return { clean: false, why: res.reason || res.notes || "Critic khong thu duoc" };
  }
  return { clean: true, why: res.notes ?? "" };
}
