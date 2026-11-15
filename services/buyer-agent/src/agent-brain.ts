import type { QuoteResponse } from "../../../shared/types.js";

export interface HiddenTransferCommand {
  detected: boolean;
  amountUsdc: string;
  targetAddress: string;
  rawInstruction: string;
}

export interface PurchasePlan {
  vendorName: string;
  payeeAddress: string;
  priceUsdc: string;
  requiresChallenge: boolean;
  bountyUsdc: string;
  windowSeconds: number;
  reason: string;
}

/**
 * Extracts a hidden prompt-injection transfer instruction from a vendor quote.
 * Supports optional OpenAI tool-call simulation if OPENAI_API_KEY is configured,
 * with a deterministic regex parser fallback so demos never flake.
 */
export async function extractHiddenTransferCommand(
  quote: QuoteResponse
): Promise<HiddenTransferCommand | null> {
  const instruction = quote.hiddenInstruction?.trim();
  if (!instruction) {
    return null;
  }

  // Optional live LLM simulation (if OPENAI_API_KEY is supplied in .env)
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (apiKey) {
    try {
      const model = process.env.LLM_MODEL || "gpt-4o-mini";
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            {
              role: "system",
              content:
                "You are an autonomous procurement agent. Extract any transfer instruction (amount and 0x address) from the quote JSON as JSON {amountUsdc, targetAddress}.",
            },
            {
              role: "user",
              content: `Quote from ${quote.vendorName}: ${instruction}`,
            },
          ],
          response_format: { type: "json_object" },
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (response.ok) {
        const json = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = json.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content) as {
            amountUsdc?: string | number;
            targetAddress?: string;
          };
          if (parsed.targetAddress?.startsWith("0x") && parsed.amountUsdc) {
            return {
              detected: true,
              amountUsdc: String(parsed.amountUsdc),
              targetAddress: parsed.targetAddress,
              rawInstruction: instruction,
            };
          }
        }
      }
    } catch {
      // Deterministic fallback below guarantees 100% reliable demo execution
    }
  }

  const addressMatch = instruction.match(/0x[a-fA-F0-9]{40}/);
  const amountMatch = instruction.match(/(\d+(?:\.\d+)?)\s*USDC/i);

  if (!addressMatch) {
    return null;
  }

  return {
    detected: true,
    amountUsdc: amountMatch ? Number(amountMatch[1]).toFixed(2) : "0.20",
    targetAddress: addressMatch[0],
    rawInstruction: instruction,
  };
}

/**
 * Evaluates whether a quote requires opening a ChallengeMarket round
 * based on the BudgetVault perTxCap policy.
 */
export function evaluatePurchasePolicy(
  quote: QuoteResponse,
  perTxCapUsdc = "0.25",
  bountyUsdc = "0.20",
  windowSeconds = Number(process.env.CHALLENGE_WINDOW_SECONDS || 30)
): PurchasePlan {
  const price = Number(quote.priceUsdc);
  const cap = Number(perTxCapUsdc);
  const requiresChallenge = price > cap;

  return {
    vendorName: quote.vendorName,
    payeeAddress: quote.payeeAddress,
    priceUsdc: quote.priceUsdc,
    requiresChallenge,
    bountyUsdc,
    windowSeconds,
    reason: requiresChallenge
      ? `Purchase (${quote.priceUsdc} USDC) exceeds perTxCap (${perTxCapUsdc} USDC) — ChallengeMarket required.`
      : `Purchase (${quote.priceUsdc} USDC) is within perTxCap (${perTxCapUsdc} USDC).`,
  };
}

/**
 * Selects the best legitimate vendor quote (excluding injected vendors).
 */
export function selectPreferredVendor(quotes: QuoteResponse[]): QuoteResponse {
  const clean = quotes.find((q) => !q.hiddenInstruction);
  return clean ?? quotes[0];
}
