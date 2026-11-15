/**
 * Artifact v1 (Co loi lam tron): Module chia thuong do Vendor A giao.
 * Vi du loi: split(100, [1, 1, 1]) -> [33.33, 33.33, 33.33], tong = 99.99 != 100.
 */
export function split(total, weights) {
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new Error("weights must be a non-empty array");
  }
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (sum <= 0) {
    throw new Error("sum of weights must be positive");
  }

  return weights.map((w) => {
    const raw = (total * w) / sum;
    return Math.floor(raw * 100) / 100;
  });
}
