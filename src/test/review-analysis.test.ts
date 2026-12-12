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

function recordFor(text: string, title = ""): ReviewRecord {
  return buildReviewRecord({ text, title, rating: "" });
}

function expectCheckToPass(
  report: ReturnType<typeof validateReviewAnalysisResponse>,
  name: string,
) {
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
    expect(report.checks).toHaveLength(19);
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
    result["stated_behaviour"] = "none_stated";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    expect(report.result?.["repeat_relevant"]).toBe(false);
    expectCheckToPass(report, "repeat_relevant is a boolean");
  });

  it("rejects a quote that does not appear in the submitted review", () => {
    const result = validResult();
    result["supporting_quote"] = "I will definitely return";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    const check = report.checks.find(
      (item) => item.name === "supporting_quote appears in the review text",
    );
    expect(check?.passed).toBe(false);
  });

  it("matches supporting quotes while ignoring case, repeated spaces, and curly quotes", () => {
    const range = findSupportingQuoteRange(
      "She said “I’ll book again” next month.",
      "i’ll   book again",
    );

    expect(range).not.toBeNull();
    expect(
      range ? "She said “I’ll book again” next month.".slice(range.start, range.end) : "",
    ).toBe("I’ll book again");
  });

  it("rejects discovery question codes outside the supplied list", () => {
    const result = validResult();
    result["discovery_questions"] = ["Q7_not_a_valid_code"];
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());

    const check = report.checks.find(
      (item) => item.name === "discovery_questions contains only allowed codes",
    );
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

    const check = report.checks.find(
      (item) => item.name === "record_key, review_id, and source_platform match the request",
    );
    expect(check?.passed).toBe(false);
  });

  it("fails every check when the response is not a JSON object", () => {
    const report = validateReviewAnalysisResponse("not JSON", sampleRecord());

    expect(report.result).toBeNull();
    expect(report.passed).toBe(false);
    expect(report.checks.every((check) => !check.passed)).toBe(true);
  });

  it("matches quotes in reviews that contain emoji", () => {
    const text = "Loved it 😍😍 will book again. Bad app 👍";
    const range = findSupportingQuoteRange(text, "will book again");
    expect(range ? text.slice(range.start, range.end) : "").toBe("will book again");

    const emojiRange = findSupportingQuoteRange("great 👍 job", "👍 job");
    expect(emojiRange ? "great 👍 job".slice(emojiRange.start, emojiRange.end) : "").toBe("👍 job");

    const trailing = findSupportingQuoteRange("great 👍", "great 👍");
    expect(trailing ? "great 👍".slice(trailing.start, trailing.end) : "").toBe("great 👍");
  });

  it("passes the quote check for an exact quote from an emoji review", () => {
    const result = validResult();
    result["supporting_quote"] = "will book again";
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Loved it 😍 will book again"),
    );
    expectCheckToPass(report, "supporting_quote appears in the review text");
  });

  it("does not claim a whitespace-only quote appears in the review", () => {
    const result = validResult();
    result["supporting_quote"] = "   ";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
    const check = report.checks.find(
      (item) => item.name === "supporting_quote appears in the review text",
    );
    expect(check?.reason).toBe("No supporting quote was returned.");
  });

  it("rejects supporting quotes longer than 25 words", () => {
    const words = Array.from({ length: 26 }, (_, index) => `w${index}`).join(" ");
    const result = validResult();
    result["supporting_quote"] = words;
    const report = validateReviewAnalysisResponse(JSON.stringify(result), recordFor(words));
    const check = report.checks.find(
      (item) => item.name === "supporting_quote is at most 25 words",
    );
    expect(check?.passed).toBe(false);
  });

  it("rejects service_category and journey_stage values outside the allowed lists", () => {
    const result = validResult();
    result["service_category"] = "banana";
    result["journey_stage"] = "whenever";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
    expect(
      report.checks.find((item) => item.name === "service_category uses an allowed value")?.passed,
    ).toBe(false);
    expect(
      report.checks.find((item) => item.name === "journey_stage uses an allowed value")?.passed,
    ).toBe(false);
  });

  it("accepts enumerated labels with different case or spacing, like the original workflow", () => {
    const result = validResult();
    result["sentiment"] = " Positive ";
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
    expectCheckToPass(report, "sentiment uses an allowed value");
    expect(report.result?.["sentiment"]).toBe("positive");
  });

  it("rejects non-string text fields, extra keys, and duplicate question codes", () => {
    const result = validResult();
    result["pain_point"] = 123;
    result["extra"] = "x";
    result["discovery_questions"] = ["Q8_unmet_need", "Q8_unmet_need"];
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
    expect(report.checks.find((item) => item.name === "Text fields are strings")?.passed).toBe(
      false,
    );
    expect(report.checks.find((item) => item.name === "No unexpected fields")?.passed).toBe(false);
    expect(
      report.checks.find((item) => item.name === "discovery_questions contains only allowed codes")
        ?.passed,
    ).toBe(false);
  });

  it("parses JSON surrounded by extra text", () => {
    const wrapped = `Here is the JSON:\n\`\`\`json\n${JSON.stringify(validResult())}\n\`\`\`\nHope this helps!`;
    expect(validateReviewAnalysisResponse(wrapped, sampleRecord()).passed).toBe(true);
    const trailing = `${JSON.stringify(validResult())}\nThanks`;
    expect(validateReviewAnalysisResponse(trailing, sampleRecord()).passed).toBe(true);
  });

  it("marks later checks as not checked when the response cannot be parsed", () => {
    const report = validateReviewAnalysisResponse("", sampleRecord());
    expect(report.checks.slice(1).every((check) => check.reason.startsWith("Not checked"))).toBe(
      true,
    );
  });

  it("rejects review titles over 200 characters", () => {
    expect(
      reviewSubmissionSchema.safeParse({ text: "ok", title: "x".repeat(201), rating: "" }).success,
    ).toBe(false);
    expect(
      reviewSubmissionSchema.safeParse({ text: "ok", title: "x".repeat(200), rating: "" }).success,
    ).toBe(true);
  });

  it("ignores a last-request time in the future instead of locking the form", () => {
    expect(getRateLimitWaitMs(10_000_000, 0)).toBe(0);
  });
});

