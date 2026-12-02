import { z } from "zod";

export const MAX_REVIEW_LENGTH = 3000;
export const REQUEST_INTERVAL_MS = 5000;

export const reviewSubmissionSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(MAX_REVIEW_LENGTH)
    .refine((value) => value.trim().length > 0, "Paste a review before analysing."),
  title: z.string(),
  rating: z.enum(["", "1", "2", "3", "4", "5"]),
});

export type ReviewSubmission = z.infer<typeof reviewSubmissionSchema>;

export interface ReviewRecord extends ReviewSubmission {
  record_key: string;
  review_id: string;
  source_platform: string;
  company_response: string;
}

export const REQUIRED_ANALYSIS_FIELDS = [
  "record_key",
  "review_id",
  "source_platform",
  "sentiment",
  "main_theme",
  "additional_themes",
  "pain_point",
  "unmet_need",
  "service_category",
  "journey_stage",
  "retention_relevance",
  "summary",
  "uncertainty_notes",
  "business_vertical",
  "booking_history_stated",
  "stated_behaviour",
  "alternative_mentioned",
  "need_trigger",
  "city_mentioned",
  "repeat_relevant",
  "discovery_questions",
  "supporting_quote",
] as const;

const DISCOVERY_QUESTION_CODES = [
  "Q1_after_service_expectations",
  "Q2_need_recognition",
  "Q3_who_they_turn_to",
  "Q4_why_return_or_not",
  "Q5_outside_app",
  "Q8_unmet_need",
] as const;

export interface ValidationCheck {
  name: string;
  passed: boolean;
  reason: string;
}

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface ValidationReport {
  result: Record<string, JsonValue> | null;
  checks: ValidationCheck[];
  passed: boolean;
}

export function buildReviewRecord(input: ReviewSubmission): ReviewRecord {
  return {
    record_key: "demo|manual|1",
    review_id: "demo-1",
    source_platform: "Manual input",
    rating: input.rating,
    title: input.title,
    text: input.text,
    company_response: "",
  };
}

export function getRateLimitWaitMs(lastRequestAt: number | null, now: number): number {
  if (lastRequestAt === null) return 0;
  return Math.max(0, lastRequestAt + REQUEST_INTERVAL_MS - now);
}

function normalizedCharacters(value: string): {
  text: string;
  ranges: Array<{ start: number; end: number }>;
} {
  const characters: string[] = [];
  const ranges: Array<{ start: number; end: number }> = [];
  let sourceIndex = 0;

  for (const character of value) {
    const start = sourceIndex;
    sourceIndex += character.length;
    const normalizedCharacter = character
      .replace(/[‘’‚‛]/g, "'")
      .replace(/[“”„‟]/g, '"');

    if (/\s/u.test(normalizedCharacter)) {
      if (characters.length > 0 && characters[characters.length - 1] !== " ") {
        characters.push(" ");
        ranges.push({ start, end: sourceIndex });
      }
      continue;
    }

    for (const lowerCharacter of normalizedCharacter.toLocaleLowerCase()) {
      characters.push(lowerCharacter);
      ranges.push({ start, end: sourceIndex });
    }
  }

  if (characters[0] === " ") {
    characters.shift();
    ranges.shift();
  }
  if (characters[characters.length - 1] === " ") {
    characters.pop();
    ranges.pop();
  }

  return { text: characters.join(""), ranges };
}

export function findSupportingQuoteRange(
  reviewText: string,
  quote: string,
): { start: number; end: number } | null {
  if (quote.trim().length === 0) return null;

  const normalizedReview = normalizedCharacters(reviewText);
  const normalizedQuote = normalizedCharacters(quote).text;
  const matchStart = normalizedReview.text.indexOf(normalizedQuote);
  if (matchStart < 0) return null;

  const firstRange = normalizedReview.ranges[matchStart];
  const lastRange = normalizedReview.ranges[matchStart + normalizedQuote.length - 1];
  if (!firstRange || !lastRange) return null;

  return { start: firstRange.start, end: lastRange.end };
}

