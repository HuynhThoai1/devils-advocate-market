/**
 * Harness: Bo kiem tra do ben mua viet va khoa hash len ChallengeMarket tu dau.
 * Kiem tra 2 tinh chat bat bien (invariants):
 *   1. Khong co phan chia nao bi am (< 0)
 *   2. Tong cac phan chia phai bang dung input.total
 *
 * Input ngoai mien (khong phai bai toan chia thuong hop le) tra ok: true de Critic khong an thuong bang input rac:
 *   - total la so huu han, duong, toi da 2 chu so thap phan (don vi tien te)
 *   - weights la mang khong rong cac so huu han, khong am, co tong duong
 */
function inDomain(total, weights) {
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) return false;
  if (Math.abs(total * 100 - Math.round(total * 100)) > 1e-6) return false;
  if (!Array.isArray(weights) || weights.length === 0) return false;
  let sum = 0;
  for (const w of weights) {
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) return false;
    sum += w;
  }
  return sum > 0 && Number.isFinite(sum);
}

export function check(input, splitFn) {
  const { total, weights } = input || {};
  if (!inDomain(total, weights)) {
    return {
      ok: true,
      output: [],
      actualSum: 0,
      expectedTotal: typeof total === "number" ? total : 0,
      reason: "input ngoai mien",
    };
  }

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