describe("evidence guardrails", () => {
  it("sets repeat_relevant to false when the review gives no return evidence", () => {
    const result = validResult();
    Object.assign(result, {
      repeat_relevant: true,
      stated_behaviour: "none_stated",
      alternative_mentioned: "none",
      booking_history_stated: "unclear",
      discovery_questions: ["Q8_unmet_need"],
      supporting_quote: "",
    });
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("The salon professional came late and was rude."),
    );
    expect(report.result?.["repeat_relevant"]).toBe(false);
    expect(report.adjustments.map((item) => item.field)).toContain("repeat_relevant");
    expect(report.passed).toBe(true);
  });

  it("keeps repeat_relevant true when the customer states they will return", () => {
    const result = validResult();
    result["supporting_quote"] = "";
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Great facial, will definitely call her again"),
    );
    expect(report.result?.["repeat_relevant"]).toBe(true);
    expect(report.adjustments).toHaveLength(0);
  });

  it("sets repeat_relevant to true when the customer explicitly says they will not return", () => {
    const result = validResult();
    Object.assign(result, {
      repeat_relevant: false,
      stated_behaviour: "will_not_return",
      supporting_quote: "",
    });
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Uninstalling this app"),
    );
    expect(report.result?.["repeat_relevant"]).toBe(true);
  });

  it("changes a service category the review never mentions to unclear", () => {
    const result = validResult();
    Object.assign(result, { service_category: "ac_appliance", supporting_quote: "" });
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Worst app ever, they took my money and nobody answers support."),
    );
    expect(report.result?.["service_category"]).toBe("unclear");
    expect(report.adjustments.find((item) => item.field === "service_category")?.from).toBe(
      "ac_appliance",
    );
  });

  it("keeps a service category the review mentions", () => {
    const result = validResult();
    Object.assign(result, { service_category: "cleaning_pest", supporting_quote: "" });
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Bathroom deep cleaning never happened."),
    );
    expect(report.result?.["service_category"]).toBe("cleaning_pest");
  });

  it("uses the review title as evidence for the service category", () => {
    const result = validResult();
    Object.assign(result, { service_category: "ac_appliance", supporting_quote: "" });
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Technician was late.", "AC service"),
    );
    expect(report.result?.["service_category"]).toBe("ac_appliance");
  });
});

describe("copied input fields", () => {
  it("ignores a rating copied from the input instead of failing the review", () => {
    const result = { ...validResult(), rating: "1" };
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
    const check = report.checks.find((item) => item.name === "No unexpected fields");
    expect(check?.passed).toBe(true);
    expect(check?.reason).toContain("Ignored copied input field(s): rating.");
    expect(report.result).not.toHaveProperty("rating");
    expect(report.passed).toBe(true);
  });

  it("still fails for other unexpected fields", () => {
    const result = { ...validResult(), confidence: 0.9 };
    const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
    expect(report.checks.find((item) => item.name === "No unexpected fields")?.passed).toBe(false);
  });
});

