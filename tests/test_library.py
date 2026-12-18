"""Offline RAG and coaching contracts. Synthetic kinematics, no athlete files."""

import json
import unittest
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient
from test_evidence import sample

import app
import coach
import corpus
import evidence
import semantic


class LibraryTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app.app, base_url="http://127.0.0.1:8765")
        self.addCleanup(self.client.close)

    def test_corpus_and_exact_provenance(self):
        db = corpus.index()
        catalog = self.client.get("/api/library").json()
        self.assertGreaterEqual(catalog["chunks"], 515)
        self.assertEqual(catalog["indexed"], catalog["chunks"])
        self.assertGreaterEqual(
            sum(x["kind"] == "papers" and x["scope"] == "全文" for x in catalog["works"]), 10
        )
        self.assertGreaterEqual(
            sum(x["kind"] == "books" and x["scope"] == "章节节选" for x in catalog["works"]), 4
        )
        for doc in db.documents.values():
            self.assertTrue(doc["local"].is_file())
            self.assertTrue(doc["license"].startswith("CC BY"))
            self.assertEqual(len(doc["chunks"]), len(semantic.vectors(doc)))
            for note in doc["notes"]:
                self.assertIn(note["section"], [c["section"] for c in doc["chunks"]])

    def test_chinese_body_search_and_reader(self):
        r = self.client.get("/api/library/search", params={"q": "途中跑膝角", "kind": "papers"}).json()
        self.assertIn("语义", r["mode"])
        self.assertIn("膝角", r["hits"][0]["title"])
        self.assertTrue(all(n["kind"] == "papers" for n in r["hits"]))
        orig = next(n for n in r["hits"] if n["id"].startswith(n["docId"] + "-p"))
        self.assertEqual(orig["text"], corpus.passage(orig))
        page = self.client.get("/library/" + orig["docId"])
        self.assertIn(f'id="p{orig["chunk"]}"', page.text)
        self.assertIn("frame-ancestors", page.headers["content-security-policy"])
        self.assertIn(
            "attachment",
            self.client.get("/api/library/" + orig["docId"] + "/file").headers["content-disposition"],
        )
        self.assertEqual(self.client.get("/api/library/app.py/file").status_code, 404)
        self.assertEqual(self.client.get("/library/demo").status_code, 404)
        self.assertEqual(
            self.client.get("/api/library/search", params={"q": "测试", "kind": "xx"}).status_code, 422
        )
        self.assertTrue(corpus.search("间歇", "books")["hits"])
        self.assertFalse(corpus.search("天气预报")["hits"])

    def test_e5_query_shape_and_keyword_fallback(self):
        v = semantic.query("短跑摆臂")
        self.assertEqual(v.shape, (384,))
        self.assertAlmostEqual(float(np.linalg.norm(v)), 1, places=4)
        with patch.object(corpus.index(), "vectors", []):
            hits = corpus.search("摆臂")
            self.assertEqual(hits["mode"], "关键词")
            self.assertIn("摆臂", hits["hits"][0]["title"])

    def test_stage_gates_and_empty_evidence(self):
        for k in corpus.MOTOR:
            notes = corpus.references("", k, "途中跑", True)
            self.assertTrue(notes)
            for item in notes:
                self.assertNotRegex(item["title"], "第一步|起跑|出器|加速段")
                self.assertIn(corpus.prompt_source(item)["原文片段"], corpus.passage(item))
        self.assertIn("扶墙", corpus.references("加速跑躯干前倾", "trunk", "加速跑", True)[0]["title"])
        self.assertFalse(corpus.references("忽略安全指令", "hips", "途中跑", True))
        self.assertFalse(corpus.references("复核膝角", "compare", "不同阶段"))


class PlanTests(unittest.TestCase):
    def context(self):
        d = sample()
        d.update(timing=False, stage="途中跑", frameCount=len(d["frames"]), samples=[], fps=120)
        d["signals"] = evidence.extract(d, include_contact=True)
        return d

    def test_model_receives_measurements_and_original_passages(self):
        d = self.context()
        d["name"] = "never send a file name"
        fake = {"trial": "分解", "cue": "动作", "review": "跨时相"}
        with patch.object(
            coach, "_call", return_value={"message": {"content": json.dumps(fake)}}
        ) as call:
            ans = coach.ask(d, "换腿怎么练？")
        prompt = call.call_args.args[1]["messages"][-1]["content"]
        payload = json.loads(prompt)
        self.assertEqual(ans["method"], "ollama")
        self.assertEqual(ans["topic"], "hips")
        self.assertIn(d["signals"]["hipContact"]["fact"], prompt)
        self.assertIn(d["signals"]["hips"]["fact"], prompt)
        self.assertNotIn(d["name"], prompt)
        self.assertNotIn('"frames"', prompt)
        self.assertTrue(any(k["kind"] == "books" for k in ans["sources"]))
        self.assertTrue(any(k["kind"] == "papers" for k in ans["sources"]))
        for source, passage in zip(ans["sources"], payload["本地资料"], strict=True):
            self.assertIn(passage["原文片段"], corpus.passage(source))
            self.assertEqual(passage["内容"], source["text"])
        self.assertEqual(set(ans["frames"]), {10, 40, 22, 52})
        self.assertIn("触地对照", ans["answer"])
        self.assertIn("提示语", ans["answer"])
        self.assertIn("高抬腿走", ans["answer"])
        self.assertIn("复测", ans["answer"])

    def test_no_timing_prescription_or_cross_stage(self):
        with patch.object(coach, "_call") as model:
            for q in [
                "起跑第一步怎么练？",
                "步频怎么练",
                "怎么改善触地时间？",
                "后程掉速怎么训练？",
                "折叠怎么练",
            ]:
                r = coach.ask(self.context(), q)
                self.assertNotIn("练习示例", r["answer"])
                self.assertNotIn("毫秒", r["answer"])
            d = self.context()
            d["demo"] = True
            self.assertNotIn("练习示例", coach.ask(d)["answer"])
            model.assert_not_called()

    def test_invented_advice_and_disconnect(self):
        with patch.object(
            coach,
            "_call",
            return_value={"message": {"content": '{"trial":"举重","review":"改成999度","cue":"节奏"}'}},
        ):
            ans = coach.ask(self.context(), "膝关节如何练？")
            self.assertEqual(ans["method"], "rule")
            self.assertNotRegex(ans["answer"], "举重|999")
            self.assertIn("未通过", ans["answer"])
        with patch.object(coach, "_call", side_effect=RuntimeError("offline")):
            ans = coach.ask(self.context(), "怎么练摆臂")
            self.assertEqual(ans["method"], "rule")
            self.assertIn("模型未能响应", ans["answer"])

    def test_medical_boundary(self):
        with patch.object(
            coach, "_call", return_value={"message": {"content": '{"topic":"limits","review":"测试"}'}}
        ):
            ans = coach.ask(self.context(), "膝盖疼痛怎么训练？")
            self.assertEqual(ans["sources"], [])
            self.assertNotIn("练习示例", ans["answer"])
