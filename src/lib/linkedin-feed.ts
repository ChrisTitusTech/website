import site from "../data/site.json" with { type: "json" };
import { summaryText, zonedMidnight } from "./content-logic";

export const LINKEDIN_FEED_YEARS = 1;
export const LINKEDIN_FEED_MAX_SUMMARY = 220;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "...",
  ldquo: '"',
  lsquo: "'",
  lt: "<",
  mdash: "-",
  nbsp: " ",
  ndash: "-",
  quot: '"',
  rdquo: '"',
  rsquo: "'",
};

function zonedDateParts(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
  };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function recentYearCutoff(
  instant: Date,
  years = LINKEDIN_FEED_YEARS,
  timeZone = site.timeZone,
): string {
  const { year, month, day } = zonedDateParts(instant, timeZone);
  const targetYear = year - years;
  const clampedDay =
    month === 2 && day === 29 && !isLeapYear(targetYear) ? 28 : day;
  return `${targetYear}-${String(month).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export function isWithinRecentYears(
  data: { date: string },
  instant: Date,
  years = LINKEDIN_FEED_YEARS,
  timeZone = site.timeZone,
): boolean {
  const cutoff = recentYearCutoff(instant, years, timeZone);
  if (/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return data.date >= cutoff;
  return new Date(data.date).getTime() >= zonedMidnight(cutoff, timeZone);
}

export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, entity) => {
    const lower = String(entity).toLowerCase();
    if (lower.startsWith("#x")) {
      const codePoint = Number.parseInt(lower.slice(2), 16);
      return codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    if (lower.startsWith("#")) {
      const codePoint = Number.parseInt(lower.slice(1), 10);
      return codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : match;
    }
    return NAMED_ENTITIES[lower] ?? match;
  });
}

export function truncateWordBoundary(
  value: string,
  maxLength = LINKEDIN_FEED_MAX_SUMMARY,
): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const limit = Math.max(0, maxLength - 3);
  const sliced = normalized.slice(0, limit);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > limit * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[\s,.;:!?-]+$/, "")}...`;
}

export function linkedinFeedSummary(
  post: { data: { description?: string }; body?: string },
  maxLength = LINKEDIN_FEED_MAX_SUMMARY,
): string {
  const rawDescription = post.data.description?.trim();
  // Decode entities before summaryText so its "#" stripping never turns "&#8220;" into "& 8220;".
  const base = rawDescription
    ? decodeHtmlEntities(rawDescription).replace(/<[^>]+>/g, " ")
    : summaryText(decodeHtmlEntities(post.body ?? ""), maxLength * 2);
  const cleaned = base.replace(/\s+/g, " ").trim();
  return truncateWordBoundary(cleaned, maxLength);
}