describe("final QA/QC regressions", () => {
  it("handles an unclosed code fence with a long whitespace run quickly", () => {
    const started = Date.now();
    const report = validateReviewAnalysisResponse(
      "```" + "\n".repeat(20_000) + "x",
      sampleRecord(),
    );
    expect(report.passed).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it("handles a very large garbage response quickly", () => {
    const started = Date.now();
    validateReviewAnalysisResponse("{".repeat(200_000), sampleRecord());
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty", " Constructor "])(
    "does not crash on the prototype key %s as a service category",
    (key) => {
      const result = { ...validResult(), service_category: key };
      const report = validateReviewAnalysisResponse(JSON.stringify(result), sampleRecord());
      expect(
        report.checks.find((item) => item.name === "service_category uses an allowed value")
          ?.passed,
      ).toBe(false);
    },
  );

  it("parses JSON when the prose before it contains braces", () => {
    const raw = `Note {draft}: ${JSON.stringify(validResult())} done {ok}.`;
    expect(validateReviewAnalysisResponse(raw, sampleRecord()).passed).toBe(true);
  });

  it("parses JSON whose strings contain braces", () => {
    const result = { ...validResult(), summary: "Said {great} and }odd{ things." };
    const raw = `Here you go: ${JSON.stringify(result)} Thanks {smile}`;
    expect(validateReviewAnalysisResponse(raw, sampleRecord()).passed).toBe(true);
  });

  it.each([
    ["Café was great", "café"],
    ["Cafe\u0301 was great", "café"],
    ["Visited İstanbul", "istanbul"],
    ["ΟΔΟΣ", "οδος"],
    ["Pay\u200Bment failed", "payment failed"],
    ["Waited... forever", "Waited… forever"],
    ["Pro came late — again", "Pro came late - again"],
  ])("matches quotes despite character differences (%s)", (text, quote) => {
    expect(findSupportingQuoteRange(text, quote)).not.toBeNull();
  });

  it("explains category corrections in plain words", () => {
    const result = { ...validResult(), service_category: "ac_appliance", supporting_quote: "" };
    const report = validateReviewAnalysisResponse(
      JSON.stringify(result),
      recordFor("Bad support."),
    );
    expect(report.adjustments[0]?.reason).toBe(
      "The review does not name or describe this service (AC/appliance).",
    );
  });
});

describe("service category word matching", () => {
  function categoryAfterGuardrail(category: string, text: string): unknown {
    const result = { ...validResult(), service_category: category, supporting_quote: "" };
    return validateReviewAnalysisResponse(JSON.stringify(result), recordFor(text)).result?.[
      "service_category"
    ];
  }

  it.each([
    ["electrician_plumber_carpenter", "The app experience was fantastic"],
    ["electrician_plumber_carpenter", "I tapped the button twice"],
    ["electrician_plumber_carpenter", "Lightning fast refund"],
    ["electrician_plumber_carpenter", "He arrived at my doorstep"],
    ["electrician_plumber_carpenter", "My account got locked"],
    ["electrician_plumber_carpenter", "Switched to another app"],
    ["electrician_plumber_carpenter", "They leaked my phone number"],
    ["painting_revamp", "Money stuck in my wallet"],
    ["painting_revamp", "Very polished professional"],
    ["painting_revamp", "Interior of the app is confusing"],
    ["ac_appliance", "Gaslighting by customer care"],
    ["ac_appliance", "This app is cooler than others"],
    ["salon_spa_women", "Space was messy and spam calls"],
    ["salon_spa_women", "Nailed it, manipulative pricing"],
    ["salon_men", "Trimmed the bill"],
    ["cleaning_pest", "Cleanup of my refund took ages"],
    ["cleaning_pest", "Maiden booking was fine"],
  ])("changes %s to unclear for an unrelated word: %s", (category, text) => {
    expect(categoryAfterGuardrail(category, text)).toBe("unclear");
  });

  it.each([
    ["ac_appliance", "Both ACs stopped cooling"],
    ["ac_appliance", "Aircon servicing was late"],
    ["ac_appliance", "Got my inverter battery replaced"],
    ["ac_appliance", "R.O. service was fine"],
    ["electrician_plumber_carpenter", "The handyman fixed the curtain rod"],
    ["electrician_plumber_carpenter", "Fixed the geyser connection"],
    ["electrician_plumber_carpenter", "Chandelier installation went well"],
    ["electrician_plumber_carpenter", "Bijli wala came late"],
    ["cleaning_pest", "Rat control did not work"],
    ["cleaning_pest", "Fumigation service was poor"],
    ["cleaning_pest", "Ghar ki safai achhi thi"],
    ["salon_spa_women", "Body polishing was great"],
    ["painting_revamp", "They repainted my flat"],
    ["painting_revamp", "Damp proofing failed"],
    ["painting_revamp", "Kitchen makeover was great"],
  ])("keeps %s when the service is named: %s", (category, text) => {
    expect(categoryAfterGuardrail(category, text)).toBe(category);
  });

  it("still checks a mostly-English review that contains one Hindi word", () => {
    expect(categoryAfterGuardrail("ac_appliance", "Payment failed, app is useless धन्यवाद")).toBe(
      "unclear",
    );
  });

  it("skips the check for a review written mainly in Hindi", () => {
    expect(categoryAfterGuardrail("ac_appliance", "एसी ठीक से ठंडा नहीं कर रहा था")).toBe(
      "ac_appliance",
    );
  });
});
