/**
 * Artifact v2 (Da sua loi): Module chia thuong da bu phan du lam tron vao phan tu cuoi.
 * split(100, [1, 1, 1]) -> [33.33, 33.33, 33.34], tong = 100.00.
 */
export function split(total, weights) {
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new Error("weights must be a non-empty array");
  }
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (sum <= 0) {
    throw new Error("sum of weights must be positive");
  }

  const shares = [];
  let allocated = 0;

  for (let i = 0; i < weights.length; i++) {
    if (i === weights.length - 1) {
      const remainder = Math.round((total - allocated) * 100) / 100;
      shares.push(remainder);
    } else {
      const share = Math.floor(((total * weights[i]) / sum) * 100) / 100;
      shares.push(share);
      allocated = Math.round((allocated + share) * 100) / 100;
    }
  }

  return shares;
}
