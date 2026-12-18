"""Synthetic HALPE tracks only. Never load a stored recording in the test suite."""

import json
import unittest

import numpy as np

from test_evidence import sample

import evidence
from stride_context import extract


def case():
    run = sample()
    for contact in run["events"][::2]:
        a = contact["frame"]
        side = int(contact["side"] == "right")
        for j in (1, 2):
            run["frames"][a - j][15 + side] = [212 + 3 * j, 170 - j, 0.9]
    return run, evidence.extract(run, include_contact=True)


class ContextTests(unittest.TestCase):
    def test_measurement_labels_are_from_the_same_target_frames(self):
        run, signals = case()
        short = {}
        extract(run, signals, highlights=short)
        self.assertEqual(set(short), {"elbows", "foot", "trunk", "hips"})
        self.assertIn("左肘", short["elbows"])
        self.assertIn("左脚离地时右髋", short["hips"])
        self.assertIn("右脚落地", short["trunk"])
        self.assertIn("左踝", short["foot"])

    def test_representatives_and_no_mutation(self):
        run, signals = case()
        before = json.dumps((run, signals))
        out = extract(run, signals)
        self.assertEqual(before, json.dumps((run, signals)))
        self.assertEqual(set(out), {"elbows", "trunk", "hips", "foot"})
        self.assertIn("左臂第11/17/23帧 +12.3/+12.3/+12.3°", out["elbows"])
        self.assertIn("左踝第9/11/13帧 +25.4%/+17.0%/+9.0%", out["foot"])
        self.assertEqual(out["foot"].count("连续后移"), 2)
        self.assertIn("左脚离地时右髋第21/23/25帧", out["hips"])
        self.assertIn("右脚触地第39/41/43帧", out["trunk"])
        self.assertNotRegex(str(out), "制动力|速度|诊断")

    def test_arm_uses_shoulder_and_elbow_independently_of_flexion(self):
        run, signals = case()
        refs = {"elbows": dict(signals["elbows"], frames=[10, 22])}
        for i in range(13):
            run["frames"][10 + i][7][0] = 198 + (i - 6) * 2
        trace = extract(run, refs)["elbows"]
        self.assertIn("-27.6/+0.0/+27.6°", trace)
        self.assertNotIn("右臂", trace)
        for i in range(13):
            run["frames"][10 + i][9][1] += i
            run["angles"][10 + i]["leftElbow"] = 120 - i * 4
        self.assertEqual(trace, extract(run, refs)["elbows"])

    def test_mirror_scale_and_pan(self):
        run, signals = case()
        expected = extract(run, signals)
        points = np.array(run["frames"])
        points[:, :, 0] = 550 - 1.5 * points[:, :, 0] - np.arange(len(points))[:, None]
        points[:, :, 1] *= 1.5
        run["frames"] = points.tolist()
        self.assertEqual(expected, extract(run, evidence.extract(run, include_contact=True)))

    def test_unreported_neighbors_must_be_trusted(self):
        for topic, frame, joint, ref in (
            ("elbows", 12, 7, [10, 22]),
            ("foot", 9, 15, [10]),
            ("hips", 23, 14, [22]),
            ("trunk", 9, 6, [10]),
        ):
            with self.subTest(topic=topic):
                run, signals = case()
                refs = {topic: dict(signals[topic], frames=ref)}
                run["frames"][frame][joint][2] = 0.29
                self.assertEqual(extract(run, refs), {})
                run["frames"][frame][joint][2] = 0.9
                run["frames"][frame][joint][0] += 90
                self.assertEqual(extract(run, refs), {})

    def test_direction_and_reversal(self):
        run, signals = case()
        run["frames"][9][15][0] = 211
        out = extract(run, {"foot": dict(signals["foot"], frames=[10])})
        self.assertNotIn("连续后移", out["foot"])
        for frame in run["frames"]:
            for k in range(2):
                frame[20 + k][0] = frame[24 + k][0] - 10
        self.assertEqual(set(extract(run, signals)), {"trunk", "hips"})

    def test_empty_stale_unreliable_or_demo(self):
        run, signals = case()
        for bad in (
            None,
            {},
            {"elbows": None},
            {"hips": dict(signals["hips"], frames=[10])},
            {"foot": dict(signals["foot"], reliable=False)},
        ):
            self.assertEqual(extract(run, bad), {})
        for bad in (None, {}, dict(run, demo=True), dict(run, frames=[[]]), dict(run, events=[])):
            self.assertEqual(extract(bad, signals), {})


if __name__ == "__main__":
    unittest.main()