function hasValue<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.some((candidate) => candidate === value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isAllowedQuestionArray(value: unknown): boolean {
  return (
    isStringArray(value) &&
    value.every((item) => DISCOVERY_QUESTION_CODES.some((code) => code === item))
  );
}

function stripMarkdownFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

export function validateReviewAnalysisResponse(
  rawResponse: string,
  expectedRecord: ReviewRecord,
): ValidationReport {
  let result: Record<string, JsonValue> | null = null;
  let parseReason = "Response is not valid JSON.";

  try {
    const parsed: unknown = JSON.parse(stripMarkdownFences(rawResponse));
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      result = parsed as Record<string, JsonValue>;
      parseReason = "One JSON object was parsed.";
    } else {
      parseReason = "Parsed JSON is not one object.";
    }
  } catch {
    // Keep the failed response available to the user and report the parse failure below.
  }

  if (result) {
    const repeatRelevant = result["repeat_relevant"];
    if (repeatRelevant === "true") result["repeat_relevant"] = true;
    if (repeatRelevant === "false") result["repeat_relevant"] = false;
  }

  const checks: ValidationCheck[] = [];
  const addCheck = (name: string, passed: boolean, reason: string) => {
    checks.push({ name, passed, reason });
  };
  const value = (key: string) => result?.[key];

  addCheck("One valid JSON object", result !== null, parseReason);

  const missingFields = result
    ? REQUIRED_ANALYSIS_FIELDS.filter((field) => !Object.prototype.hasOwnProperty.call(result, field))
    : [...REQUIRED_ANALYSIS_FIELDS];
  addCheck(
    "All 22 fields are present",
    result !== null && missingFields.length === 0,
    missingFields.length === 0 ? "All 22 required fields are present." : `Missing: ${missingFields.join(", ")}.`,
  );

  const enumeratedField = (name: string, allowedValues: readonly string[]) => {
    const currentValue = value(name);
    const passed = hasValue(currentValue, allowedValues);
    addCheck(
      `${name} uses an allowed value`,
      passed,
      passed ? `Value is ${String(currentValue)}.` : `Received ${String(currentValue)}; expected one of ${allowedValues.join(", ")}.`,
    );
  };

  enumeratedField("sentiment", ["positive", "negative", "neutral", "mixed"]);
  enumeratedField("retention_relevance", ["high", "medium", "low", "unclear"]);
  enumeratedField("business_vertical", ["ics", "instahelp", "native", "international", "app_only", "unclear"]);
  enumeratedField("booking_history_stated", ["first_booking", "repeat_customer", "unclear"]);
  enumeratedField("stated_behaviour", [
    "intends_to_return",
    "returned_or_regular",
    "will_not_return",
    "switched_elsewhere",
    "undecided",
    "none_stated",
  ]);
  enumeratedField("alternative_mentioned", [
    "local_provider",
    "neighbour_or_referral",
    "same_professional_direct",
    "other_app",
    "instahelp",
    "diy",
    "none",
  ]);

  for (const field of ["service_category", "journey_stage"] as const) {
    const fieldValue = value(field);
    const passed = typeof fieldValue === "string" && fieldValue.trim().length > 0;
    addCheck(
      `${field} is not empty`,
      passed,
      passed ? `Value is ${fieldValue}.` : `${field} must be a non-empty string.`,
    );
  }

  const repeatRelevant = value("repeat_relevant");
  const isRepeatRelevant = typeof repeatRelevant === "boolean";
  addCheck(
    "repeat_relevant is a boolean",
    isRepeatRelevant,
    isRepeatRelevant ? `Value is ${repeatRelevant}.` : 'Expected true, false, "true", or "false".',
  );

  const themes = value("additional_themes");
  const hasStringThemes = isStringArray(themes);
  addCheck(
    "additional_themes is an array of strings",
    hasStringThemes,
    hasStringThemes ? `${themes.length} theme(s) returned.` : "Expected an array containing only strings.",
  );

  const questions = value("discovery_questions");
  const questionsAreAllowed = isAllowedQuestionArray(questions);
  const questionCount = isStringArray(questions) ? questions.length : 0;
  addCheck(
    "discovery_questions contains only allowed codes",
    questionsAreAllowed,
    questionsAreAllowed
      ? `${questionCount} allowed question code(s) returned.`
      : `Expected an array using only: ${DISCOVERY_QUESTION_CODES.join(", ")}.`,
  );

  const stringsValid = ["need_trigger", "city_mentioned", "supporting_quote"].every(
    (field) => typeof value(field) === "string",
  );
  addCheck(
    "need_trigger, city_mentioned, and supporting_quote are strings",
    stringsValid,
    stringsValid ? "All three fields are strings." : "Each of these fields must be a string.",
  );

  const summary = value("summary");
  const summaryValid = typeof summary === "string" && summary.trim().length > 0;
  addCheck(
    "summary is not empty",
    summaryValid,
    summaryValid ? "A summary was returned." : "summary must be a non-empty string.",
  );

  const supportingQuote = value("supporting_quote");
  const quoteValid =
    typeof supportingQuote === "string" &&
    (supportingQuote.trim().length === 0 ||
      findSupportingQuoteRange(expectedRecord.text, supportingQuote) !== null);
  addCheck(
    "supporting_quote appears in the review text",
    quoteValid,
    quoteValid
      ? supportingQuote === ""
        ? "No supporting quote was returned."
        : "The supporting quote appears in the review text."
      : "The supporting quote was not found in the review text, even after normalizing case, spacing, and quotation marks.",
  );

  const identityMatches =
    result !== null &&
    value("record_key") === expectedRecord.record_key &&
    value("review_id") === expectedRecord.review_id &&
    value("source_platform") === expectedRecord.source_platform;
  const mismatchedIdentityFields = result
    ? (["record_key", "review_id", "source_platform"] as const).filter(
        (field) => value(field) !== expectedRecord[field],
      )
    : ["record_key", "review_id", "source_platform"];
  addCheck(
    "record_key, review_id, and source_platform match the request",
    identityMatches,
    identityMatches
      ? "All three identifiers match the submitted review."
      : `Mismatched or missing: ${mismatchedIdentityFields.join(", ")}.`,
  );

  return {
    result,
    checks,
    passed: checks.every((check) => check.passed),
  };
}