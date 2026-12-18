"""Representative support sequences from synthetic angles only."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from phase_readings import extract


def case():
    run = {"name": "secret.mp4", "events": [], "angles": [], "frames": []}
    for i in range(6):
        side = ("left", "right")[i % 2]
        for t, kind in ((0, "contact"), (5, "off")):
            run["events"].append({"frame": i * 8 + t, "type": kind, "side": side})
        for j in range(8):
            run["angles"].append(
                {
                    "leftHip": 130 - j,
                    "rightHip": 110 - j,
                    "leftKnee": 155 - j,
                    "rightKnee": 145 - j,
                    "leftElbow": 85 + j,
                    "rightElbow": 90 + j,
                    "trunk": 2 + j,
                }
            )
            frame = [None] * 26
            frame[11:15] = [[50, 30, 0.9], [52, 30, 0.9], [60, 40, 0.9], [52, 50, 0.9]]
            run["frames"].append(frame)
    return run


def refs(*frames):
    return {"reliable": True, "frames": list(frames), "fact": "private"}


class PhaseTests(unittest.TestCase):
    def test_support_and_swing_angles(self):
        run = case()
        signals = {
            "hips": refs(5, 13),
            "hipContact": refs(8),
            "trunk": refs(0),
            "elbows": refs(0, 5),
            "knees": refs(8, 10),
            "foot": refs(0),
        }
        before = json.dumps((run, signals))
        data = extract(run, signals)
        self.assertEqual(before, json.dumps((run, signals)))
        self.assertIn("左脚支撑第1/3/6帧，右髋内角 110.0/108.0/105.0°", data["hips"])
        self.assertIn("右脚支撑第9/11/14帧，左髋内角 130.0/128.0/125.0°", data["hips"])
        self.assertIn("45.0/45.0/45.0°", data["hipContact"])
        self.assertNotIn("右髋", data["hipContact"])
        self.assertIn("右膝内角 145.0/143.0/140.0°", data["knees"])
        self.assertIn("左肘内角 85.0/87.0/90.0°", data["elbows"])
        self.assertIn("躯干倾角 2.0/4.0/7.0°", data["trunk"])
        self.assertNotIn("foot", data)
        self.assertNotRegex(str(data), "secret|private")

    def test_full_series_must_pass_including_unreported_frames(self):
        for bad in (None, False, 181, float("nan"), 50, "110"):
            run = case()
            run["angles"][4]["rightHip"] = bad
            self.assertEqual(extract(run, {"hips": refs(5)}), {})
        run = case()
        run["frames"][4][14][2] = 0.05
        self.assertNotIn("大腿", extract(run, {"hips": refs(5)})["hips"])

    def test_pairing_and_reliability(self):
        run = case()
        self.assertFalse(extract(run, {"hips": refs(0), "hipContact": refs(5)}))
        self.assertFalse(extract(run, {"trunk": {"reliable": False, "frames": [0]}}))
        self.assertFalse(extract(dict(run, demo=True), {"hips": refs(5)}))
        run["events"][1]["side"] = "right"
        self.assertFalse(extract(run, {"hips": refs(5)}))
        run["events"].insert(1, {"frame": 2, "type": "off", "side": "left"})
        self.assertFalse(extract(run, {"hips": refs(2)}))

    def test_limit_and_one_sided_caveat(self):
        run = case()
        a = extract(run, {"hips": refs(5, 21, 37)})["hips"]
        self.assertEqual(a.count("左脚支撑"), 2)
        self.assertIn("不能比较左右", a)
        b = extract(run, {"hips": refs(5, 13, 21, 29, 37, 45)})["hips"]
        self.assertEqual(b.count("左脚支撑"), 1)
        self.assertEqual(b.count("右脚支撑"), 1)


if __name__ == "__main__":
    unittest.main()
