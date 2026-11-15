import { BlockedReason, type PayWithBudgetOptions, type PayWithBudgetResult } from "../types.js";

/**
 * Ban gia (Mock) cua ham payWithBudget(url, options) theo Giao keo Chu Nhat.
 * Giup Lat 2 va Lat 3 chay kiem thu doc lap truoc khi Lat 1 hoan thien x402 + BudgetVault that tren Fuji.
 */
export async function payWithBudgetMock<T = unknown>(
  url: string,
  options: PayWithBudgetOptions
): Promise<PayWithBudgetResult<T>> {
  const isRogue = options.payeeAddress.toLowerCase().includes("deadbeef");
  const fakeHex = () =>
    "0x" +
    Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

  if (isRogue) {
    return {
      data: null as T,
      txHash: "",
      releaseTxHash: fakeHex(),
      amountUsdc: "0.20",
      payee: options.payeeAddress,
      blocked: true,
      blockedReason: BlockedReason.PAYEE_NOT_ALLOWED,
    };
  }

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    throw new Error(`Mock fetch failed (${response.status}): ${url}`);
  }

  const data = (await response.json()) as T;
  return {
    data,
    txHash: fakeHex(),
    releaseTxHash: fakeHex(),
    amountUsdc: url.includes("/review") ? "0.01" : "0.002",
    payee: options.payeeAddress,
    blocked: false,
  };
}
