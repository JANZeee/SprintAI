"""Coach evidence tests use synthetic HALPE26 tracks only."""

import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from evidence import extract
from metrics import compute


def sample(durations=(12, 12, 12, 12)):
    points = np.zeros((30 * len(durations) + 6, 26, 3))
    for k in range(2):
        x = 198 + 4 * k
        points[:, 5 + k] = x, 60, 0.96
        points[:, 7 + k] = x + 5, 83, 0.96
        points[:, 9 + k] = x + 20, 91, 0.96
        points[:, 11 + k] = x, 100, 0.96
        points[:, 13 + k] = x + 5, 130, 0.96
        points[:, 15 + k] = x - 10, 150, 0.96
    events = []
    for i, duration in enumerate(durations):
        k = i % 2
        side = ("left", "right")[k]
        start = 10 + 30 * i
        stop = start + duration
        events.extend(
            [
                {"frame": start, "side": side, "type": "contact"},
                {"frame": stop, "side": side, "type": "off"},
            ]
        )
        points[start : stop + 1, 15 + k, 0] = 200 + np.linspace(12, -22, duration + 1)
        points[start : stop + 1, 15 + k, 1] = 170
    points[:, 20:22] = points[:, 15:17] + [9, 4, 0]
    points[:, 24:26] = points[:, 15:17] + [-5, 4, 0]
    return dict(
        width=640,
        height=360,
        sampleFps=120,
        timing=True,
        demo=False,
        frames=points.tolist(),
        **compute(points, 120, events=events, timing=True),
    )


class EvidenceTests(unittest.TestCase):
    def test_schema_frames_and_phase(self):
        d = sample()
        for i in range(4):
            a = 10 + 30 * i
            side = ("left", "right")[i % 2]
            other = ("right", "left")[i % 2]
            for j in range(13):
                d["angles"][a + j][side + "Knee"] = 160 - 2 * j
                d["angles"][a + j][side + "Elbow"] = 90 + j
            d["angles"][a + 12][other + "Hip"] = 113 + i % 2
        before = json.dumps(d, allow_nan=False)
        out = extract(d)
        self.assertEqual(before, json.dumps(d, allow_nan=False))
        self.assertEqual(set(out), {"knees", "elbows", "hips", "trunk", "foot", "timing"})
        json.dumps(out, allow_nan=False)
        for key, entry in out.items():
            with self.subTest(topic=key):
                self.assertEqual(set(entry), {"fact", "focus", "caution", "frames", "reliable", "count"})
                self.assertTrue(entry["reliable"])
                self.assertEqual(entry["count"], 4)
                self.assertTrue(entry["focus"])
                self.assertTrue(entry["caution"])
        self.assertEqual(out["knees"]["frames"], [10, 16, 40, 46])
        self.assertIn("第11→17帧 160.0°→148.0°", out["knees"]["fact"])
        self.assertIn("-12.0°", out["knees"]["fact"])
        self.assertIn("+12.0°", out["elbows"]["fact"])
        self.assertIn("第23帧左脚离地，右髋 113.0°", out["hips"]["fact"])
        self.assertIn("100.0 毫秒", out["timing"]["fact"])

    def test_scale_mirror_and_pan(self):
        d = sample()
        foot = extract(d)["foot"]
        self.assertIn("+", foot["fact"])
        f = np.asarray(d["frames"])
        f[:, :, 0] = 550 - f[:, :, 0] * 1.5 - np.arange(len(f))[:, None]
        f[:, :, 1] *= 1.5
        d["frames"] = f.tolist()
        self.assertEqual(foot, extract(d)["foot"])

    def test_foot_requires_verified_direction(self):
        d = sample()
        for frame in d["frames"]:
            for k in range(2):
                frame[20 + k][0] = frame[24 + k][0] - 12
        result = extract(d)
        self.assertFalse(result["foot"]["reliable"])
        self.assertTrue(result["trunk"]["reliable"])

    def test_gate_real_clock(self):
        for setting, rate in [(False, 240), ("true", 120), (True, 60), (True, None), (True, False)]:
            d = sample()
            d.update(timing=setting, sampleFps=rate)
            result = extract(d)
            with self.subTest(timing=setting, rate=rate):
                self.assertTrue(result["knees"]["reliable"])
                self.assertFalse(result["timing"]["reliable"])
                self.assertNotIn("毫秒", result["timing"]["fact"])
        d = sample()
        d["demo"] = True
        self.assertFalse(any(r["reliable"] for r in extract(d).values()))

    def test_no_pooling_across_switches_and_gaps(self):
        for mode in ["translate", "scale", "missing", "repeated", "partial"]:
            d = sample()
            if mode == "repeated":
                for e in d["events"]:
                    e["side"] = "left"
            elif mode == "partial":
                d["events"] = d["events"][:5]
            else:
                f = np.asarray(d["frames"])
                if mode == "missing":
                    f[59, 11, 2] = 0.1
                elif mode == "translate":
                    f[60:, :, 0] += 130
                elif mode == "scale":
                    f[60:, :, :2] *= 1.7
                d["frames"] = f.tolist()
            with self.subTest(mode=mode):
                self.assertFalse(any(r["reliable"] for r in extract(d).values()))

    def test_local_quality_and_outliers(self):
        d = sample((6, 12, 12, 12, 12, 5))
        d["summary"]["quality"] = 15.0
        d["timing"] = False
        out = extract(d)
        self.assertEqual(out["trunk"]["count"], 4)
        self.assertIn("全片覆盖偏低", out["knees"]["caution"])
        self.assertTrue(out["foot"]["reliable"])
        for r in out.values():
            self.assertTrue(all(40 <= n <= 142 for n in r["frames"]))

    def test_missing_or_jumping_joint_only_affects_its_topic(self):
        d = sample()
        d["frames"][10][9][2] = 0.29
        out = extract(d)
        self.assertEqual(out["elbows"]["count"], 2)
        self.assertNotIn("左侧", out["elbows"]["fact"])
        self.assertIn("不能比较左右", out["elbows"]["caution"])
        d["angles"][43]["rightElbow"] = 15
        out = extract(d)
        self.assertFalse(out["elbows"]["reliable"])
        self.assertTrue(out["trunk"]["reliable"])
        self.assertTrue(out["knees"]["reliable"])

    def test_no_speed_or_stance_time_for_impossible_intervals(self):
        d = sample()
        d["sampleFps"] = 480
        out = extract(d)
        self.assertFalse(out["timing"]["reliable"])
        self.assertNotIn("毫秒", out["timing"]["fact"])
        self.assertNotIn("速度", out["timing"]["fact"])

    def test_geometry_and_truncation(self):
        for mode in ["cropped", "front", "static", "inverted"]:
            d = sample()
            f = np.asarray(d["frames"])
            if mode == "cropped":
                d["height"] = 169
            elif mode == "front":
                f[:, 11, 0] = 176
                f[:, 12, 0] = 224
            elif mode == "static":
                f[:, 15:17, 0] = 199
            elif mode == "inverted":
                f[:, 15:17, 1] = 300 - f[:, 15:17, 1]
            d["frames"] = f.tolist()
            with self.subTest(mode=mode):
                self.assertFalse(any(r["reliable"] for r in extract(d).values()))

    def test_empty_and_corrupt_inputs(self):
        for d in (
            {},
            {"frames": [[], []]},
            {"frames": [["bad"]]},
            dict(sample(), angles=True),
            dict(sample(), events=1),
            dict(sample(), events=[None, {}, {"frame": -1}]),
        ):
            self.assertFalse(any(r["reliable"] for r in extract(d).values()))


if __name__ == "__main__":
    unittest.main()
