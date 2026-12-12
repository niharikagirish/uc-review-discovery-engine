import { z } from "zod";

export const MAX_REVIEW_LENGTH = 3000;
export const MAX_TITLE_LENGTH = 200;
export const MAX_QUOTE_WORDS = 25;
export const REQUEST_INTERVAL_MS = 5000;
/** Longer model responses are cut before parsing so a runaway answer cannot stall the server. */
export const MAX_PARSED_RESPONSE_LENGTH = 64_000;

/** Display names for service categories; categories covering several services use "/". */
export const SERVICE_CATEGORY_LABELS: Record<string, string> = {
  salon_spa_women: "Salon/spa (women)",
  salon_men: "Salon (men)",
  cleaning_pest: "Cleaning/pest",
  electrician_plumber_carpenter: "Electrician/plumber/carpenter",
  ac_appliance: "AC/appliance",
  painting_revamp: "Painting/revamp",
};

/** Looks up a key without falling through to Object.prototype (e.g. "constructor"). */
export function ownValue<T>(map: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

export const reviewSubmissionSchema = z.object({
  text: z
    .string()
    .min(1)
    .max(MAX_REVIEW_LENGTH)
    .refine((value) => value.trim().length > 0, "Paste a review before analysing."),
  title: z
    .string()
    .max(MAX_TITLE_LENGTH, `Keep the title to ${MAX_TITLE_LENGTH} characters or fewer.`),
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

export const DISCOVERY_QUESTION_CODES = [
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
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface EvidenceAdjustment {
  field: string;
  from: JsonValue;
  to: JsonValue;
  reason: string;
}

export interface ValidationReport {
  /** The parsed model output after evidence guardrails were applied. */
  result: Record<string, JsonValue> | null;
  checks: ValidationCheck[];
  passed: boolean;
  /** Labels the guardrails changed because the review text did not support them. */
  adjustments: EvidenceAdjustment[];
}

const ENUMERATED_FIELDS = {
  sentiment: ["positive", "negative", "neutral", "mixed"],
  retention_relevance: ["high", "medium", "low", "unclear"],
  business_vertical: ["ics", "instahelp", "native", "international", "app_only", "unclear"],
  booking_history_stated: ["first_booking", "repeat_customer", "unclear"],
  stated_behaviour: [
    "intends_to_return",
    "returned_or_regular",
    "will_not_return",
    "switched_elsewhere",
    "undecided",
    "none_stated",
  ],
  alternative_mentioned: [
    "local_provider",
    "neighbour_or_referral",
    "same_professional_direct",
    "other_app",
    "instahelp",
    "diy",
    "none",
  ],
  service_category: [
    "salon_spa_women",
    "salon_men",
    "cleaning_pest",
    "electrician_plumber_carpenter",
    "ac_appliance",
    "painting_revamp",
    "other",
    "unclear",
  ],
  journey_stage: [
    "before_booking",
    "booking_and_scheduling",
    "during_service",
    "after_service",
    "support_or_refund",
    "next_need",
    "unclear",
  ],
} as const satisfies Record<string, readonly string[]>;

/** Input record fields that are not part of the output contract. */
const ECHOED_INPUT_FIELDS = ["rating", "title", "text", "company_response"] as const;

const TEXT_FIELDS = [
  "main_theme",
  "pain_point",
  "unmet_need",
  "need_trigger",
  "city_mentioned",
  "supporting_quote",
  "uncertainty_notes",
] as const;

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
  // A timestamp in the future (clock change or edited storage) is ignored, so it never locks the form.
  if (lastRequestAt === null || lastRequestAt > now) return 0;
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
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "") // accents, so "Café" and "Cafe\u0301" both match "cafe"
      .replace(/[\u200b\ufeff]/g, "") // zero-width space and stray byte-order marks
      .replace(/[‘’‚‛]/g, "'")
      .replace(/[“”„‟]/g, '"')
      .replace(/[‐‑‒–—―−]/g, "-")
      .replace(/…/g, "...")
      .replace(/ς/g, "σ");

    if (/\s/u.test(normalizedCharacter)) {
      if (characters.length > 0 && characters[characters.length - 1] !== " ") {
        characters.push(" ");
        ranges.push({ start, end: sourceIndex });
      }
      continue;
    }

    for (const lowerCharacter of normalizedCharacter
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")) {
      characters.push(lowerCharacter);
      // indexOf on the joined string counts UTF-16 units, so emoji and other characters
      // outside the Basic Multilingual Plane need one range entry per unit.
      for (let unit = 0; unit < lowerCharacter.length; unit += 1) {
        ranges.push({ start, end: sourceIndex });
      }
    }
  }

  // Leading whitespace is never pushed, so only a trailing space can remain.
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

function countWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

/** Returns the body of the first Markdown code fence, found without regular expressions. */
function fencedBody(text: string): string | null {
  const open = text.indexOf("```");
  if (open < 0) return null;
  let bodyStart = open + 3;
  if (text.slice(bodyStart, bodyStart + 4).toLowerCase() === "json") bodyStart += 4;
  const close = text.indexOf("```", bodyStart);
  if (close < 0) return null;
  return text.slice(bodyStart, close).trim();
}

/** Yields each balanced {...} block (string-aware) from the first few opening braces. */
function* balancedObjects(text: string, maxStarts = 20): Generator<string> {
  let searchFrom = 0;
  for (let attempt = 0; attempt < maxStarts; attempt += 1) {
    const start = text.indexOf("{", searchFrom);
    if (start < 0) return;
    searchFrom = start + 1;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const character = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') inString = true;
      else if (character === "{") depth += 1;
      else if (character === "}") {
        depth -= 1;
        if (depth === 0) {
          yield text.slice(start, index + 1);
          break;
        }
      }
    }
  }
}

/** Returns candidate JSON strings, most specific first, from a raw model response. */
function* jsonCandidates(raw: string): Generator<string> {
  const cleaned = raw
    .slice(0, MAX_PARSED_RESPONSE_LENGTH)
    .replace(/^\uFEFF/, "")
    .trim();
  yield cleaned;

  const fenced = fencedBody(cleaned);
  if (fenced) yield fenced;

  // Models sometimes add a sentence before or after the object.
  yield* balancedObjects(fenced ?? cleaned);
}

function parseModelResponse(raw: string): { parsed: unknown; ok: boolean } {
  for (const candidate of jsonCandidates(raw)) {
    try {
      return { parsed: JSON.parse(candidate), ok: true };
    } catch {
      // Try the next candidate.
    }
  }
  return { parsed: null, ok: false };
}

/** Matches whole words or phrases only, so "fan" does not match "fantastic". */
function wordPattern(alternatives: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "iu");
}

