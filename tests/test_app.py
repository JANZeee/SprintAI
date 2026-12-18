"""End-to-end service tests use an isolated synthetic demo."""

import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from synthetic_demo import isolated_demo

import app
import media


class ServiceTests(unittest.TestCase):
    def setUp(self):
        isolated_demo(self, video=self._testMethodName == "test_seeking")
        self.client = TestClient(app.app, base_url="http://127.0.0.1:8765")
        self.addCleanup(self.client.close)
        self.headers = {"X-Sprint": "1"}
        self.path = "/api/runs/demo"
        self.d = self.client.get(self.path).json()

    def test_demo_guard(self):
        self.assertEqual(self.d["frameCount"], 122)
        self.assertTrue(self.d["demo"])
        self.assertIsNone(self.d["summary"]["contactMs"])
        payload = {"stage": "途中跑", "timing": True, "sampleFps": 120, "revision": self.d["revision"]}
        self.assertEqual(self.client.put(self.path, json=payload, headers=self.headers).status_code, 400)
        self.assertEqual(self.client.delete(self.path, headers=self.headers).status_code, 400)

    def test_edit_and_stale_revision(self):
        payload = {"stage": "途中跑", "events": [], "revision": self.d["revision"]}
        result = self.client.put(self.path, json=payload, headers=self.headers)
        self.assertEqual(result.json()["events"], [])
        self.assertEqual(result.json()["messages"], [])
        self.assertFalse(result.json()["autoEvents"])
        self.assertEqual(self.client.put(self.path, json=payload, headers=self.headers).status_code, 409)

    def test_loopback_guards(self):
        self.assertEqual(self.client.delete(self.path).status_code, 403)
        self.assertEqual(
            self.client.delete(
                self.path, headers={"Origin": "https://example.org", **self.headers}
            ).status_code,
            403,
        )
        self.assertEqual(self.client.get("/api/ping", headers={"Host": "example.org"}).status_code, 400)

    def test_frame_question_passes_evidence_not_video(self):
        with patch("coach.ask", return_value={"answer": "复核", "frames": [49]}) as ask:
            q = {"question": "第 50 帧", "frame": 36, "revision": self.d["revision"]}
            res = self.client.post(self.path + "/coach", json=q, headers=self.headers)
            self.assertEqual(res.status_code, 200)
            context = ask.call_args.args[0]
            self.assertIn(49, [s["frame"] for s in context["samples"]])
            self.assertNotIn("frames", context)
            self.assertNotIn("name", context)
            self.assertEqual(res.json()[-1]["frames"], [49])

    def test_invalid_media(self):
        with self.assertRaises(ValueError):
            media.metadata(app.DATA / "demo" / "analysis.json")

    def test_seeking(self):
        video = self.client.get(self.path + "/video", headers={"Range": "bytes=0-99"})
        self.assertEqual(video.status_code, 206)
        self.assertEqual(len(video.content), 100)
