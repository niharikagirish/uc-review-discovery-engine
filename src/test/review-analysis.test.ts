import { describe, expect, it } from "vitest";

import {
  MAX_REVIEW_LENGTH,
  buildReviewRecord,
  findSupportingQuoteRange,
  getRateLimitWaitMs,
  reviewSubmissionSchema,
  validateReviewAnalysisResponse,
  type ReviewRecord,
} from "@/lib/review-analysis";

function validResult(): Record<string, unknown> {
  return {
    record_key: "demo|manual|1",
    review_id: "demo-1",
    source_platform: "Manual input",
    sentiment: "positive",
    main_theme: "Professional quality",
    additional_themes: ["Trust"],
    pain_point: "",
    unmet_need: "",
    service_category: "salon_spa_women",
    journey_stage: "after_service",
    retention_relevance: "medium",
    summary: "The customer plans to book the same professional again.",
    uncertainty_notes: "",
    business_vertical: "ics",
    booking_history_stated: "repeat_customer",
    stated_behaviour: "intends_to_return",
    alternative_mentioned: "none",
    need_trigger: "",
    city_mentioned: "",
    repeat_relevant: true,
    discovery_questions: ["Q4_why_return_or_not"],
    supporting_quote: "book the same professional again",
  };
}

function sampleRecord(): ReviewRecord {
  return buildReviewRecord({
    text: "I have booked before and will book the same professional again.",
    title: "",
    rating: "5",
  });
}

function expectCheckToPass(report: ReturnType<typeof validateReviewAnalysisResponse>, name: string) {
  const check = report.checks.find((item) => item.name === name);
  expect(check?.passed).toBe(true);
}

describe("review analysis validation", () => {
  it("accepts a review at the 3,000-character limit", () => {
    const review = "x".repeat(MAX_REVIEW_LENGTH);
    expect(reviewSubmissionSchema.safeParse({ text: review, title: "", rating: "" }).success).toBe(
      true,
    );
  });

  it("rejects a review longer than 3,000 characters", () => {
    const review = "x".repeat(MAX_REVIEW_LENGTH + 1);
    expect(reviewSubmissionSchema.safeParse({ text: review, title: "", rating: "" }).success).toBe(
      false,
    );
  });

  it("allows the next analysis at exactly five seconds", () => {
    expect(getRateLimitWaitMs(10_000, 15_000)).toBe(0);
  });

  it("blocks another analysis one millisecond before five seconds", () => {
    expect(getRateLimitWaitMs(10_000, 14_999)).toBe(1);
  });

  it("accepts all 22 fields and the requested stable record identifiers", () => {
    const report = validateReviewAnalysisResponse(JSON.stringify(validResult()), sampleRecord());

    expect(report.passed).toBe(true);
    expect(report.checks).toHaveLength(17);
    expect(report.checks.every((check) => check.passed)).toBe(true);
  });

  it("strips a JSON Markdown fence before parsing", () => {
    const fenced = `\`\`\`json\n${JSON.stringify(validResult())}\n\`\`\``;
    const report = validateReviewAnalysisResponse(fenced, sampleRecord());

    expectCheckToPass(report, "One valid JSON object");
  });

  it("converts the string false into a JSON boolean", () => {
    const result = validResult();
    result["repeat_relevant"] = "false";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    expect(report.result?.["repeat_relevant"]).toBe(false);
    expectCheckToPass(report, "repeat_relevant is a boolean");
  });

  it("rejects a quote that does not appear in the submitted review", () => {
    const result = validResult();
    result["supporting_quote"] = "I will definitely return";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    const check = report.checks.find((item) => item.name === "supporting_quote appears in the review text");
    expect(check?.passed).toBe(false);
  });

  it("matches supporting quotes while ignoring case, repeated spaces, and curly quotes", () => {
    const range = findSupportingQuoteRange(
      "She said “I’ll book again” next month.",
      'i’ll   book again',
    );

    expect(range).not.toBeNull();
    expect(range ? "She said “I’ll book again” next month.".slice(range.start, range.end) : "").toBe(
      "I’ll book again",
    );
  });

  it("rejects discovery question codes outside the supplied list", () => {
    const result = validResult();
    result["discovery_questions"] = ["Q7_not_a_valid_code"];
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    const check = report.checks.find((item) => item.name === "discovery_questions contains only allowed codes");
    expect(check?.passed).toBe(false);
  });

  it("reports the count of allowed discovery question codes", () => {
    const result = validResult();
    result["discovery_questions"] = [
      "Q1_after_service_expectations",
      "Q2_need_recognition",
      "Q3_who_they_turn_to",
      "Q4_why_return_or_not",
      "Q5_outside_app",
      "Q8_unmet_need",
    ];
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    const check = report.checks.find(
      (item) => item.name === "discovery_questions contains only allowed codes",
    );
    expect(check?.reason).toBe("6 allowed question code(s) returned.");
  });

  it("rejects a response whose identifiers do not match the request", () => {
    const result = validResult();
    result["review_id"] = "another-review";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    const check = report.checks.find((item) => item.name === "record_key, review_id, and source_platform match the request");
    expect(check?.passed).toBe(false);
  });

  it("fails every check when the response is not a JSON object", () => {
    const report = validateReviewAnalysisResponse("not JSON", sampleRecord());

    expect(report.result).toBeNull();
    expect(report.passed).toBe(false);
    expect(report.checks.every((check) => !check.passed)).toBe(true);
  });
});