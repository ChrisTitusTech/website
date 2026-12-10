import { describe, expect, it } from "vitest";
import {
  buildEventPayload,
  classifyGoalClick,
  extractUtm,
  isTrackableHost,
  sendEvent,
} from "../../src/scripts/analytics";

describe("first-party website analytics tracker", () => {
  it("allows only canonical production hosts and excludes localhost and preview hosts", () => {
    expect(isTrackableHost("christitus.com")).toBe(true);
    expect(isTrackableHost("www.christitus.com")).toBe(true);
    expect(isTrackableHost("localhost")).toBe(false);
    expect(isTrackableHost("127.0.0.1")).toBe(false);
    expect(isTrackableHost("preview.christitus.pages.dev")).toBe(false);
  });

  it("extracts allowlisted UTM parameters and strips query/fragment from event URL", () => {
    const utm = extractUtm(
      "?utm_source=youtube&utm_medium=video&utm_campaign=winutil&token=secret",
    );
    expect(utm).toEqual({
      source: "youtube",
      medium: "video",
      campaign: "winutil",
    });

    const payload = buildEventPayload(
      "pageview",
      "https://christitus.com/windows-tool/?utm_source=youtube&token=secret#install",
      "https://youtube.com/watch?v=abc",
    );
    expect(payload.v).toBe(1);
    expect(payload.site).toBe("christitus-web");
    expect(payload.url).toBe("https://christitus.com/windows-tool/");
    expect(payload.utm).toEqual({ source: "youtube" });
  });

  it("classifies outbound store clicks and approved download actions only", () => {
    expect(
      classifyGoalClick(
        "https://cttstore.com/products/winutil",
        "https://christitus.com/",
      ),
    ).toEqual({
      name: "outbound_store",
      props: { target: "cttstore.com" },
    });

    expect(
      classifyGoalClick(
        "https://christitus.com/downloads/winutil.ps1",
        "https://christitus.com/downloads/",
      ),
    ).toEqual({
      name: "download",
      props: { file: "winutil.ps1" },
    });

    expect(
      classifyGoalClick(
        "/downloads/linux-toolbox/",
        "https://christitus.com/downloads/",
      ),
    ).toEqual({
      name: "download",
      props: { file: "linux-toolbox" },
    });

    // Regular internal navigation and unrelated external links are not goals
    expect(
      classifyGoalClick("/posts/my-article/", "https://christitus.com/"),
    ).toBeNull();
    expect(
      classifyGoalClick(
        "https://github.com/ChrisTitusTech",
        "https://christitus.com/",
      ),
    ).toBeNull();
  });

  it("sends CORS-safelisted text/plain POST with credentials omitted and keepalive", () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return new Response(null, { status: 202 });
    }) as typeof fetch;

    const payload = buildEventPayload(
      "pageview",
      "https://christitus.com/linux/",
      "https://google.com/",
    );
    sendEvent(payload, "https://collect.christitus.com/api/event", mockFetch);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://collect.christitus.com/api/event");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.mode).toBe("cors");
    expect(calls[0]?.init?.credentials).toBe("omit");
    expect(calls[0]?.init?.keepalive).toBe(true);
    expect(calls[0]?.init?.headers).toEqual({
      "Content-Type": "text/plain;charset=UTF-8",
    });
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(payload);
  });

  it("swallows transport errors so tracking never breaks navigation or rendering", () => {
    const payload = buildEventPayload(
      "pageview",
      "https://christitus.com/",
      "",
    );
    expect(() =>
      sendEvent(payload, "http://[::1]:1/unreachable"),
    ).not.toThrow();
  });
});
