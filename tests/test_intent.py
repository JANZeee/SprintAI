"""Regression coverage for the chat router, split measurement and record isolation."""

import unittest
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from synthetic_demo import isolated_demo

import app
import intent
import split_metrics


class Routing(unittest.TestCase):
    def setUp(self):
        isolated_demo(self)
        self.d = app.read("demo")
        self.c = self.enterContext(
            TestClient(app.app, base_url="http://127.0.0.1:8765", headers={"X-Sprint": "1"})
        )

    def test_greeting_and_offtopic_never_generate_a_report(self):
        with (
            patch.object(app.advanced, "prepare", side_effect=AssertionError("RAG invoked")),
            patch("coach.ask", side_effect=AssertionError("model invoked")),
        ):
            for provider in ("openai", "llama", "ollama"):
                for question in (
                    "你好",
                    "教练您好！",
                    "你好呀",
                    "在吗？",
                    "hello",
                    "谢谢你",
                    "你是谁",
                    "今天天气怎么样",
                ):
                    params = dict(
                        provider=provider, frame=7, revision=self.d["revision"], question=question
                    )
                    a = self.c.post("/api/runs/demo/coach", json=params)
                    self.assertEqual(a.status_code, 200)
                    self.assertEqual(a.json()[-1]["kind"], "chat")
                    self.assertNotIn("膝", a.json()[-1]["answer"])
                    self.assertEqual(
                        self.c.post("/api/runs/demo/evidence", json=params).json()["sources"], []
                    )
        self.assertEqual(app.read("demo")["messages"], [])

    def test_real_questions(self):
        for q in (
            "你好，步频多少？",
            "你好，怎么改善落地位置",
            "第 27 帧",
            "胳膊怎么摆",
            "支撑与腾空时间",
            "综合分析",
            "分析当前帧",
            "分析一下我的动作",
            "",
        ):
            self.assertIsNone(intent.reply(q), q)

    def test_noop_edit_and_stale_message(self):
        record = self.d
        record["messages"] = [{"uid": "recent", "question": "如何换腿"}]
        app.save(app.folder("demo") / "analysis.json", record)
        change = dict(revision=record["revision"], stage=record["stage"], events=record["events"])
        r = self.c.put("/api/runs/demo", json=change)
        self.assertEqual(r.json()["messages"], record["messages"])
        self.assertEqual(r.json()["revision"], record["revision"])
        self.assertEqual(self.c.put("/api/runs/demo", json=dict(change, events=[])).status_code, 409)
        self.assertEqual(
            self.c.put(
                "/api/runs/demo", json=dict(change, events=[], messageRevision="recent")
            ).status_code,
            200,
        )

    def test_corrupt_records_are_isolated(self):
        for value, id in (("{", "a" * 16), ("{}", "b" * 16)):
            directory = app.folder(id)
            directory.mkdir()
            (directory / "analysis.json").write_text(value)
        self.assertEqual([r["id"] for r in self.c.get("/api/runs").json()], ["demo"])

    def test_split_must_be_recomputed(self):
        record = dict(self.d, demo=False, sampleFps=120, timing=True)
        given = split_metrics.Split(start=0, end=120, distance=10, seconds=4, source="frames")
        result = split_metrics.split_result(record, given)
        self.assertEqual(result["mps"], 10)
        self.assertEqual(result["kmh"], 36)
        record["timing"] = False
        with self.assertRaises(HTTPException):
            split_metrics.split_result(record, given)
        given.source = "manual"
        self.assertEqual(split_metrics.split_result(record, given)["mps"], 2.5)
        with self.assertRaises(HTTPException):
            split_metrics.split_result(self.d, given)

    def test_unknown_time_has_no_invented_measures(self):
        result = split_metrics.timing_text(self.d)
        self.assertNotIn("步/分", result)
        self.assertNotIn("毫秒", result)
        self.assertNotIn("米/秒", split_metrics.split_text(None))
