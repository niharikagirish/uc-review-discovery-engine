import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import {
  AuthenticationError,
  ConfigurationError,
  GatewayError,
  PaymentRequiredError,
  RateLimitError,
  TimeoutError,
  streamChatCompletion,
} from "@lovable.dev/ai-gateway";

import {
  buildReviewRecord,
  reviewSubmissionSchema,
  validateReviewAnalysisResponse,
} from "@/lib/review-analysis";
import { REVIEW_SYSTEM_PROMPT } from "@/lib/review-system-prompt.server";
import {
  clientKeyFromHeaders,
  GLOBAL_RULE,
  PER_CLIENT_RULE,
  SlidingWindowLimiter,
} from "@/lib/server-rate-limit";

const ANALYSIS_TIMEOUT_MS = 45_000;
const MAX_OUTPUT_TOKENS = 4_000;

const perClientLimiter = new SlidingWindowLimiter(PER_CLIENT_RULE);
const globalLimiter = new SlidingWindowLimiter(GLOBAL_RULE);

export type ReviewAnalysisCallResult =
  | {
      ok: true;
      rawResponse: string;
      validation: ReturnType<typeof validateReviewAnalysisResponse>;
    }
  | { ok: false; message: string };

function rateLimitMessage(waitMs: number): string {
  const seconds = Math.ceil(waitMs / 1000);
  return `Too many analyses right now. Please try again in ${seconds} second${seconds === 1 ? "" : "s"}.`;
}

export const analyzeReview = createServerFn({ method: "POST" })
  .validator((input) => reviewSubmissionSchema.parse(input))
  .handler(async ({ data }): Promise<ReviewAnalysisCallResult> => {
    const now = Date.now();
    const clientKey = clientKeyFromHeaders((name) => getRequestHeader(name));
    const clientWait = perClientLimiter.take(clientKey, now);
    if (clientWait > 0) return { ok: false, message: rateLimitMessage(clientWait) };
    const globalWait = globalLimiter.take("all", now);
    if (globalWait > 0) return { ok: false, message: rateLimitMessage(globalWait) };

    const record = buildReviewRecord(data);

    try {
      const stream = await streamChatCompletion(
        {
          model: "google/gemini-3.1-flash-lite",
          messages: [
            { role: "system", content: REVIEW_SYSTEM_PROMPT },
            { role: "user", content: JSON.stringify(record) },
          ],
          temperature: 0.1,
          max_tokens: MAX_OUTPUT_TOKENS,
        },
        { signal: AbortSignal.timeout(ANALYSIS_TIMEOUT_MS) },
      );

      let rawResponse = "";
      let finishReason: unknown = null;
      for await (const event of stream) {
        const choice = event.choices?.[0];
        const content = choice?.delta?.content;
        if (typeof content === "string") rawResponse += content;
        if (choice?.finish_reason) finishReason = choice.finish_reason;
      }

      if (finishReason !== null && finishReason !== "stop") {
        // "length" means the answer hit the token cap; "content_filter" means it was blocked.
        console.error(`Review analysis ended early: finish_reason=${String(finishReason)}.`);
      }

      return {
        ok: true,
        rawResponse,
        validation: validateReviewAnalysisResponse(rawResponse, record),
      };
    } catch (error) {
      console.error("Review analysis failed:", error);

      if (error instanceof PaymentRequiredError) {
        return {
          ok: false,
          message: "Lovable AI credits are unavailable right now. Please try again later.",
        };
      }

      if (error instanceof RateLimitError) {
        return {
          ok: false,
          message: "The analysis service is busy. Please wait a moment before trying again.",
        };
      }

      if (error instanceof ConfigurationError || error instanceof AuthenticationError) {
        return {
          ok: false,
          message:
            "The analysis service is not set up correctly, so retrying will not help. Please contact the site owner.",
        };
      }

      if (
        error instanceof TimeoutError ||
        (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))
      ) {
        return {
          ok: false,
          message:
            "The analysis took too long. Your review is still in the form; please try again.",
        };
      }

      if (error instanceof GatewayError) {
        return {
          ok: false,
          message:
            "The analysis could not be completed. Your review is still in the form; please try again.",
        };
      }

      return {
        ok: false,
        message: "Something went wrong while analysing the review. Your text is still in the form.",
      };
    }
  });
