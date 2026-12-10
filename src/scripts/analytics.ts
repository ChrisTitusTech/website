export const COLLECTOR_ENDPOINT = "https://collect.christitus.com/api/event";
export const SITE_ID = "christitus-web";

const TRACKABLE_HOSTS = new Set(["christitus.com", "www.christitus.com"]);
const STORE_HOSTS = new Set(["cttstore.com", "www.cttstore.com"]);
const DOWNLOAD_EXTENSIONS = /\.(exe|zip|ps1|sh|iso|appimage|deb|rpm)$/i;
const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;

export interface AnalyticsEventPayload {
  v: 1;
  eventId: string;
  site: typeof SITE_ID;
  name: "pageview" | "outbound_store" | "download";
  url: string;
  referrer: string | null;
  utm?: Record<string, string>;
  occurredAt: string;
  props?: Record<string, string>;
}

export function isTrackableHost(hostname: string): boolean {
  return TRACKABLE_HOSTS.has(hostname.toLowerCase());
}

export function extractUtm(search: string): Record<string, string> | undefined {
  if (!search) return undefined;
  const params = new URLSearchParams(search);
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const val = params.get(key)?.trim();
    if (val) utm[key.slice(4)] = val.slice(0, 100);
  }
  return Object.keys(utm).length > 0 ? utm : undefined;
}

export function classifyGoalClick(
  href: string,
  baseHref: string,
  hasDownloadAttr = false,
): {
  name: "outbound_store" | "download";
  props: Record<string, string>;
} | null {
  if (!href) return null;
  let targetUrl: URL;
  try {
    targetUrl = new URL(href, baseHref);
  } catch {
    return null;
  }
  if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
    return null;
  }

  const host = targetUrl.hostname.toLowerCase();
  if (STORE_HOSTS.has(host)) {
    return { name: "outbound_store", props: { target: "cttstore.com" } };
  }

  const path = targetUrl.pathname;
  if (hasDownloadAttr || DOWNLOAD_EXTENSIONS.test(path)) {
    const file =
      path.split("/").filter(Boolean).at(-1)?.slice(0, 120) ?? "download";
    return { name: "download", props: { file } };
  }

  if (
    TRACKABLE_HOSTS.has(host) &&
    path.startsWith("/downloads/") &&
    path !== "/downloads/"
  ) {
    const slug = path.replace(/^\/downloads\//, "").replace(/\/$/, "");
    if (slug) {
      return { name: "download", props: { file: slug.slice(0, 120) } };
    }
  }

  return null;
}

function makeEventId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function buildEventPayload(
  name: AnalyticsEventPayload["name"],
  locationUrl: string,
  referrer: string,
  props?: Record<string, string>,
): AnalyticsEventPayload {
  const parsed = new URL(locationUrl);
  const utm = extractUtm(parsed.search);
  return {
    v: 1,
    eventId: makeEventId(),
    site: SITE_ID,
    name,
    url: `${parsed.origin}${parsed.pathname}`,
    referrer: referrer || null,
    ...(utm ? { utm } : {}),
    occurredAt: new Date().toISOString(),
    ...(props ? { props } : {}),
  };
}

export function sendEvent(
  payload: AnalyticsEventPayload,
  endpoint = COLLECTOR_ENDPOINT,
  fetchImpl: typeof fetch | undefined = typeof fetch === "function"
    ? fetch
    : undefined,
): void {
  try {
    const body = JSON.stringify(payload);
    // Use CORS-safelisted text/plain with credentials: "omit" and keepalive so
    // browsers never trigger a preflight or silently drop cross-origin beacons.
    if (typeof fetchImpl === "function") {
      void fetchImpl(endpoint, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        keepalive: true,
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body,
      }).catch(() => {
        /* Never block or surface analytics transport errors. */
      });
    }
  } catch {
    /* Never block navigation, downloads, or page rendering. */
  }
}

let initialized = false;

export function initAnalytics(
  transport: (payload: AnalyticsEventPayload) => void = sendEvent,
): boolean {
  if (initialized) return false;
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  if (!isTrackableHost(window.location.hostname)) {
    return false;
  }
  initialized = true;

  transport(
    buildEventPayload("pageview", window.location.href, document.referrer),
  );

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      const goal = classifyGoalClick(
        anchor.getAttribute("href") ?? "",
        window.location.href,
        anchor.hasAttribute("download"),
      );
      if (!goal) return;
      transport(
        buildEventPayload(
          goal.name,
          window.location.href,
          document.referrer,
          goal.props,
        ),
      );
    },
    { passive: true },
  );

  return true;
}

export function _resetAnalyticsForTest(): void {
  initialized = false;
}
