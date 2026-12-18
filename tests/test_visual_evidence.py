"""Synthetic HALPE26 fixtures and colour-coded local MP4 frames only."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
from test_evidence import sample

import evidence
import visual_evidence as visual


class Selection(unittest.TestCase):
    def setUp(self):
        self.record = sample()
        self.signals = evidence.extract(self.record, include_contact=True)

    def test_pair_touchdown_and_toeoff_in_same_support(self):
        # The hip-at-contact median and hip-at-off median can come from
        # different steps. Recover each toe-off's own adjacent touchdown.
        self.signals["hips"]["frames"] = [112, 22]
        self.signals["hipContact"]["frames"] = [40, 70]
        before = json.dumps(self.record)
        self.assertEqual(visual.select(self.record, self.signals), [10, 22, 100, 112])
        self.assertEqual(json.dumps(self.record), before)

    def test_knee_review_uses_measured_midpoint(self):
        signals = {"knees": {"frames": [10, 16, 40, 46], "reliable": True}}
        self.assertEqual(visual.select(self.record, signals), [10, 16, 40, 46])

    def test_single_support_and_null_readings(self):
        signals = {"hips": {"frames": [22], "reliable": True}}
        self.assertEqual(visual.select(self.record, signals), [10, 16, 22])
        self.record["frames"][16] = None
        self.assertEqual(visual.select(self.record, signals), [10, 22])
        self.record["frames"][10][15][2] = 0.29
        self.assertEqual(visual.select(self.record, signals), [])

    def test_no_guessing_missing_or_mismatched_events(self):
        self.assertFalse(visual.select(self.record, {}))
        self.assertFalse(visual.select(self.record, {"knees": {"frames": [10], "reliable": False}}))
        self.record["events"][1]["side"] = "right"
        self.assertFalse(visual.select(self.record, {"hips": {"frames": [22], "reliable": True}}))

    def test_demo_and_reimported_overlay_never_become_clean_images(self):
        for run in (
            {**self.record, "demo": True},
            {**self.record, "name": "SprintAI-0000000000000000.motion.mp4"},
            {**self.record, "name": "SprintAI-0000000000000000 (1).mp4"},
        ):
            self.assertEqual(visual.select(run, self.signals), [])
            self.assertEqual(visual.build(run, None, [10]), (b"", {}))


class PairedImages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.record = sample()
        cls.record.update(id="PRIVATE-ID", name="private-recording.mp4")
        folder = Path(cls.enterClassContext(tempfile.TemporaryDirectory()))
        cls.path = folder / "video.mp4"
        video = cv2.VideoWriter(
            str(cls.path),
            cv2.VideoWriter_fourcc(*"mp4v"),
            120,
            (cls.record["width"], cls.record["height"]),
        )
        if not video.isOpened():
            raise RuntimeError("The local OpenCV build does not support MP4 fixtures.")
        try:
            for index in range(len(cls.record["frames"])):
                # Use distinct solid BGR colours for the selected frames.
                color = {10: (222, 0, 0), 22: (0, 222, 0)}.get(index, (0, 0, 222))
                video.write(
                    np.full((cls.record["height"], cls.record["width"], 3), color, dtype=np.uint8)
                )
        finally:
            video.release()

    def test_exact_frame_order_and_no_identifiers(self):
        jpg, meta = visual.build(self.record, self.path, [22, -1, 10, 10, None, 500])
        self.assertEqual(meta["frames"], [10, 22])
        self.assertEqual(meta["labels"], ["第 11 帧 · 左脚触地", "第 23 帧 · 左脚离地"])
        self.assertEqual(set(meta), {"frames", "labels", "legend"})
        self.assertNotIn("private", json.dumps(meta).lower())
        sheet = cv2.imdecode(np.frombuffer(jpg, dtype=np.uint8), cv2.IMREAD_COLOR)
        # Top-left and top-right cells actually contain the requested source
        # pixels. No skeleton is drawn into the original image cells.
        tile = visual._TILE
        for left, channel in ((0, 0), (sheet.shape[1] - tile, 1)):
            mean = sheet[:tile, left : left + tile].mean(axis=(0, 1))
            self.assertGreater(mean[channel], 200)
            self.assertLess(np.delete(mean, channel).max(), 10)
        self.assertGreater(sheet[-tile:].std(), 15)

    def test_missing_joints_and_failing_decoder(self):
        run = {**self.record, "frames": list(self.record["frames"])}
        run["frames"][10] = []
        run["frames"][22] = [list(p) for p in run["frames"][22]]
        run["frames"][22][9] = [float("nan"), 88, 1]
        img, info = visual.build(run, self.path, [10, 22])
        self.assertTrue(img)
        self.assertEqual(info["frames"], [22])
        with patch.object(cv2, "VideoCapture", side_effect=cv2.error("no decoder")):
            self.assertEqual(visual.build(self.record, self.path, [10]), (b"", {}))
        self.assertEqual(visual.build(self.record, self.path.with_name("missing.mp4"), [10]), (b"", {}))
        self.assertEqual(visual.build({**self.record, "width": 560}, self.path, [10]), (b"", {}))
        self.assertEqual(
            visual.build({**self.record, "frames": self.record["frames"][:-1]}, self.path, [10]),
            (b"", {}),
        )

    def test_bounded_and_manual_annotations(self):
        run = {**self.record, "autoEvents": False}
        img, meta = visual.build(run, self.path, [10, 16, 22, 40, 52, 70])
        self.assertEqual(meta["frames"], [10, 16, 22, 40])
        self.assertIn("支撑中段", meta["labels"][1])
        self.assertIn("手动标记", meta["legend"])
        self.assertTrue(img.startswith(b"\xff\xd8"))
