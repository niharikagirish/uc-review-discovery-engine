import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { buildReviewRecord, validateReviewAnalysisResponse } from "@/lib/review-analysis";

const modelAnswer: Record<string, unknown> = {};

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return {
    ...actual,
    useServerFn:
      () =>
      async ({ data }: { data: { text: string; title: string; rating: "" } }) => {
        const rawResponse = JSON.stringify(modelAnswer);
        return {
          ok: true,
          rawResponse,
          validation: validateReviewAnalysisResponse(rawResponse, buildReviewRecord(data)),
        };
      },
  };
});

function setAnswer(overrides: Record<string, unknown>) {
  for (const key of Object.keys(modelAnswer)) delete modelAnswer[key];
  Object.assign(modelAnswer, {
    record_key: "demo|manual|1",
    review_id: "demo-1",
    source_platform: "Manual input",
    sentiment: "negative",
    main_theme: "Late professional",
    additional_themes: [],
    pain_point: "",
    unmet_need: "",
    service_category: "unclear",
    journey_stage: "during_service",
    retention_relevance: "low",
    summary: "The professional was late.",
    uncertainty_notes: "",
    business_vertical: "ics",
    booking_history_stated: "unclear",
    stated_behaviour: "none_stated",
    alternative_mentioned: "none",
    need_trigger: "",
    city_mentioned: "",
    repeat_relevant: false,
    discovery_questions: [],
    supporting_quote: "",
    ...overrides,
  });
}

async function analyse(text: string) {
  // The form keeps a 5-second cooldown in localStorage between analyses.
  window.localStorage.clear();
  const { Route } = await import("@/routes/index");
  const Page = Route.options.component as () => React.JSX.Element;
  render(<Page />);
  fireEvent.change(screen.getByLabelText(/Review text/), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: /Analyse/ }));
  await waitFor(() => screen.getByText("Analysis and validation"));
}

describe("analysis results screen", () => {
  it("shows slash labels, extra fields and the adjustments box", async () => {
    setAnswer({ service_category: "ac_appliance", repeat_relevant: true });
    await analyse("The professional came 2 hours late and was rude.");

    expect(screen.getByText("PASS")).toBeInTheDocument();
    expect(screen.getByText("Evidence adjustments")).toBeInTheDocument();
    expect(screen.getByText(/Service category: AC\/appliance → Unclear/)).toBeInTheDocument();
    expect(screen.getByText(/Repeat relevance: Yes → No/)).toBeInTheDocument();
    const results = screen.getByRole("region", { name: "Analysis and validation" });
    expect(within(results).getByText("Sentiment")).toBeInTheDocument();
    expect(within(results).getByText("Business vertical")).toBeInTheDocument();
    expect(within(results).getByText("City mentioned")).toBeInTheDocument();
  });

  it("renders prototype-like words from the model as plain text", async () => {
    setAnswer({ main_theme: "__proto__", pain_point: "constructor", need_trigger: "toString" });
    await analyse("Something odd happened.");

    expect(screen.getByText("Proto")).toBeInTheDocument();
    expect(screen.getByText("Constructor")).toBeInTheDocument();
    expect(screen.getByText("ToString")).toBeInTheDocument();
  });

  it("shows Cleaning/pest for a named cleaning service", async () => {
    setAnswer({ service_category: "cleaning_pest" });
    await analyse("Bathroom deep cleaning never happened.");
    expect(screen.getByText("Cleaning/pest")).toBeInTheDocument();
    expect(screen.queryByText("Evidence adjustments")).not.toBeInTheDocument();
  });
});
