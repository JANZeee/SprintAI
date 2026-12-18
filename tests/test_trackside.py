"""Offline tests for the three-line overview; no recorded athlete or model."""

import copy
import json
import unittest

from test_evidence import sample

import evidence
import trackside


class Overview(unittest.TestCase):
    def run_data(self, durations=(12, 12, 12, 12), timing=True):
        run = sample(durations)
        run.update(
            name="private.mov",
            id="private-run",
            timing=timing,
            stage="途中跑",
            messages=[{"answer": "old exchange"}],
        )
        return run

    def brief(self, run):
        return trackside.brief(run, evidence.extract(run, include_contact=True))

    def test_support_intervals_reference_accepted_frames_only(self):
        run = self.run_data(durations=(12, 13, 12, 13))
        before = copy.deepcopy(run)
        out = self.brief(run)
        self.assertEqual(before, run)
        self.assertEqual(out["topic"], "timing")
        self.assertEqual(out["frames"], [10, 22, 40, 53])
        self.assertIn("只差一帧", out["headline"])
        self.assertIn("第11和第41帧", out["watch"])
        self.assertIn("下趟", out["next"])
        self.assertNotRegex(
            json.dumps(out, ensure_ascii=False, allow_nan=False), "old exchange|private|name|messages"
        )
        self.assertNotIn("只差一帧", self.brief(self.run_data())["headline"])
        self.assertNotIn("只差一帧", self.brief(self.run_data((12, 16, 12, 16)))["headline"])

    def test_swing_label_follows_opposite_leg(self):
        run = self.run_data(timing=False)
        for i in range(4):
            side = ("right", "left")[i % 2]
            run["angles"][22 + 30 * i][side + "Hip"] = 118 if i % 2 == 0 else 90
        out = self.brief(run)
        self.assertEqual(out["topic"], "hips")
        self.assertEqual(out["frames"], [52, 22])
        self.assertIn("左大腿看起来更靠近", out["headline"])
        self.assertIn("第23帧看右大腿，第53帧看左大腿", out["watch"])
        self.assertNotIn("抬高", out["next"])
        self.assertNotIn("毫秒", json.dumps(out, ensure_ascii=False))
        for i in range(4):
            side = ("right", "left")[i % 2]
            run["angles"][22 + 30 * i][side + "Hip"] = 90 if i % 2 == 0 else 118
        self.assertIn("右大腿看起来更靠近", self.brief(run)["headline"])

    def test_stage_and_quality_guards(self):
        run = self.run_data()
        run["stage"] = "加速跑"
        self.assertEqual(self.brief(run)["topic"], "trunk")
        self.assertIn("起跑", self.brief(run)["headline"])
        run["summary"]["quality"] = 13
        self.assertEqual(self.brief(run)["topic"], "overview")
        run["summary"]["quality"] = 91
        run["demo"] = True
        self.assertIn("示例", self.brief(run)["headline"])
        run["demo"] = False
        run["name"] = "SprintAI-aabbccdd11223344.motion.mp4"
        self.assertEqual(self.brief(run)["topic"], "overview")
        run["name"] = "ok.mp4"
        run["events"] = []
        self.assertEqual(self.brief(run)["frames"], [])
        self.assertNotIn("膝角", self.brief(run)["headline"])

    def test_one_sided_and_stale_signals(self):
        run = self.run_data()
        for angle in run["angles"]:
            angle["leftHip"] = None
        sig = evidence.extract(run, include_contact=True)
        out = trackside.brief(run, {"hips": sig["hips"]})
        self.assertIn("先不比较左右", out["limit"])
        self.assertNotIn("更靠近", out["headline"])
        self.assertFalse(out["facts"]["可比较左右"])
        for bad in (["2", 3], [5, 5000], [22, 22], [1, 2], [10, 40]):
            invalid = {**sig["hips"], "frames": bad}
            self.assertEqual(trackside.brief(run, {"hips": invalid})["topic"], "overview")
        run["timing"] = False
        self.assertEqual(trackside.brief(run, {"timing": sig["timing"]})["topic"], "overview")

    def test_usable_alternatives_without_hip_readings(self):
        run = self.run_data()
        sig = evidence.extract(run, include_contact=True)
        for topic in ("hipContact", "elbows", "knees", "trunk", "foot", "timing"):
            with self.subTest(topic=topic):
                note = trackside.brief(run, {topic: sig[topic]})
                self.assertEqual(note["topic"], topic)
                self.assertEqual(note["frames"], sig[topic]["frames"])
                self.assertIn("帧", note["watch"])
                self.assertTrue(all(len(note[k]) <= 48 for k in ("headline", "watch", "next", "limit")))


