#!/usr/bin/env python3
"""
Fetch all videos from a YouTube playlist and write to data/livestreams.json.

Required env vars:
  YOUTUBE_API_KEY  - YouTube Data API v3 key (stored as a GitHub secret)
  PLAYLIST_ID      - YouTube playlist ID (optional override)
"""

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from http_client import create_retry_session

API_KEY = os.environ.get("YOUTUBE_API_KEY", "")
PLAYLIST_ID = os.environ.get("PLAYLIST_ID", "PLc7fktTRMBow1ksFW020hx2XEKabaD5Vd")
OUTPUT_FILE = Path(__file__).parent.parent / "data" / "livestreams.json"
CHATS_DIR   = Path(__file__).parent.parent / "public" / "chats"
BASE_URL = "https://www.googleapis.com/youtube/v3/playlistItems"
HTTP = create_retry_session()
TRANSIENT_403_REASONS = frozenset({"rateLimitExceeded", "userRateLimitExceeded"})
TRANSIENT_403_RETRIES = 3
TRANSIENT_403_BACKOFF_BASE = 2.0


def _sanitize_error_text(value: str, api_key: str) -> str:
    cleaned = " ".join(str(value).split())
    if api_key:
        cleaned = cleaned.replace(api_key, "***")
    return cleaned[:200]


def _extract_youtube_error(resp, api_key: str) -> tuple[list[str], str]:
    try:
        payload = resp.json()
    except ValueError:
        return [], ""

    if not isinstance(payload, dict):
        return [], ""
    error = payload.get("error")
    if not isinstance(error, dict):
        return [], ""

    reasons: list[str] = []
    domains: list[str] = []
    for entry in error.get("errors", []):
        if not isinstance(entry, dict):
            continue
        reason = entry.get("reason")
        if isinstance(reason, str) and reason and reason not in reasons:
            reasons.append(reason)
        domain = entry.get("domain")
        if isinstance(domain, str) and domain and domain not in domains:
            domains.append(domain)

    parts: list[str] = []
    if reasons:
        parts.append(f"reason={','.join(reasons)}")
    if domains:
        parts.append(f"domain={','.join(domains)}")
    message = error.get("message")
    if isinstance(message, str) and message.strip():
        parts.append(f"message={_sanitize_error_text(message, api_key)}")
    return reasons, "; ".join(parts)


def _get_playlist_page(params: dict) -> dict:
    for attempt in range(TRANSIENT_403_RETRIES + 1):
        resp = HTTP.get(
            BASE_URL,
            params=params,
            headers={"X-Goog-Api-Key": API_KEY},
            timeout=30,
        )
        if resp.status_code == 403:
            reasons, details = _extract_youtube_error(resp, API_KEY)
            if (
                any(reason in TRANSIENT_403_REASONS for reason in reasons)
                and attempt < TRANSIENT_403_RETRIES
            ):
                delay = TRANSIENT_403_BACKOFF_BASE * (2 ** attempt)
                print(
                    f"Transient YouTube API 403 ({details}); retrying in {delay:.1f}s "
                    f"(attempt {attempt + 1}/{TRANSIENT_403_RETRIES}).",
                    file=sys.stderr,
                )
                time.sleep(delay)
                continue
            print(
                "Error 403: Check the YouTube API credential, API access, and quota.",
                file=sys.stderr,
            )
            if details:
                print(f"YouTube API 403 details: {details}", file=sys.stderr)
            sys.exit(1)
        resp.raise_for_status()
        return resp.json()
    sys.exit(1)


def fetch_playlist_items() -> list:
    items = []
    next_page_token = None

    while True:
        params = {
            "part": "snippet",
            "playlistId": PLAYLIST_ID,
            "maxResults": 50,
        }
        if next_page_token:
            params["pageToken"] = next_page_token

        data = _get_playlist_page(params)

        for item in data.get("items", []):
            snippet = item.get("snippet", {})
            resource = snippet.get("resourceId", {})
            video_id = resource.get("videoId", "")
            if not video_id:
                continue

            title = snippet.get("title", "")
            # Skip deleted / private videos
            if title in ("Deleted video", "Private video", "[Private video]", "[Deleted video]"):
                continue

            published_at = snippet.get("publishedAt", "")
            date_str = ""
            if published_at:
                try:
                    dt = datetime.fromisoformat(published_at.replace("Z", "+00:00"))
                    date_str = dt.strftime("%B %d, %Y")
                except ValueError:
                    date_str = published_at[:10]

            thumbnails = snippet.get("thumbnails", {})
            thumbnail = (
                thumbnails.get("medium", {}).get("url")
                or thumbnails.get("default", {}).get("url")
                or f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg"
            )

            description = snippet.get("description", "").strip()

            items.append({
                "videoId": video_id,
                "title": title,
                "description": description,
                "publishedAt": published_at,
                "date": date_str,
                "thumbnail": thumbnail,
                "twitchVodId": None,
                "hasChatReplay": False,
            })

        next_page_token = data.get("nextPageToken")
        if not next_page_token:
            break

    return items


