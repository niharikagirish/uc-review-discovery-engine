import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  CircleCheck,
  CircleX,
  Download,
  FileJson2,
  LoaderCircle,
  Quote,
  Star,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  findSupportingQuoteRange,
  getRateLimitWaitMs,
  MAX_REVIEW_LENGTH,
  MAX_TITLE_LENGTH,
  ownValue,
  reviewSubmissionSchema,
  SERVICE_CATEGORY_LABELS,
} from "@/lib/review-analysis";
import { analyzeReview, type ReviewAnalysisCallResult } from "@/lib/review-analysis.functions";

const RATE_LIMIT_STORAGE_KEY = "customer-review-discovery:last-analysis-at";

const SAMPLE_REVIEWS = [
  {
    label: "Happy customer – wants the same professional",
    rating: "5",
    text: "[Professional] was very nice and sweet in her work.. no hurrying on anything Will definitely call her again",
    originalRun: [
      { field: "repeat_relevant", value: true },
      { field: "stated_behaviour", value: "intends_to_return" },
      { field: "booking_history_stated", value: "unclear" },
      { field: "alternative_mentioned", value: "none" },
      { field: "journey_stage", value: "after_service" },
      { field: "sentiment", value: "positive" },
    ],
  },
  {
    label: "Long-time customer – cancellation fees",
    rating: "1",
    text: "Proffesionals deny the job .Plus they don't refund our full amount. First we used to cancel we did not give cancellation fees until 1 hr.before the service.But now even if we cancel 2 days prior,they take cancellation fees of rs.100 Both ways UC is filling its pockets.",
    originalRun: [
      { field: "repeat_relevant", value: true },
      { field: "stated_behaviour", value: "none_stated" },
      { field: "booking_history_stated", value: "repeat_customer" },
      { field: "alternative_mentioned", value: "none" },
      { field: "journey_stage", value: "support_or_refund" },
      { field: "sentiment", value: "negative" },
    ],
  },
  {
    label: "Says they won't return",
    rating: "1",
    text: "No one else was assigned to my task instead and my order got cancelled without checking with me first. Uninstalling this app",
    originalRun: [
      { field: "repeat_relevant", value: true },
      { field: "stated_behaviour", value: "will_not_return" },
      { field: "booking_history_stated", value: "unclear" },
      { field: "alternative_mentioned", value: "none" },
      { field: "journey_stage", value: "booking_and_scheduling" },
      { field: "sentiment", value: "negative" },
    ],
  },
  {
    label: "Switched to another company",
    rating: "1",
    text: "Bathroom deep cleaning never happened... sorry I had to appoint another company for Bathroom Deep Cleaning... Bad service.",
    originalRun: [
      { field: "repeat_relevant", value: true },
      { field: "stated_behaviour", value: "switched_elsewhere" },
      { field: "booking_history_stated", value: "unclear" },
      { field: "alternative_mentioned", value: "other_app" },
      { field: "journey_stage", value: "during_service" },
      { field: "sentiment", value: "negative" },
    ],
  },
  {
    label: "InstaHelp – out of scope",
    rating: "3",
    text: "Insta maids constantly pester for good ratings. This is what I use this app for most of the time. UC has ruined this with their rating system and now maids are only interested in sharing sob stories and begging for ratings (some even insist I rate them well and show them!) it's becoming ridiculous will not be using this app for maids anymore.",
    originalRun: [
      { field: "business_vertical", value: "instahelp" },
      { field: "repeat_relevant", value: true },
      { field: "stated_behaviour", value: "will_not_return" },
      { field: "booking_history_stated", value: "repeat_customer" },
      { field: "alternative_mentioned", value: "none" },
      { field: "journey_stage", value: "after_service" },
      { field: "sentiment", value: "negative" },
    ],
  },
] as const;

const NAV_SECTIONS = [
  { id: "engine", label: "Try it" },
  { id: "evidence", label: "Evidence" },
  { id: "workflow", label: "Workflow" },
] as const;