const SERVICE_CATEGORY_EVIDENCE: Record<string, RegExp> = {
  salon_spa_women: wordPattern(
    "salons?|spas?|facials?|wax|waxing|threading|manicures?|pedicures?|mani-?pedi|make-?up|mehe?ndi|bleach|bleaching|hair|haircuts?|hair ?spa|hairstyl(?:e|es|ing)|beauticians?|massages?|parlou?rs?|beauty|eyebrows?|de-?tan|nail art|nails|body polish(?:ing)?",
  ),
  salon_men: wordPattern(
    "salons?|spas?|hair|haircuts?|beards?|shave|shaving|trim|trimming|grooming|barbers?|massages?|facials?|men'?s salon",
  ),
  cleaning_pest: wordPattern(
    "clean|cleans|cleaning|cleaned|cleaners?|deep[- ]?clean(?:ing)?|bathrooms?|sofas?|carpets?|mattress(?:es)?|pests?|cockroach(?:es)?|termites?|bed ?bugs?|mosquito(?:es|s)?|rats?|rodents?|fumigat(?:e|ed|ion|ing)|saniti[sz](?:e|ed|ation|ing)|housekeeping|maids?|dusting|mopping|toilets?|window washing|safai|safaai|jhadu|pocha",
  ),
  electrician_plumber_carpenter: wordPattern(
    "electricians?|electrical|plumb(?:er|ers|ing)|carpent(?:er|ers|ry)|wiring|rewiring|switch ?boards?|sockets?|fans?|lights?|tube ?lights?|bulbs?|taps?|leaks?|leaking|leakage|pipes?|drains?|drainage|drill|drilling|doors?|locks?|furniture|cupboards?|wardrobes?|shelf|shelves|curtains?|curtain rods?|beds?|fittings?|flush|toilets?|commodes?|sinks?|basins?|mcbs?|water tanks?|inverters?|geysers?|chandeliers?|handyman|bijli|bijli ?wala|mistri",
  ),
  ac_appliance: wordPattern(
    "acs?|a\\.c\\.?|air ?condition(?:er|ers|ing)?|aircon|fridges?|refrigerators?|washing machines?|washers?|microwaves?|geysers?|water heaters?|chimneys?|ro|r\\.o\\.?|water purifiers?|purifiers?|appliances?|tvs?|televisions?|air coolers?|coolers|ovens?|stoves?|hobs?|dishwashers?|gas stoves?|gas leaks?|inverters?",
  ),
  painting_revamp: wordPattern(
    "paint|paints|painted|painter|painters|painting|repaint(?:ed|ing)?|walls?|waterproof(?:ing)?|damp|dampness|damp proofing|revamp|renovat(?:e|ed|ion|ing)|wallpapers?|wood polish(?:ing)?|putty|texture painting|makeover",
  ),
};