def _emit_github_output(key: str, value: str) -> None:
    """Write a key=value pair to GITHUB_OUTPUT if running in GitHub Actions."""
    github_output = os.environ.get("GITHUB_OUTPUT")
    if github_output:
        with open(github_output, "a") as fh:
            fh.write(f"{key}={value}\n")


def refresh_chat_replay_flags() -> None:
    if not OUTPUT_FILE.exists():
        print(f"Error: {OUTPUT_FILE} not found.", file=sys.stderr)
        sys.exit(1)

    data = json.loads(OUTPUT_FILE.read_text())
    items = data.get("items", [])
    CHATS_DIR.mkdir(parents=True, exist_ok=True)

    changed = 0
    for item in items:
        vid = item.get("videoId", "")
        has_chat = bool(vid and (CHATS_DIR / f"{vid}.json").exists())
        if item.get("hasChatReplay") != has_chat:
            item["hasChatReplay"] = has_chat
            changed += 1

    OUTPUT_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(f"Refreshed chat replay flags for {len(items)} videos ({changed} changed).")
    _emit_github_output("data_changed", "true" if changed else "false")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Fetch YouTube livestream playlist metadata.")
    parser.add_argument(
        "--refresh-chat-flags",
        action="store_true",
        help="Update hasChatReplay flags in data/livestreams.json from public/chats/ without calling the YouTube API.",
    )
    args = parser.parse_args(argv)

    if args.refresh_chat_flags:
        refresh_chat_replay_flags()
        return

    if not API_KEY:
        print("Error: YOUTUBE_API_KEY environment variable is not set.", file=sys.stderr)
        sys.exit(1)

    print(f"Fetching playlist: {PLAYLIST_ID}")
    items = fetch_playlist_items()
    print(f"Fetched {len(items)} videos.")

    # Load existing data to preserve twitchVodId and detect meaningful changes
    existing_by_id: dict[str, dict] = {}
    existing_updated: str = ""
    if OUTPUT_FILE.exists():
        try:
            existing_data = json.loads(OUTPUT_FILE.read_text())
            existing_updated = existing_data.get("updated", "")
            for entry in existing_data.get("items", []):
                vid = entry.get("videoId")
                if vid:
                    existing_by_id[vid] = entry
        except (json.JSONDecodeError, OSError):
            pass

    # Deduplicate by videoId, preserving first occurrence (playlist order)
    seen_ids: set[str] = set()
    unique_items: list[dict] = []
    for item in items:
        vid = item["videoId"]
        if vid not in seen_ids:
            seen_ids.add(vid)
            unique_items.append(item)
    if len(unique_items) < len(items):
        print(f"Removed {len(items) - len(unique_items)} duplicate video(s).")
    items = unique_items

    # Set twitchVodId and hasChatReplay
    CHATS_DIR.mkdir(parents=True, exist_ok=True)
    for item in items:
        vid = item["videoId"]
        existing = existing_by_id.get(vid, {})
        if existing.get("twitchVodId"):
            item["twitchVodId"] = existing["twitchVodId"]
        item["hasChatReplay"] = (CHATS_DIR / f"{vid}.json").exists()

    # Detect meaningful content changes: new videos or title/description updates
    existing_ids = set(existing_by_id.keys())
    new_ids = {item["videoId"] for item in items}
    added = new_ids - existing_ids
    changed = {
        item["videoId"] for item in items
        if item["videoId"] in existing_by_id
        and (
            item["title"] != existing_by_id[item["videoId"]].get("title", "")
            or item["description"] != existing_by_id[item["videoId"]].get("description", "")
        )
    }
    content_changed = bool(added or changed)

    if content_changed:
        if added:
            print(f"New videos detected: {added}")
        if changed:
            print(f"Updated title/description for: {changed}")
        updated_ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    else:
        print("No new videos or description changes detected.")
        updated_ts = existing_updated or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    output = {
        "updated": updated_ts,
        "items": items,
    }

    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_FILE.write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n")
    print(f"Written to {OUTPUT_FILE}")

    _emit_github_output("data_changed", "true" if content_changed else "false")


if __name__ == "__main__":
    main()
