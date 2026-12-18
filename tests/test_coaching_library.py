"""Offline regression checks for the feedback and sprint measurement papers."""

import hashlib
import json
import unittest
from unittest.mock import patch

import corpus
import semantic


class CoachingLibraryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = semantic.LIB / "coaching"
        cls.docs = json.loads((cls.folder / "index.json").read_text("utf-8"))
        cls.notes = json.loads((semantic.ROOT / "static/coach_notes.json").read_text("utf-8"))

    def test_source_files_and_licenses(self):
        manifest = (self.folder / "README.md").read_text("utf-8")
        self.assertGreaterEqual(len(self.docs), 16)
        self.assertGreaterEqual(sum(len(d["chunks"]) for d in self.docs), 582)
        for doc in self.docs:
            with self.subTest(pmc=doc["id"]):
                raw = (self.folder / doc["file"]).read_bytes()
                self.assertIn(doc["id"].upper().encode(), raw)
                self.assertIn(b"creativecommons.org/licenses/by/4.0/", raw)
                self.assertEqual("CC BY 4.0", doc["license"])
                self.assertIn(doc["url"], manifest)
                self.assertIn(hashlib.sha256(raw).hexdigest(), manifest)

    def test_each_note_has_one_source_and_a_review_instruction(self):
        self.assertGreaterEqual(sum(len(d["notes"]) for d in self.docs), 25)
        for doc in self.docs:
            self.assertTrue(doc["notes"])
            for i, note in enumerate(doc["notes"]):
                key = f"{doc['id']}-{i}"
                with self.subTest(note=key):
                    matches = [
                        c for c in doc["chunks"] if c["section"] == note["section"]
                        and note["anchor"].casefold() in c["text"].casefold()
                    ]
                    self.assertEqual(len(matches), 1)
                    for field in ("takeaway", "check"):
                        text = self.notes[key][field]
                        self.assertTrue(text.strip())
                        self.assertIn(text, note["text"])

    def test_coaching_search_without_model_download(self):
        cases = {
            "节拍器 步频": "pmc11927899",
            "起跑器 身材比例": "pmc6436800",
            "弯道半径 内侧腿": "pmc11093109",
            "手机计时 起始帧": "pmc9003053",
            "青少年 口令": "pmc9980803",
            "反馈时机": "pmc7371850",
        }
        with patch.object(corpus.index(), "vectors", []):
            for query, source in cases.items():
                with self.subTest(query=query):
                    hits = corpus.search(query, "papers")["hits"][:3]
                    self.assertIn(source, [h["id"].split("-")[0] for h in hits])