// Keyword evidence is English and Hinglish only, so reviews written mainly in an Indic
// script skip the category guardrail.
function isMainlyIndicScript(text: string): boolean {
  const indic = text.match(/[\u0900-\u0DFF]/gu)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return indic > 0 && indic >= (indic + latin) * 0.5;
}

const RETURN_EVIDENCE_QUESTIONS = [
  "Q1_after_service_expectations",
  "Q2_need_recognition",
  "Q3_who_they_turn_to",
  "Q4_why_return_or_not",
  "Q5_outside_app",
];

/**
 * Corrects labels that the model is prone to over-assign, using only deterministic
 * evidence from the review and the model's own explicit-evidence fields.
 */
export function applyEvidenceGuardrails(
  result: Record<string, JsonValue>,
  record: Pick<ReviewRecord, "text" | "title">,
): EvidenceAdjustment[] {
  const adjustments: EvidenceAdjustment[] = [];
  const adjust = (field: string, to: JsonValue, reason: string) => {
    adjustments.push({ field, from: result[field] ?? null, to, reason });
    result[field] = to;
  };

  const category = result["service_category"];
  const reviewText = `${record.title}\n${record.text}`;
  if (typeof category === "string") {
    const categoryPattern = ownValue(SERVICE_CATEGORY_EVIDENCE, category);
    if (categoryPattern && !isMainlyIndicScript(reviewText) && !categoryPattern.test(reviewText)) {
      adjust(
        "service_category",
        "unclear",
        `The review does not name or describe this service (${ownValue(SERVICE_CATEGORY_LABELS, category) ?? category}).`,
      );
    }
  }

  const stated = result["stated_behaviour"];
  const alternative = result["alternative_mentioned"];
  const history = result["booking_history_stated"];
  const questions = Array.isArray(result["discovery_questions"])
    ? result["discovery_questions"]
    : [];
  const explicitReturnSignal =
    (typeof stated === "string" &&
      hasValue(stated, ENUMERATED_FIELDS.stated_behaviour) &&
      stated !== "none_stated") ||
    (typeof alternative === "string" &&
      hasValue(alternative, ENUMERATED_FIELDS.alternative_mentioned) &&
      alternative !== "none");
  const supportingSignal =
    explicitReturnSignal ||
    history === "repeat_customer" ||
    questions.some((code) => typeof code === "string" && RETURN_EVIDENCE_QUESTIONS.includes(code));

  if (result["repeat_relevant"] === true && !supportingSignal) {
    adjust(
      "repeat_relevant",
      false,
      "No return intent, alternative provider, booking history or return-related discovery question was identified.",
    );
  } else if (result["repeat_relevant"] === false && explicitReturnSignal) {
    adjust(
      "repeat_relevant",
      true,
      "The model's own labels show return behaviour or an alternative provider, so the review is relevant to returning.",
    );
  }

  return adjustments;
}

