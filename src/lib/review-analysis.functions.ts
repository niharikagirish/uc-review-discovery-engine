import { createServerFn } from "@tanstack/react-start";
import {
  GatewayError,
  PaymentRequiredError,
  RateLimitError,
  streamChatCompletion,
} from "@lovable.dev/ai-gateway";

import {
  buildReviewRecord,
  reviewSubmissionSchema,
  validateReviewAnalysisResponse,
} from "@/lib/review-analysis";
import { REVIEW_SYSTEM_PROMPT } from "@/lib/review-system-prompt.server";

export type ReviewAnalysisCallResult =
  | {
      ok: true;
      rawResponse: string;
      validation: ReturnType<typeof validateReviewAnalysisResponse>;
    }
  | { ok: false; message: string };

export const analyzeReview = createServerFn({ method: "POST" })
  .validator((input) => reviewSubmissionSchema.parse(input))
  .handler(async ({ data }): Promise<ReviewAnalysisCallResult> => {
    const record = buildReviewRecord(data);

    try {
      const stream = await streamChatCompletion({
        model: "google/gemini-3.1-flash-lite",
        messages: [
          { role: "system", content: REVIEW_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(record) },
        ],
        temperature: 0.1,
      });

      let rawResponse = "";
      for await (const event of stream) {
        const content = event.choices?.[0]?.delta?.content;
        if (typeof content === "string") rawResponse += content;
      }

      return {
        ok: true,
        rawResponse,
        validation: validateReviewAnalysisResponse(rawResponse, record),
      };
    } catch (error) {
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

      if (error instanceof GatewayError) {
        return {
          ok: false,
          message: "The analysis could not be completed. Your review is still in the form; please try again.",
        };
      }

      return {
        ok: false,
        message: "Something went wrong while analysing the review. Your text is still in the form.",
      };
    }
  });