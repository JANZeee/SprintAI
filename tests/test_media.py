"""Frame-preserving normalization contracts, without writing a video."""

import json
import sys
import unittest
from pathlib import Path
from subprocess import CalledProcessError
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import media


def probe(count, rate="30/1"):
    stream = {
        "width": 640,
        "height": 360,
        "duration": "2.0",
        "avg_frame_rate": rate,
        "r_frame_rate": "30/1",
    }
    if count is not None:
        stream["nb_frames"] = str(count)
    return json.dumps({"streams": [stream]}).encode()


class NormalizationTests(unittest.TestCase):
    def prepare(self, source, output):
        with (
            patch("media.subprocess.check_output", side_effect=[source, output]),
            patch("media.subprocess.run") as ffmpeg,
        ):
            result = media.prepare(Path("input"), Path("example"))
            args = ffmpeg.call_args.args[0]
            self.assertLess(args.index("-xerror"), args.index("-i"))
            self.assertTrue(ffmpeg.call_args.kwargs["check"])
            return result

    def test_exact_frame_count(self):
        self.assertEqual(self.prepare(probe(60), probe(60)), (30, 60))
        for count in (54, 61, None):
            with self.subTest(count=count), self.assertRaisesRegex(ValueError, "帧数"):
                self.prepare(probe(60), probe(count))

    def test_unknown_input_count_does_not_turn_estimate_into_requirement(self):
        for missing in (None, "N/A", 0):
            with self.subTest(missing=missing):
                self.assertEqual(self.prepare(probe(missing, "0/0"), probe(54)), (30, 54))

    def test_decode_errors_stop_normalization(self):
        with (
            patch("media.subprocess.check_output", return_value=probe(60)),
            patch("media.subprocess.run", side_effect=CalledProcessError(1, "ffmpeg")),
            self.assertRaisesRegex(ValueError, "转码失败"),
        ):
            media.prepare(Path("input"), Path("example"))


if __name__ == "__main__":
    unittest.main()
