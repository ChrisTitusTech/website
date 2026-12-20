import { describe, expect, it } from "vitest";

import {
  decodeHtmlEntities,
  isWithinRecentYears,
  linkedinFeedSummary,
  recentYearCutoff,
  truncateWordBoundary,
} from "../../src/lib/linkedin-feed";

describe("linkedin RSS feed", () => {
  const instant = new Date("2026-12-19T18:00:00Z");

  it("computes the rolling 1-year cutoff and handles leap days", () => {
    expect(recentYearCutoff(instant, 1, "America/Chicago")).toBe("2025-12-19");
    expect(
      recentYearCutoff(new Date("2024-02-29T18:00:00Z"), 1, "America/Chicago"),
    ).toBe("2023-02-28");
  });

  it("includes only articles from the past year", () => {
    expect(isWithinRecentYears({ date: "2025-12-19" }, instant)).toBe(true);
    expect(isWithinRecentYears({ date: "2025-12-18" }, instant)).toBe(false);
    expect(
      isWithinRecentYears({ date: "2025-12-19T00:00:00-06:00" }, instant),
    ).toBe(true);
    expect(
      isWithinRecentYears({ date: "2025-12-18T23:59:59-06:00" }, instant),
    ).toBe(false);
    expect(
      isWithinRecentYears({ date: "2011-03-23T15:35:23+00:00" }, instant),
    ).toBe(false);
    expect(isWithinRecentYears({ date: "2026-12-12" }, instant)).toBe(true);
  });

  it("decodes numeric and named HTML entities cleanly", () => {
    expect(
      decodeHtmlEntities(
        "Configure &#8220;Outlook Anywhere&#8221; &amp; users&#8217; settings.",
      ),
    ).toBe("Configure \u201cOutlook Anywhere\u201d & users\u2019 settings.");
    expect(decodeHtmlEntities("Hex &#x201C;quotes&#x201D; &nbsp; here")).toBe(
      "Hex \u201cquotes\u201d   here",
    );
  });

  it("truncates summaries on word boundaries without mid-word cuts", () => {
    const text =
      "This is a clean summary sentence that should break neatly between words rather than cutting off halfway through a term.";
    const truncated = truncateWordBoundary(text, 75);
    expect(truncated.length).toBeLessThanOrEqual(75);
    expect(truncated.endsWith("...")).toBe(true);
    expect(truncated).not.toMatch(/\b[a-z]\.\.\.$/i);
    expect(truncateWordBoundary("Short text.", 75)).toBe("Short text.");
  });

  it("prefers front-matter description and falls back to plain body text", () => {
    expect(
      linkedinFeedSummary({
        data: { description: "Use &#8220;WinGet&#8221; for fast updates." },
        body: "Ignored body copy.",
      }),
    ).toBe("Use \u201cWinGet\u201d for fast updates.");
    expect(
      linkedinFeedSummary({
        data: {},
        body: "By default you can configure &#8220;**Outlook**&#8221;.\n\n<!--more-->More details.",
      }),
    ).toBe("By default you can configure \u201c Outlook \u201d.");
  });
});