const FUNNEL_STAGES = [
  {
    number: "936",
    label: "Reviews collected",
    detail: "Google Play 500 · App Store 200 · Trustpilot 236",
    tone: "text-primary",
  },
  {
    number: "176",
    label: "Too short",
    detail: "Removed before analysis",
    tone: "text-warning",
  },
  {
    number: "760",
    label: "Sent to AI",
    detail: "After length filtering",
    tone: "text-foreground",
  },
  {
    number: "737",
    label: "Analysed",
    detail: "Passed the automatic check",
    tone: "text-positive",
  },
  {
    number: "23",
    label: "Rejected",
    detail: "3.0% by the automatic check",
    tone: "text-negative",
  },
] as const;

const GOLDEN_SET = [
  ["Repeat relevance", "74% exact · 79% adjusted"],
  ["Stated behaviour", "Untested · no return statements in sample"],
  ["Alternative mentioned", "95%"],
  ["Booking history", "89%"],
  ["Service category", "95%"],
  ["Journey stage", "74% exact · 89% with second stage noted during labelling"],
  ["Sentiment", "89%"],
] as const;

const WORKFLOW_IMAGES = [
  {
    src: "/__l5e/assets-v1/0fc8c48a-9c4e-4294-a0e1-ce1a642d3979/01_overview.png",
    alt: "Workflow overview showing the five stages.",
    caption: "Workflow overview: 5 stages",
  },
  {
    src: "/__l5e/assets-v1/ae160d32-6495-4463-a999-33758c1615e4/02_collect.png",
    alt: "Three review sources flowing into one record format.",
    caption: "Collect: three sources into one record format",
  },
  {
    src: "/__l5e/assets-v1/2317170a-f8a2-4bae-a158-fde5db1e03dc/03_clean_dedupe.png",
    alt: "Workflow steps for cleaning reviews and removing duplicates.",
    caption: "Clean and remove duplicates",
  },
  {
    src: "/__l5e/assets-v1/2b11e457-6668-489a-9cf2-5d24ff0a3d04/04_filter_save.png",
    alt: "Workflow steps for filtering reviews and saving them.",
    caption: "Filter and save",
  },
  {
    src: "/__l5e/assets-v1/ce7e7d5b-3e4e-44be-a3f6-dc19a9a83bde/05_ai_check_save.png",
    alt: "AI analysis, automatic checks, saving results, and logging.",
    caption: "AI analysis, check, save and log",
  },
] as const;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        title: "Customer Review Discovery Engine | Urban Company repeat-booking study",
      },
      {
        name: "description",
        content:
          "A review-analysis demo and evidence log for an independent Urban Company repeat-booking study.",
      },
      {
        property: "og:title",
        content: "Customer Review Discovery Engine | Repeat-booking study",
      },
      {
        property: "og:description",
        content:
          "Explore the review-analysis demo, validation evidence, and original workflow for an independent repeat-booking study.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function readLastRequestAt(): number | null {
  try {
    const stored = window.localStorage.getItem(RATE_LIMIT_STORAGE_KEY);
    if (stored === null) return null;
    const timestamp = Number(stored);
    return Number.isFinite(timestamp) ? timestamp : null;
  } catch {
    return null;
  }
}

function saveLastRequestAt(timestamp: number): void {
  try {
    window.localStorage.setItem(RATE_LIMIT_STORAGE_KEY, String(timestamp));
  } catch {
    // The form still enforces the limit for the current page if storage is unavailable.
  }
}

function humanize(value: string): string {
  const words = value.replaceAll("_", " ").trim();
  return words.length > 0 ? `${words[0]?.toLocaleUpperCase()}${words.slice(1)}` : "Not stated";
}

// One name per field, used by the results, the adjustments box and the original-run card.
const FIELD_LABELS: Record<string, string> = {
  repeat_relevant: "Repeat relevance",
  stated_behaviour: "Stated behaviour",
  booking_history_stated: "Booking history",
  alternative_mentioned: "Alternative mentioned",
  journey_stage: "Journey stage",
  service_category: "Service category",
  sentiment: "Sentiment",
  business_vertical: "Business vertical",
  retention_relevance: "Retention relevance",
};

function fieldLabel(field: string): string {
  return ownValue(FIELD_LABELS, field) ?? humanize(field);
}