export function validateReviewAnalysisResponse(
  rawResponse: string,
  expectedRecord: ReviewRecord,
): ValidationReport {
  let result: Record<string, JsonValue> | null = null;
  let parseReason = "Response is not valid JSON.";

  const { parsed, ok } = parseModelResponse(rawResponse);
  if (ok) {
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      result = parsed as Record<string, JsonValue>;
      parseReason = "One JSON object was parsed.";
    } else {
      parseReason = "Parsed JSON is not one object.";
    }
  }

  if (result) {
    const repeatRelevant = result["repeat_relevant"];
    if (typeof repeatRelevant === "string") {
      const normalized = repeatRelevant.trim().toLowerCase();
      if (normalized === "true") result["repeat_relevant"] = true;
      if (normalized === "false") result["repeat_relevant"] = false;
    }
    // Match the original workflow: enumerated labels are compared after trimming and lower-casing.
    for (const field of Object.keys(ENUMERATED_FIELDS)) {
      const fieldValue = result[field];
      if (typeof fieldValue === "string") result[field] = fieldValue.trim().toLowerCase();
    }
  }

  const checks: ValidationCheck[] = [];
  const parsedResult = result;
  const addCheck = (name: string, passed: boolean, reason: string) => {
    checks.push(
      parsedResult
        ? { name, passed, reason }
        : { name, passed: false, reason: "Not checked: the response could not be parsed." },
    );
  };
  const value = (key: string) => result?.[key];

  checks.push({ name: "One valid JSON object", passed: result !== null, reason: parseReason });

  const missingFields = REQUIRED_ANALYSIS_FIELDS.filter(
    (field) => !result || !Object.prototype.hasOwnProperty.call(result, field),
  );
  addCheck(
    "All 22 fields are present",
    missingFields.length === 0,
    missingFields.length === 0
      ? "All 22 required fields are present."
      : `Missing: ${missingFields.join(", ")}.`,
  );

  // The model sometimes copies input fields (such as rating) into its answer. They carry no
  // analysis, so drop them rather than fail the review; any other extra field still fails.
  const echoedInputFields: string[] = [];
  if (result) {
    for (const field of ECHOED_INPUT_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(result, field)) {
        echoedInputFields.push(field);
        delete result[field];
      }
    }
  }
  const requiredFieldNames: readonly string[] = REQUIRED_ANALYSIS_FIELDS;
  const extraFields = result
    ? Object.keys(result).filter((key) => !requiredFieldNames.includes(key))
    : [];
  const ignoredNote =
    echoedInputFields.length > 0
      ? ` Ignored copied input field(s): ${echoedInputFields.join(", ")}.`
      : "";
  addCheck(
    "No unexpected fields",
    extraFields.length === 0,
    extraFields.length === 0
      ? `Only the 22 expected fields were returned.${ignoredNote}`
      : `Unexpected: ${extraFields.join(", ")}.${ignoredNote}`,
  );

  for (const [name, allowedValues] of Object.entries(ENUMERATED_FIELDS)) {
    const currentValue = value(name);
    const passed = hasValue(currentValue, allowedValues);
    addCheck(
      `${name} uses an allowed value`,
      passed,
      passed
        ? `Value is ${String(currentValue)}.`
        : `Received ${String(currentValue)}; expected one of ${allowedValues.join(", ")}.`,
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
    hasStringThemes
      ? `${themes.length} theme(s) returned.`
      : "Expected an array containing only strings.",
  );

  const questions = value("discovery_questions");
  const questionsAreAllowed = isAllowedQuestionArray(questions);
  const questionsAreUnique =
    isStringArray(questions) && new Set(questions).size === questions.length;
  const questionCount = isStringArray(questions) ? questions.length : 0;
  addCheck(
    "discovery_questions contains only allowed codes",
    questionsAreAllowed && questionsAreUnique,
    !questionsAreAllowed
      ? `Expected an array using only: ${DISCOVERY_QUESTION_CODES.join(", ")}.`
      : !questionsAreUnique
        ? "Each question code may appear only once."
        : `${questionCount} allowed question code(s) returned.`,
  );

  const nonStringFields = TEXT_FIELDS.filter((field) => typeof value(field) !== "string");
  const mainTheme = value("main_theme");
  const mainThemeFilled = typeof mainTheme === "string" && mainTheme.trim().length > 0;
  addCheck(
    "Text fields are strings",
    nonStringFields.length === 0 && mainThemeFilled,
    nonStringFields.length > 0
      ? `Must be strings: ${nonStringFields.join(", ")}.`
      : !mainThemeFilled
        ? 'main_theme must be a label or "unclear".'
        : "All text fields are strings.",
  );

  const summary = value("summary");
  const summaryValid = typeof summary === "string" && summary.trim().length > 0;
  addCheck(
    "summary is not empty",
    summaryValid,
    summaryValid ? "A summary was returned." : "summary must be a non-empty string.",
  );

  const supportingQuote = value("supporting_quote");
  const hasQuote = typeof supportingQuote === "string" && supportingQuote.trim().length > 0;
  const quoteValid =
    typeof supportingQuote === "string" &&
    (!hasQuote || findSupportingQuoteRange(expectedRecord.text, supportingQuote) !== null);
  addCheck(
    "supporting_quote appears in the review text",
    quoteValid,
    quoteValid
      ? hasQuote
        ? "The supporting quote appears in the review text."
        : "No supporting quote was returned."
      : "The supporting quote was not found in the review text, even after normalizing case, spacing, and quotation marks.",
  );

  const quoteWords = typeof supportingQuote === "string" ? countWords(supportingQuote) : 0;
  addCheck(
    `supporting_quote is at most ${MAX_QUOTE_WORDS} words`,
    typeof supportingQuote === "string" && quoteWords <= MAX_QUOTE_WORDS,
    typeof supportingQuote !== "string"
      ? "supporting_quote must be a string."
      : `${quoteWords} word(s).`,
  );

  const identityFields = ["record_key", "review_id", "source_platform"] as const;
  const mismatchedIdentityFields = identityFields.filter(
    (field) => value(field) !== expectedRecord[field],
  );
  addCheck(
    "record_key, review_id, and source_platform match the request",
    mismatchedIdentityFields.length === 0,
    mismatchedIdentityFields.length === 0
      ? "All three identifiers match the submitted review."
      : `Mismatched or missing: ${mismatchedIdentityFields.join(", ")}.`,
  );

  const passed = checks.every((check) => check.passed);
  // Guardrails run after the contract checks, so the checks always describe the model's own output.
  const adjustments = result ? applyEvidenceGuardrails(result, expectedRecord) : [];

  return { result, checks, passed, adjustments };
}
