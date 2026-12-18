"""Regression checks for retrieval grounding and comparison semantics."""

import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from synthetic_demo import isolated_demo

import app
import coach


class CompareCoachTests(unittest.TestCase):
    def setUp(self):
        isolated_demo(self)
        self.client = TestClient(app.app, base_url="http://127.0.0.1:8765", headers={"X-Sprint": "1"})
        self.addCleanup(self.client.close)
        self.run = app.read("demo")
        self.ref = {"id": "demo", "revision": self.run["revision"]}
        self.payload = {
            "a": dict(self.ref, frame=36),
            "b": dict(self.ref, frame=38),
            "side": "left",
            "joint": "Knee",
        }
        self.url = "/api/compare/coach"

    def test_alignment_evidence_and_sources(self):
        with patch.object(
            coach,
            "_call",
            return_value={
                "message": {
                    "content": json.dumps(
                        {
                            "topic": "compare",
                            "review": "先核对两段视频中同侧脚触地的标记，再回看髋膝踝连线与动作是否吻合。",
                        }
                    )
                }
            },
        ) as call:
            result = self.client.post(self.url, json=self.payload)
            self.assertEqual(result.status_code, 200)
            answer = result.json()
            self.assertIn("第 37 帧", answer["answer"])
            self.assertIn("第 39 帧", answer["answer"])
            self.assertEqual(answer["method"], "ollama")
            self.assertIn("compare", [n["id"] for n in answer["sources"]])
            prompt = call.call_args.args[1]["messages"][-1]["content"]
            for note in answer["sources"]:
                self.assertIn(note["text"], prompt)
            self.assertNotIn(self.run["name"], prompt)
            self.assertEqual(app.read("demo"), self.run)

    def test_unknown_topic_and_frame(self):
        with patch.object(coach, "_call") as model:
            self.assertEqual(
                self.client.post(self.url, json=dict(self.payload, joint="waist")).status_code, 422
            )
            self.assertEqual(
                self.client.post(
                    self.url, json=dict(self.payload, a=dict(self.ref, frame=9999))
                ).status_code,
                422,
            )
            self.assertEqual(
                self.client.post(
                    self.url, json=dict(self.payload, a=dict(self.ref, frame=1, revision="expired"))
                ).status_code,
                409,
            )
            model.assert_not_called()

    def test_unobserved_angle_is_missing(self):
        entries = [
            dict(frame=i, stage="途中跑", events=[], quality=90, angles={"leftKnee": None}, demo=False)
            for i in [7, 11]
        ]
        with patch.object(
            coach, "_call", return_value={"message": {"content": '{"topic":"compare","review":"999°"}'}}
        ):
            ans = coach.compare(entries, "left", "Knee")
        self.assertIn("缺测", ans["answer"])
        self.assertNotIn("999", ans["answer"])
        self.assertEqual(ans["method"], "rule")

    def test_catalog_and_single_prompt(self):
        self.assertIn("current", [n["id"] for n in self.client.get("/api/knowledge").json()])
        ctx = {
            "frameCount": 6,
            "currentFrame": 1,
            "samples": [{"frame": 1, "rightKnee": 140}],
            "summary": {},
            "events": [],
        }
        with patch.object(
            coach, "_call", return_value={"message": {"content": '{"topic":"current","review":"check"}'}}
        ) as call:
            result = coach.ask(ctx, "分析当前帧")
        self.assertIn(result["sources"][0]["text"], call.call_args.args[1]["messages"][-1]["content"])
        self.assertIn("140.0°", result["answer"])
