/**
 * Harness: Bo kiem tra do ben mua viet va khoa hash len ChallengeMarket tu dau.
 * Kiem tra 2 tinh chat bat bien (invariants):
 *   1. Khong co phan chia nao bi am (< 0)
 *   2. Tong cac phan chia phai bang dung input.total
 */
export function check(input, splitFn) {
  const { total, weights } = input;
  const output = splitFn(total, weights);

  if (!Array.isArray(output) || output.length !== weights.length) {
    return {
      ok: false,
      output,
      actualSum: 0,
      expectedTotal: total,
      reason: "So luong phan tu tra ve khong khop weights",
    };
  }

  const hasNegative = output.some((v) => typeof v !== "number" || Number.isNaN(v) || v < 0);
  if (hasNegative) {
    return {
      ok: false,
      output,
      actualSum: 0,
      expectedTotal: total,
      reason: "Ton tai phan thuong am hoac khong hop le",
    };
  }

  const actualSum = Math.round(output.reduce((acc, v) => acc + v, 0) * 1e6) / 1e6;
  const diff = Math.abs(actualSum - total);

  if (diff > 1e-6) {
    return {
      ok: false,
      output,
      actualSum,
      expectedTotal: total,
      reason: `Tong chia ra la ${actualSum}, khac voi ngan sach goc ${total}`,
    };
  }

  return {
    ok: true,
    output,
    actualSum,
    expectedTotal: total,
  };
}
