from __future__ import annotations

import importlib.util
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from urllib3.exceptions import MaxRetryError, ProtocolError


ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))

from http_client import (  # noqa: E402
    RETRY_COUNT,
    RETRYABLE_STATUS_CODES,
    build_retry_policy,
    create_retry_session,
)


class RetryPolicyTests(unittest.TestCase):
    def test_mounts_the_same_bounded_policy_for_http_and_https(self) -> None:
        session = create_retry_session()

        for prefix in ("http://", "https://"):
            retry = session.get_adapter(prefix).max_retries
            self.assertEqual(retry.total, RETRY_COUNT)
            self.assertEqual(retry.connect, RETRY_COUNT)
            self.assertEqual(retry.read, RETRY_COUNT)
            self.assertEqual(retry.status, RETRY_COUNT)
            self.assertEqual(retry.other, 0)
            self.assertEqual(retry.backoff_max, 30.0)
            self.assertEqual(retry.retry_after_max, 60)
            self.assertTrue(retry.respect_retry_after_header)

    def test_retries_only_transient_statuses_for_get_and_token_post(self) -> None:
        retry = build_retry_policy()

        for status in RETRYABLE_STATUS_CODES:
            self.assertTrue(retry.is_retry("GET", status))
            self.assertTrue(retry.is_retry("POST", status))
        for status in (400, 401, 403, 404):
            self.assertFalse(retry.is_retry("GET", status))
            self.assertFalse(retry.is_retry("POST", status))

    def test_retry_after_is_honored_but_bounded(self) -> None:
        retry = build_retry_policy()
        response = Mock(headers={"Retry-After": "120"})

        self.assertEqual(retry.get_retry_after(response), 60)

    def test_connection_reset_is_retried_then_fails_closed_when_exhausted(self) -> None:
        retry = build_retry_policy()
        error = ProtocolError(
            "Connection aborted.",
            ConnectionResetError(104, "Connection reset by peer"),
        )

        for remaining in range(RETRY_COUNT - 1, -1, -1):
            retry = retry.increment(method="GET", url="/playlistItems", error=error)
            self.assertEqual(retry.total, remaining)
            self.assertEqual(retry.read, remaining)

        with self.assertRaises(MaxRetryError):
            retry.increment(method="GET", url="/playlistItems", error=error)


class YouTubeCredentialTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        spec = importlib.util.spec_from_file_location(
            "fetch_livestreams_test_module",
            SCRIPTS / "fetch-livestreams.py",
        )
        if spec is None or spec.loader is None:
            raise RuntimeError("could not load fetch-livestreams.py")
        cls.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.module)

    def test_api_key_uses_header_and_never_query_parameters(self) -> None:
        secret = "test-secret-do-not-log"
        response = Mock(status_code=200)
        response.json.return_value = {"items": []}

        with (
            patch.object(self.module, "API_KEY", secret),
            patch.object(self.module.HTTP, "get", return_value=response) as get,
        ):
            self.assertEqual(self.module.fetch_playlist_items(), [])

        _, kwargs = get.call_args
        self.assertNotIn("key", kwargs["params"])
        self.assertEqual(kwargs["headers"], {"X-Goog-Api-Key": secret})
        self.assertNotIn(secret, get.call_args.args[0])
        response.raise_for_status.assert_called_once_with()

    def test_403_logs_sanitized_reason_and_fails_immediately_for_quota(self) -> None:
        secret = "test-secret-do-not-log"
        response = Mock(status_code=403)
        response.json.return_value = {
            "error": {
                "code": 403,
                "message": f"Quota exceeded for key {secret}",
                "errors": [
                    {
                        "domain": "youtube.quota",
                        "reason": "quotaExceeded",
                    }
                ],
            }
        }

        stderr = io.StringIO()
        with (
            patch.object(self.module, "API_KEY", secret),
            patch.object(self.module.HTTP, "get", return_value=response) as get,
            patch.object(self.module.time, "sleep") as sleep,
            patch("sys.stderr", stderr),
        ):
            with self.assertRaises(SystemExit) as exit_info:
                self.module.fetch_playlist_items()

        self.assertEqual(exit_info.exception.code, 1)
        self.assertEqual(get.call_count, 1)
        sleep.assert_not_called()
        output = stderr.getvalue()
        self.assertIn("reason=quotaExceeded", output)
        self.assertIn("domain=youtube.quota", output)
        self.assertNotIn(secret, output)
        self.assertIn("***", output)

    def test_transient_403_rate_limit_retries_and_succeeds(self) -> None:
        rate_limited = Mock(status_code=403)
        rate_limited.json.return_value = {
            "error": {
                "code": 403,
                "message": "Rate Limit Exceeded",
                "errors": [
                    {
                        "domain": "usageLimits",
                        "reason": "rateLimitExceeded",
                    }
                ],
            }
        }
        ok = Mock(status_code=200)
        ok.json.return_value = {"items": []}

        with (
            patch.object(self.module, "API_KEY", "test-key"),
            patch.object(
                self.module.HTTP, "get", side_effect=[rate_limited, ok]
            ) as get,
            patch.object(self.module.time, "sleep") as sleep,
        ):
            self.assertEqual(self.module.fetch_playlist_items(), [])

        self.assertEqual(get.call_count, 2)
        sleep.assert_called_once_with(self.module.TRANSIENT_403_BACKOFF_BASE)
        ok.raise_for_status.assert_called_once_with()

    def test_refresh_chat_flags_updates_locally_without_youtube_api(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            output_file = root / "livestreams.json"
            chats_dir = root / "chats"
            chats_dir.mkdir()
            (chats_dir / "abc123.json").write_text("{}\n", encoding="utf-8")
            output_file.write_text(
                json.dumps(
                    {
                        "updated": "2026-12-15T18:12:00Z",
                        "items": [
                            {
                                "videoId": "abc123",
                                "title": "Stream 1",
                                "twitchVodId": "999",
                                "hasChatReplay": False,
                            },
                            {
                                "videoId": "def456",
                                "title": "Stream 2",
                                "twitchVodId": None,
                                "hasChatReplay": True,
                            },
                        ],
                    }
                ),
                encoding="utf-8",
            )

            with (
                patch.object(self.module, "API_KEY", ""),
                patch.object(self.module, "OUTPUT_FILE", output_file),
                patch.object(self.module, "CHATS_DIR", chats_dir),
                patch.object(self.module.HTTP, "get") as get,
            ):
                self.module.main(["--refresh-chat-flags"])

            get.assert_not_called()
            updated = json.loads(output_file.read_text(encoding="utf-8"))
            self.assertEqual(updated["updated"], "2026-12-15T18:12:00Z")
            self.assertEqual(updated["items"][0]["twitchVodId"], "999")
            self.assertTrue(updated["items"][0]["hasChatReplay"])
            self.assertFalse(updated["items"][1]["hasChatReplay"])


if __name__ == "__main__":
    unittest.main()