class Writing(unittest.TestCase):
    def setUp(self):
        self.note = {
            "topic": "hips",
            "facts": {"可比较左右": True},
            "headline": "这两步换腿时，左大腿看起来更靠近上身。",
            "limit": "刚离地时大腿还可能往上摆。",
        }
        self.reply = {
            "headline": "先别急着改抬腿的高度。",
            "watch": "左脚刚离地时，停下来看右大腿和上身。",
            "next": "下趟照常跑，从侧面再拍一遍。",
        }

    def test_rule_and_reply_contract(self):
        self.assertEqual(set(self.reply), set(trackside.schema()["required"]))
        self.assertFalse(trackside.schema()["additionalProperties"])
        self.assertEqual(trackside.validate(self.reply, self.note), self.reply)
        self.assertIn("资深短跑教练", trackside.SYSTEM)
        self.assertTrue(
            trackside.validate(dict(self.reply, next="下趟照常跑，不用刻意抬高右膝。"), self.note)
        )

    def test_one_frame_needs_confirmed_pair(self):
        reply = dict(self.reply, headline="这两步撑地时间只差一帧。")
        review = dict(self.note, topic="timing", headline="这两步撑地时间只差一帧，先别急着改节奏。")
        self.assertEqual(trackside.validate(reply, review), reply)
        replay = dict(reply, next="下趟从侧面拍同一段，逐帧看鞋底碰地和离开的时刻。")
        self.assertEqual(trackside.validate(replay, review), replay)
        for word in ("那帧", "这一帧", "那一帧", "刚离开跑道的画面"):
            valid = dict(reply, watch=f"慢放到鞋底碰地{word}，看看脚尖的位置。")
            self.assertEqual(trackside.validate(valid, review), valid)
        for line in (
            "慢放到第⑱帧鞋底刚碰地。",
            "慢放到第⑱张鞋底刚碰地。",
            "慢放到第壹佰捌拾帧鞋底刚碰地。",
            "慢放到第三十一帧的触地时刻。",
        ):
            with self.assertRaises(ValueError):
                trackside.validate(dict(reply, watch=line), review)
        with self.assertRaises(ValueError):
            trackside.validate(reply, self.note)
        with self.assertRaises(ValueError):
            trackside.validate(dict(reply, headline="这两步撑地时间只差两帧。"), review)

    def test_rejects_repeats_wrong_side_and_warnings(self):
        for changes in (
            {"headline": "右大腿看起来更靠近上身。"},
            {"watch": "左脚刚离地看左大腿。"},
            {"headline": "膝盖有受伤风险。"},
            {"headline": "你的膝盖低于标准角度。"},
            {"headline": "作为一名教练，我看过这些数据。"},
            {"next": "下趟必须练到左右对称。"},
            {"next": "下趟跑的时候抬高右腿。"},
            {"watch": "第123帧右脚离地。"},
            {"watch": "第一百二十三帧看右腿。"},
            {"watch": "继续留意你的动作。"},
            {"watch": "刚离地时大腿还可能往上摆。"},
            {"headline": "左脚刚离地，看右大腿和上身。"},
            {"headline": "怎么改呢？我来解释一下。"},
            {"headline": "看" * 70},
            {"watch": False},
            {"next": "下趟试着跑十组。"},
            {"other": "禁止多余段落。"},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                trackside.validate(dict(self.reply, **changes), self.note)
        with self.assertRaises(ValueError):
            trackside.validate(self.reply, {"topic": "overview"})
        with self.assertRaises(ValueError):
            trackside.validate(
                dict(self.reply, watch="脚刚离地，两边换着看大腿。"),
                {"topic": "hips", "facts": {"可比较左右": False}},
            )
