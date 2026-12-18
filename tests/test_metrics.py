"""Deterministic geometry, event, sampling-rate and serialization checks."""

import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from metrics import compute


def static(n):
    frames = np.zeros((n, 26, 3))
    for i in range(2):
        x = 150 + 6 * i
        frames[:, 5 + i] = x + 30, 60, 0.9
        frames[:, 7 + i] = x + 30, 90, 0.9
        frames[:, 9 + i] = x, 90, 0.9
        frames[:, 11 + i] = x, 100, 0.9
        frames[:, 13 + i] = x, 150, 0.9
        frames[:, 15 + i] = x, 200, 0.9
        frames[:, 20 + i] = x + 15, 210, 0.9
        frames[:, 22 + i] = x + 10, 210, 0.9
        frames[:, 24 + i] = x, 205, 0.9
    return frames


def running():
    # A stylized 120 Hz side view with 12 frames of support followed by
    # 18 frames of flight. Four complete, alternating steps.
    f = static(125)
    for side in range(2):
        t = (np.arange(len(f)) - 10 - 30 * side) % 60
        height = np.clip(np.minimum(t - 11, 60 - t) * 8.0, 0, 45)
        f[:, [15 + side, 20 + side, 22 + side, 24 + side], 1] -= height[:, None]
    return f


def marks():
    return [
        {"frame": start + offset, "side": side, "type": name}
        for start, side in [(10, "left"), (40, "right"), (70, "left"), (100, "right")]
        for offset, name in [(0, "contact"), (12, "off")]
    ]


class MetricsTests(unittest.TestCase):
    def test_geometry_and_mirror(self):
        f = static(1)
        f[:, 15] = 100, 150, 0.94
        a = compute(f, 30)["angles"][0]
        self.assertEqual(a["leftKnee"], 90)
        self.assertEqual(a["rightKnee"], 180)
        self.assertEqual(a["rightHip"], 143.1)
        self.assertEqual(a["leftElbow"], 90)
        self.assertEqual(a["trunk"], 36.9)
        f[:, :, 0] = 720 - f[:, :, 0]
        self.assertEqual(compute(f, 30)["angles"][0], a)

    def test_gaps_and_degenerate_segments(self):
        f = static(10)
        f[2, 13, 2] = 0.29
        f[5, 15] = np.nan
        r = compute(f, 120)
        self.assertIsNone(r["angles"][2]["leftKnee"])
        self.assertIsNone(r["angles"][5]["leftKnee"])
        self.assertEqual(r["angles"][5]["rightKnee"], 180)
        self.assertEqual(r["summary"]["quality"], 80)
        json.dumps(r, allow_nan=False)
        f = static(1)
        f[:, 15] = f[:, 13]
        self.assertIsNone(compute(f, 120)["angles"][0]["leftKnee"])

    def test_smoothing_stops_at_missing_landmarks(self):
        f = static(25)
        f[:12, 15] = 100, 150, 0.94  # left knee 90° before the gap, 180° after
        f[:12, 16] = 106, 150, 0.94
        f[12, 15, 2] = 0
        for rate in (120, 240):
            angles = compute(f, rate, events=[])["angles"]
            self.assertEqual([a["leftKnee"] for a in angles], [90] * 12 + [None] + [180] * 12)
            # A gap at the left ankle must not stop filtering the visible right leg.
            self.assertGreater(angles[11]["rightKnee"], 90)
            self.assertLess(angles[13]["rightKnee"], 180)
        f[12] = 0  # complete tracking loss, including the pelvis baseline
        angles = compute(f, 240)["angles"]
        self.assertEqual([a["rightKnee"] for a in angles], [90] * 12 + [None] + [180] * 12)

    def test_clip_with_no_detection(self):
        for f in [[], np.zeros((100, 26, 3))]:
            with self.subTest(n=len(f)):
                r = compute(f, 29.97, timing=True)
                self.assertEqual(r["events"], [])
                self.assertEqual(r["summary"]["quality"], 0)
                self.assertIsNone(r["summary"]["trunk"])
                self.assertIsNone(r["summary"]["flightMs"])
                json.dumps(r, allow_nan=False)

    def test_static_clip_has_no_events(self):
        self.assertFalse(compute(static(150), 30)["events"])

    def test_synthetic_crossings_and_camera_motion(self):
        for pan in [False, True]:
            with self.subTest(pan=pan):
                f = running()
                if pan:
                    f[:, :, 0] += np.arange(len(f))[:, None] * 3
                    f[:, :, 1] += np.arange(len(f))[:, None] * 0.1
                r = compute(f, 120)
                self.assertTrue(r["autoEvents"])
                self.assertEqual(len(r["events"]), 8)
                for a, b in zip(r["events"], marks()):
                    self.assertEqual((a["type"], a["side"]), (b["type"], b["side"]))
                    self.assertLessEqual(abs(a["frame"] - b["frame"]), 1)
                self.assertIsNone(r["summary"]["cadence"])
                self.assertIsNone(r["summary"]["flightMs"])

    def test_empty_override_differs_from_auto(self):
        r = compute(running(), 120, events=[], timing=True)
        self.assertFalse(r["autoEvents"])
        self.assertEqual(r["events"], [])
        self.assertIsNone(r["summary"]["cadence"])

    def test_manual_events_and_timebase(self):
        f = static(125)
        r = compute(f, 120, events=marks()[::-1], timing=True)
        self.assertFalse(r["autoEvents"])
        self.assertEqual(r["events"], marks())
        self.assertEqual(r["summary"]["cadence"], 240)
        self.assertEqual(r["summary"]["contactMs"], 100)
        self.assertEqual(r["summary"]["flightMs"], 150)
        for setting in [False, "false", 1, None]:
            s = compute(f, 120, events=marks(), timing=setting)["summary"]
            self.assertIsNone(s["cadence"])
            self.assertIsNone(s["contactMs"])
            self.assertIsNone(s["flightMs"])
        low = compute(f, 60, events=marks(), timing=True)["summary"]
        self.assertEqual(low["cadence"], 120)
        self.assertIsNone(low["contactMs"])
        self.assertIsNone(low["flightMs"])

    def test_incomplete_or_unreliable_events(self):
        f = static(125)
        s = compute(f, 120, events=marks()[:3], timing=True)["summary"]
        self.assertIsNone(s["cadence"])
        self.assertIsNone(s["flightMs"])
        self.assertIsNone(s["contactMs"])
        all_left = [dict(e, side="left") for e in marks()]
        s = compute(f, 120, events=all_left, timing=True)["summary"]
        self.assertIsNone(s["cadence"])
        self.assertIsNone(s["flightMs"])

    def test_inputs_validated(self):
        f = static(125)
        for fps in [0, -24, float("nan"), float("inf"), False]:
            with self.assertRaises(ValueError):
                compute(f, fps)
        with self.assertRaises(ValueError):
            compute(f[:, :17], 30)
        first = marks()[0]
        for event in [
            dict(first, frame=125),
            dict(first, frame=-1),
            dict(first, frame=1.5),
            dict(first, frame=True),
            dict(first, type="foo"),
            dict(first, side="up"),
            first,
            {},
            "bad",
        ]:
            with self.assertRaises(ValueError):
                compute(f, 120, events=[first, event])


if __name__ == "__main__":
    unittest.main()