function formatField(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "Not stated";
    // ownValue never falls through to Object.prototype, so "constructor" or "__proto__" stay text.
    return ownValue(SERVICE_CATEGORY_LABELS, trimmed) ?? humanize(trimmed);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    const strings = value.filter((item): item is string => typeof item === "string");
    return strings.length > 0 ? strings.map(humanize).join(", ") : "None returned";
  }
  return "Not stated";
}

function Detail({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="border-t border-border pt-3">
      <dt className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm font-medium leading-6 text-foreground [overflow-wrap:anywhere]">
        {formatField(value)}
      </dd>
    </div>
  );
}

function AnalysisResults({
  analysis,
  reviewText,
  rating,
}: {
  analysis: Extract<ReviewAnalysisCallResult, { ok: true }>;
  reviewText: string;
  rating: string;
}) {
  const result = analysis.validation.result;
  const supportingQuote =
    typeof result?.["supporting_quote"] === "string" ? result["supporting_quote"] : "";
  const quoteRange = supportingQuote ? findSupportingQuoteRange(reviewText, supportingQuote) : null;
  const summary = typeof result?.["summary"] === "string" ? result["summary"] : "";
  const uncertaintyNotes =
    typeof result?.["uncertainty_notes"] === "string" ? result["uncertainty_notes"] : "";
  const adjustments = analysis.validation.adjustments ?? [];

  return (
    <section className="mt-8 scroll-mt-24" aria-live="polite" aria-labelledby="analysis-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
            Review output
          </p>
          <h2 id="analysis-title" className="mt-1 text-2xl font-semibold text-foreground">
            Analysis and validation
          </h2>
        </div>
        <Badge
          variant="outline"
          className={
            analysis.validation.passed
              ? "border-positive/30 bg-positive/10 text-positive"
              : "border-negative/30 bg-negative/10 text-negative"
          }
        >
          {analysis.validation.passed ? <CircleCheck /> : <CircleAlert />}
          {analysis.validation.passed ? "PASS" : "FAIL"}
        </Badge>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <section className="analysis-card min-w-0">
          <h3 className="text-base font-semibold text-foreground">Retention signals</h3>
          <dl className="mt-3 grid min-w-0 gap-x-6 sm:grid-cols-2">
            <Detail label="Repeat relevance" value={result?.["repeat_relevant"]} />
            <Detail label="Stated behaviour" value={result?.["stated_behaviour"]} />
            <Detail label="Booking history" value={result?.["booking_history_stated"]} />
            <Detail label="Alternative mentioned" value={result?.["alternative_mentioned"]} />
            <Detail label="Retention relevance" value={result?.["retention_relevance"]} />
            <Detail label="Sentiment" value={result?.["sentiment"]} />
          </dl>
        </section>

        <section className="analysis-card min-w-0">
          <h3 className="text-base font-semibold text-foreground">Journey</h3>
          <dl className="mt-3 grid min-w-0 gap-x-6 sm:grid-cols-2">
            <Detail label="Journey stage" value={result?.["journey_stage"]} />
            <Detail label="Service category" value={result?.["service_category"]} />
            <Detail label="Business vertical" value={result?.["business_vertical"]} />
            <Detail label="Need trigger" value={result?.["need_trigger"]} />
            <Detail label="City mentioned" value={result?.["city_mentioned"]} />
          </dl>
        </section>

        <section className="analysis-card min-w-0">
          <h3 className="text-base font-semibold text-foreground">Themes</h3>
          <dl className="mt-3 grid min-w-0 gap-x-6 sm:grid-cols-2">
            <Detail label="Main theme" value={result?.["main_theme"]} />
            <Detail label="Additional themes" value={result?.["additional_themes"]} />
            <Detail label="Pain point" value={result?.["pain_point"]} />
            <Detail label="Unmet need" value={result?.["unmet_need"]} />
            <Detail label="Discovery questions" value={result?.["discovery_questions"]} />
          </dl>
        </section>

        <section className="analysis-card min-w-0">
          <h3 className="text-base font-semibold text-foreground">Summary</h3>
          <p className="mt-3 text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
            {summary || "No summary was returned."}
          </p>
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
              Uncertainty notes
            </p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
              {uncertaintyNotes || "None stated."}
            </p>
          </div>
        </section>
      </div>

      {adjustments.length > 0 ? (
        <section className="analysis-card mt-4" aria-labelledby="adjustments-title">
          <h3 id="adjustments-title" className="text-base font-semibold text-foreground">
            Evidence adjustments
          </h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            These labels were changed because they did not agree with the review text or with the
            model&rsquo;s other answers. The raw model response below shows the original values.
          </p>
          <ul className="mt-3 divide-y divide-border">
            {adjustments.map((adjustment) => (
              <li key={adjustment.field} className="py-3">
                <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                  {fieldLabel(adjustment.field)}: {formatField(adjustment.from)} &rarr;{" "}
                  {formatField(adjustment.to)}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{adjustment.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="analysis-card mt-4" aria-labelledby="submitted-review-title">
        <div className="flex items-center gap-2">
          <Quote className="size-4 text-primary" aria-hidden="true" />
          <h3 id="submitted-review-title" className="text-sm font-semibold text-foreground">
            Submitted review
          </h3>
          {rating ? (
            <Badge variant="secondary">
              {rating} star{rating === "1" ? "" : "s"}
            </Badge>
          ) : null}
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-foreground [overflow-wrap:anywhere]">
          {quoteRange ? (
            <>
              {reviewText.slice(0, quoteRange.start)}
              <mark className="rounded-sm bg-primary/15 px-0.5 text-foreground">
                {reviewText.slice(quoteRange.start, quoteRange.end)}
              </mark>
              {reviewText.slice(quoteRange.end)}
            </>
          ) : (
            reviewText
          )}
        </p>
      </section>

      <section className="analysis-card mt-4" aria-labelledby="validation-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="validation-title" className="text-base font-semibold text-foreground">
            Automatic checks
          </h3>
          <span className="text-xs text-muted-foreground">
            {analysis.validation.checks.filter((check) => check.passed).length} of{" "}
            {analysis.validation.checks.length} passed
          </span>
        </div>
        <ul className="mt-3 divide-y divide-border">
          {analysis.validation.checks.map((check) => (
            <li key={check.name} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 py-3">
              {check.passed ? (
                <Check className="mt-0.5 size-4 text-positive" role="img" aria-label="Passed" />
              ) : (
                <CircleX className="mt-0.5 size-4 text-negative" role="img" aria-label="Failed" />
              )}
              <div>
                <p className="text-sm font-medium text-foreground">{check.name}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                  {check.reason}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <details className="mt-4 border-y border-border py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-foreground">
          <span>Raw model response</span>
          <ArrowDown className="size-4 text-muted-foreground" aria-hidden="true" />
        </summary>
        <pre className="mt-3 max-h-96 overflow-auto rounded-md bg-muted p-4 text-xs leading-5 text-foreground">
          {analysis.rawResponse || "(The model returned an empty response.)"}
        </pre>
      </details>

      <p className="mt-4 text-xs leading-5 text-muted-foreground">
        This demo uses the same model as the original run (Gemini 3.1 Flash-Lite), called through
        Lovable AI with stricter labelling rules and evidence checks, so results can differ from the
        original n8n run.
      </p>
    </section>
  );
}

function GalleryImage({
  image,
  eager,
}: {
  image: (typeof WORKFLOW_IMAGES)[number];
  eager: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);

  // A server-rendered image can fail before hydration attaches onError, so check once on mount.
  useEffect(() => {
    const element = imageRef.current;
    if (element?.complete && element.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={image.alt}
        className="grid aspect-video w-full place-items-center bg-muted/35 px-4 text-center text-xs leading-5 text-muted-foreground"
      >
        Preview unavailable here. It loads on the published site.
      </div>
    );
  }

  return (
    <a
      href={image.src}
      target="_blank"
      rel="noreferrer"
      className="block bg-muted/35 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <img
        ref={imageRef}
        src={image.src}
        alt={image.alt}
        loading={eager ? "eager" : "lazy"}
        onError={() => setFailed(true)}
        className="aspect-video w-full object-contain"
      />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function OriginalFullRunResult({ sample }: { sample: (typeof SAMPLE_REVIEWS)[number] }) {
  return (
    <section className="analysis-card mt-4" aria-labelledby="original-run-title">
      <div className="border-b border-border pb-3">
        <h3 id="original-run-title" className="text-base font-semibold text-foreground">
          Original full-run result
        </h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          From the original n8n run (Gemini 3.1 Flash-Lite). Small differences can occur.
        </p>
      </div>
      <dl className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {sample.originalRun.map(({ field, value }) => (
          <div key={field} className="min-w-0">
            <dt className="break-words text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
              {fieldLabel(field)}
            </dt>
            <dd className="mt-1 text-sm font-medium text-foreground [overflow-wrap:anywhere]">
              {formatField(value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Index() {
  const invokeAnalysis = useServerFn(analyzeReview);
  const submissionLock = useRef(false);
  const [reviewText, setReviewText] = useState("");
  const [title, setTitle] = useState("");
  const [showTitleField, setShowTitleField] = useState(false);
  const [rating, setRating] = useState("");
  const [activeSection, setActiveSection] = useState<(typeof NAV_SECTIONS)[number]["id"]>("engine");
  const [selectedSample, setSelectedSample] = useState<(typeof SAMPLE_REVIEWS)[number] | null>(
    null,
  );
  const [isRunning, setIsRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Extract<ReviewAnalysisCallResult, { ok: true }> | null>(
    null,
  );

  useEffect(() => {
    const updateActiveSection = () => {
      const headerBottom = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const activeLine = Math.max(headerBottom + 1, 128);
      let currentSection: (typeof NAV_SECTIONS)[number]["id"] = "engine";

      for (const { id } of NAV_SECTIONS) {
        const section = document.getElementById(id);
        if (section && section.getBoundingClientRect().top <= activeLine) {
          currentSection = id;
        }
      }

      setActiveSection(currentSection);
    };

    updateActiveSection();
    window.addEventListener("scroll", updateActiveSection, { passive: true });
    window.addEventListener("resize", updateActiveSection);
    return () => {
      window.removeEventListener("scroll", updateActiveSection);
      window.removeEventListener("resize", updateActiveSection);
    };
  }, []);

  const clearOutput = () => {
    setAnalysis(null);
    setMessage(null);
  };

  const applySample = (sample: (typeof SAMPLE_REVIEWS)[number]) => {
    setReviewText(sample.text);
    setRating(sample.rating);
    setTitle("");
    setShowTitleField(false);
    setSelectedSample(sample);
    clearOutput();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submissionLock.current) return;

    const parsedInput = reviewSubmissionSchema.safeParse({ text: reviewText, title, rating });
    if (!parsedInput.success) {
      const firstIssue = parsedInput.error.issues[0];
      setMessage(firstIssue?.message ?? "Please check the review and try again.");
      return;
    }

    const now = Date.now();
    const waitMs = getRateLimitWaitMs(readLastRequestAt(), now);
    if (waitMs > 0) {
      const seconds = Math.ceil(waitMs / 1000);
      setMessage(
        `Please wait ${seconds} second${seconds === 1 ? "" : "s"} before analysing another review.`,
      );
      return;
    }

    submissionLock.current = true;
    saveLastRequestAt(now);
    setIsRunning(true);
    clearOutput();

    try {
      const response = await invokeAnalysis({ data: parsedInput.data });
      if (response.ok) {
        setAnalysis(response);
      } else {
        setMessage(response.message);
      }
    } catch {
      setMessage(
        "The analysis could not be completed. Your review is still in the form; please try again.",
      );
    } finally {
      submissionLock.current = false;
      setIsRunning(false);
    }
  };

  return (
    <div id="top" className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-50 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <a href="#top" className="flex min-w-0 items-center gap-3 text-foreground">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
              <Check className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-5">
                Customer Review Discovery
              </span>
              <span className="block text-[11px] leading-4 text-muted-foreground">
                Independent research prototype
              </span>
            </span>
          </a>
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-2 text-sm">
            {NAV_SECTIONS.map((section) => {
              const isActive = activeSection === section.id;
              return (
                <a
                  key={section.id}
                  className={`inline-flex min-h-9 items-center rounded-full border px-3 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    isActive
                      ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                      : "border-transparent text-muted-foreground hover:border-primary/30 hover:bg-primary/10 hover:text-primary"
                  }`}
                  href={`#${section.id}`}
                  aria-current={isActive ? "location" : undefined}
                >
                  {section.label}
                </a>
              );
            })}
          </nav>
        </div>
      </header>

      <main>
        <section id="engine" className="scroll-mt-32">
          <div className="mx-auto max-w-7xl px-5 pb-12 pt-10 sm:px-8 sm:pb-16 sm:pt-14">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="outline" className="border-primary/25 bg-primary/5 text-primary">
                  Urban Company repeat-booking study
                </Badge>
                <span className="text-xs text-muted-foreground">One review at a time</span>
              </div>
              <h1 className="mt-5 max-w-3xl text-4xl font-semibold leading-tight text-foreground sm:text-5xl">
                Customer Review Discovery Engine
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
                A closer read of what customers say about returning, switching, and the service
                journey.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="tool-panel mt-9"
              aria-label="Review analysis form"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
                    01 / Try the engine
                  </p>
                  <h2 className="mt-1 text-xl font-semibold text-foreground">
                    Paste a customer review
                  </h2>
                </div>
                <span className="inline-flex items-center gap-2 text-xs text-positive">
                  <span className="size-2 rounded-full bg-positive" aria-hidden="true" />
                  Reviews are not saved
                </span>
              </div>

              <div className="mt-5">
                <p className="mb-3 text-sm leading-6 text-muted-foreground">
                  Try a sample, paste any public Urban Company review from Google Play, the App
                  Store or Trustpilot, or describe your own last booking.
                </p>
                <label
                  htmlFor="review-text"
                  className="mb-2 block text-sm font-medium text-foreground"
                >
                  Review text{" "}
                  <span className="text-negative" aria-hidden="true">
                    *
                  </span>
                </label>
                <Textarea
                  id="review-text"
                  suppressHydrationWarning
                  aria-describedby="review-privacy-note review-character-count"
                  value={reviewText}
                  onChange={(event) => {
                    setReviewText(event.target.value);
                    setSelectedSample(null);
                    clearOutput();
                  }}
                  maxLength={MAX_REVIEW_LENGTH}
                  rows={5}
                  placeholder="Paste the review exactly as written…"
                  className="min-h-36 resize-y rounded-md border-border bg-card px-4 py-3 text-sm leading-6 shadow-none placeholder:text-muted-foreground/80"
                  required
                  disabled={isRunning}
                />
                <div className="mt-2 flex flex-wrap items-start justify-between gap-2">
                  <p id="review-privacy-note" className="text-xs leading-5 text-muted-foreground">
                    Please don't paste names, phone numbers or order IDs. The text is sent to an AI
                    model for analysis and is not stored.
                  </p>
                  <span
                    id="review-character-count"
                    className="text-xs tabular-nums text-muted-foreground"
                  >
                    {reviewText.length.toLocaleString()} / {MAX_REVIEW_LENGTH.toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_220px]">
                <div>
                  {showTitleField ? (
                    <>
                      <label
                        htmlFor="review-title"
                        className="mb-2 block text-sm font-medium text-foreground"
                      >
                        Review title{" "}
                        <span className="font-normal text-muted-foreground">(optional)</span>
                      </label>
                      <Input
                        id="review-title"
                        type="text"
                        value={title}
                        onChange={(event) => {
                          setTitle(event.target.value);
                          setSelectedSample(null);
                          clearOutput();
                        }}
                        maxLength={MAX_TITLE_LENGTH}
                        placeholder="Add a title, if available"
                        className="h-11 rounded-md border-border bg-card shadow-none"
                        disabled={isRunning}
                      />
                    </>
                  ) : (
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto justify-start p-0 text-sm"
                      onClick={() => setShowTitleField(true)}
                      disabled={isRunning}
                    >
                      + Add review title (optional)
                    </Button>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="review-rating"
                    className="mb-2 block text-sm font-medium text-foreground"
                  >
                    Star rating{" "}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <Select
                    value={rating || "not-rated"}
                    onValueChange={(value) => {
                      setRating(value === "not-rated" ? "" : value);
                      setSelectedSample(null);
                      clearOutput();
                    }}
                    disabled={isRunning}
                  >
                    <SelectTrigger
                      id="review-rating"
                      className="h-11 rounded-md border-border bg-card shadow-none"
                    >
                      <Star className="size-4 text-warning" aria-hidden="true" />
                      <SelectValue placeholder="Choose a rating" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="not-rated">Not provided</SelectItem>
                      <SelectItem value="1">1 star</SelectItem>
                      <SelectItem value="2">2 stars</SelectItem>
                      <SelectItem value="3">3 stars</SelectItem>
                      <SelectItem value="4">4 stars</SelectItem>
                      <SelectItem value="5">5 stars</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="mt-6 border-t border-border pt-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">Sample reviews</p>
                  <span className="text-xs text-muted-foreground">Select one to fill the form</span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {SAMPLE_REVIEWS.map((sample) => (
                    <Button
                      key={sample.label}
                      type="button"
                      variant="outline"
                      className="h-auto min-h-11 justify-start whitespace-normal px-3 py-2 text-left text-xs leading-5"
                      onClick={() => applySample(sample)}
                      disabled={isRunning}
                    >
                      {sample.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
                <p className="max-w-xl text-xs leading-5 text-muted-foreground">
                  The analysis checks only what the review explicitly says. It does not confirm
                  actual 90-day return behaviour.
                </p>
                <Button
                  type="submit"
                  size="lg"
                  className="min-w-40"
                  disabled={isRunning || !reviewText.trim()}
                >
                  {isRunning ? (
                    <LoaderCircle className="animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight aria-hidden="true" />
                  )}
                  {isRunning ? "Analysing…" : "Analyse"}
                </Button>
              </div>

              {message ? (
                <p
                  role="alert"
                  className="mt-4 rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm leading-6 text-foreground"
                >
                  {message}
                </p>
              ) : null}
            </form>

            {analysis ? (
              <>
                <AnalysisResults analysis={analysis} reviewText={reviewText} rating={rating} />
                {selectedSample ? <OriginalFullRunResult sample={selectedSample} /> : null}
              </>
            ) : null}
          </div>
        </section>

        <section id="evidence" className="scroll-mt-32 border-y border-border bg-muted/35">
          <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-[11px] font-semibold uppercase tracking-normal text-primary">
                  02 / Evidence
                </p>
                <h2 className="mt-2 text-3xl font-semibold text-foreground">
                  From review collection to checked output
                </h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  A static snapshot of the original research run; the analyzer above is a transient
                  demo.
                </p>
              </div>
              <Button asChild variant="outline" className="bg-background">
                <a
                  href="https://docs.google.com/spreadsheets/d/1s0aeEqiMZNu03AZ5985xs9yByHkI6kRqx7lmSSk80aU/edit?usp=sharing"
                  target="_blank"
                  rel="noreferrer"
                >
                  <ArrowUpRight aria-hidden="true" />
                  Open the full evidence log
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </Button>
            </div>

            <ol className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {FUNNEL_STAGES.map((stage, index) => (
                <li
                  key={stage.label}
                  className="relative min-w-0 border-t-2 border-border bg-background px-4 py-4 sm:px-5"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className={`text-3xl font-semibold tabular-nums ${stage.tone}`}>
                      {stage.number}
                    </span>
                    {index < FUNNEL_STAGES.length - 1 ? (
                      <ArrowRight
                        className="size-4 shrink-0 text-muted-foreground/70"
                        aria-hidden="true"
                      />
                    ) : null}
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-foreground">{stage.label}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{stage.detail}</p>
                </li>
              ))}
            </ol>

            <div className="mt-12 grid min-w-0 gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
              <section aria-labelledby="golden-set-title" className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
                      Manual comparison
                    </p>
                    <h3
                      id="golden-set-title"
                      className="mt-1 text-xl font-semibold text-foreground"
                    >
                      Golden set · 20 reviews (N = 19)
                    </h3>
                  </div>
                  <Badge variant="outline" className="border-primary/25 bg-primary/5 text-primary">
                    Pass bar 80%
                  </Badge>
                </div>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  Hand-labelled blind before seeing AI output. One of the 20 reviews was rejected by
                  the automatic check, so agreement is measured on the remaining 19.
                </p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[440px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th scope="col" className="py-3 pr-4 font-medium">
                          Field
                        </th>
                        <th scope="col" className="py-3 font-medium">
                          Observed agreement
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {GOLDEN_SET.map(([field, agreement]) => (
                        <tr key={field} className="border-b border-border/70 last:border-0">
                          <th scope="row" className="py-3 pr-4 font-medium text-foreground">
                            {field}
                          </th>
                          <td className="py-3 leading-5 text-muted-foreground">{agreement}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section
                aria-labelledby="retention-check-title"
                className="border-t border-border pt-8 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0"
              >
                <div className="border-b border-border pb-4">
                  <p className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
                    Intent vs. warning
                  </p>
                  <h3
                    id="retention-check-title"
                    className="mt-1 text-xl font-semibold text-foreground"
                  >
                    Retention check
                  </h3>
                </div>
                <p className="mt-4 text-sm leading-6 text-muted-foreground">
                  Of 20 reviews the AI labelled{" "}
                  <span className="font-medium text-foreground">will_not_return</span>:
                </p>
                <div className="mt-5 grid grid-cols-3 gap-3">
                  <div className="border-t-2 border-positive pt-3">
                    <p className="text-2xl font-semibold tabular-nums text-positive">4</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      (20%) stated their own intent not to return
                    </p>
                  </div>
                  <div className="border-t-2 border-warning pt-3">
                    <p className="text-2xl font-semibold tabular-nums text-warning">13</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      warnings to others
                    </p>
                  </div>
                  <div className="border-t-2 border-border pt-3">
                    <p className="text-2xl font-semibold tabular-nums text-foreground">3</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">undecided</p>
                  </div>
                </div>
                <div className="mt-7 border-l-2 border-primary pl-4">
                  <p className="text-xs font-semibold uppercase tracking-normal text-muted-foreground">
                    In-scope estimate
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-primary">About 14 of 72</p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Estimated genuine non-return intent in the reviews in scope.
                  </p>
                </div>
              </section>
            </div>
          </div>
        </section>

        <section id="workflow" className="scroll-mt-32">
          <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div className="max-w-2xl">
                <p className="text-[11px] font-semibold uppercase tracking-normal text-primary">
                  03 / How it’s built
                </p>
                <h2 className="mt-2 text-3xl font-semibold text-foreground">
                  A five-stage n8n workflow
                </h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  Reviews are gathered, prepared, analysed, checked, and recorded in Google Sheets.
                </p>
              </div>
              <Button asChild variant="outline">
                <a href="/workflow.json" download="workflow.json">
                  <FileJson2 aria-hidden="true" />
                  <Download aria-hidden="true" />
                  Download workflow (JSON)
                </a>
              </Button>
            </div>

            <ol className="mt-8 grid gap-0 border-y border-border md:grid-cols-5">
              {[
                "Collect reviews from three sources",
                "Remove duplicates and too-short reviews",
                "Gemini tags each review against discovery questions",
                "Automatic checks reject invalid outputs",
                "Results are saved to Google Sheets",
              ].map((step, index) => (
                <li
                  key={step}
                  className="flex gap-3 border-b border-border py-4 last:border-b-0 md:flex-col md:border-b-0 md:border-r md:px-4 md:py-5 md:last:border-r-0 md:first:pl-0"
                >
                  <span className="shrink-0 font-mono text-xs font-medium text-primary">
                    0{index + 1}
                  </span>
                  <span className="text-sm leading-6 text-foreground">{step}</span>
                </li>
              ))}
            </ol>

            <div className="mt-10 flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-normal text-muted-foreground">
                  Workflow gallery
                </p>
                <h3 className="mt-1 text-xl font-semibold text-foreground">
                  Inside the original automation
                </h3>
              </div>
              <span className="text-xs text-muted-foreground">Five supplied workflow views</span>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {WORKFLOW_IMAGES.map((image, index) => (
                <figure key={image.src} className="overflow-hidden border border-border bg-card">
                  <GalleryImage image={image} eager={index === 0} />
                  <figcaption className="min-h-14 border-t border-border px-4 py-3 text-sm font-medium leading-5 text-foreground">
                    <span className="mr-2 font-mono text-xs text-muted-foreground">
                      0{index + 1}
                    </span>
                    {image.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-muted/35">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs leading-5 text-muted-foreground sm:px-8">
          <p>Independent NextLeap PM Fellowship project. Not affiliated with Urban Company.</p>
          <a
            href="#top"
            className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary"
          >
            Back to top <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
}
