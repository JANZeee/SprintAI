"""Synthetic data only. Mocked tests run without Ollama or a network."""

import json
import unittest
from unittest.mock import patch

import coach


def sample():
    return dict(
        frameCount=150,
        currentFrame=44,
        stage="途中跑",
        fps=120,
        timing=False,
        demo=False,
        summary=dict(
            leftKnee=58.3,
            rightKnee=61.7,
            quality=94,
            contactMs=112,
            cadence=301,
            flightMs=117,
            trunk=8.4,
        ),
        events=[
            dict(frame=44, side="left", type="contact"),
            dict(frame=57, side="left", type="off"),
            dict(frame=73, side="right", type="contact"),
            dict(frame=87, side="right", type="off"),
        ],
        samples=[
            dict(frame=44, leftKnee=152.4, rightKnee=61.7, trunk=9.9, leftHip=152, rightHip=134),
            dict(frame=73, leftKnee=58.3, rightKnee=154.9, trunk=7.1),
        ],
    )


def response(topic, review="请慢放左右脚触地前后的画面，沿髋膝踝连线核对关键点是否贴合肢体。"):
    return {"message": {"content": json.dumps({"topic": topic, "review": review})}}


class CoachTests(unittest.TestCase):
    def call(self, question, topic, context=None, review=None):
        fake = response(topic, review) if review else response(topic)
        with patch.object(coach, "_call", return_value=fake) as mock:
            output = coach.ask(context or sample(), question)
            payload = mock.call_args.args[1]
            self.assertFalse(payload["think"])
            self.assertEqual(payload["model"], "qwen3.5:4b")
            self.assertEqual(payload["format"]["type"], "object")
            return output

    def test_frame_index_conversion_and_sides(self):
        result = self.call("分析当前帧", "current")
        self.assertEqual(result["frames"], [44])
        self.assertIn("第 45 帧", result["answer"])
        self.assertIn("左膝 152.4°", result["answer"])
        other = self.call("看第74帧", "current")
        self.assertEqual(other["frames"], [73])
        self.assertIn("右膝 154.9°", other["answer"])

    def test_comparison_uses_ipsilateral_joint_at_contacts(self):
        result = self.call("对比左右膝角", "knees")
        self.assertIn("3.4°", result["answer"])
        self.assertIn("第 45 帧左膝 152.4°", result["answer"])
        self.assertIn("第 74 帧右膝 154.9°", result["answer"])
        self.assertEqual(result["frames"], [44, 73])

    def test_missing_or_untrusted_data(self):
        ctx = sample()
        ctx["samples"][0].update(leftKnee=float("nan"), rightKnee=192, trunk=None)
        result = self.call("分析当前帧", "current", ctx)
        self.assertIn("没有可用", result["answer"])
        self.assertNotIn("°", result["answer"])
        self.assertEqual(self.call("第150帧", "current")["frames"], [])
        ctx["currentFrame"] = 150
        with self.assertRaises(ValueError):
            coach.ask(ctx, "分析当前帧")

    def test_no_unverified_times(self):
        ctx = sample()
        for fps, timing, demo, cadence, duration in [
            (120, False, False, False, False),
            (120, True, True, False, False),
            (60, True, False, True, False),
            (120, True, False, True, True),
        ]:
            ctx.update(fps=fps, timing=timing, demo=demo)
            answer = self.call("步频多少", "timing", ctx)["answer"]
            self.assertEqual("301.0" in answer, cadence)
            self.assertEqual("112.0" in answer, duration)
            self.assertEqual("117.0" in answer, duration)

    def test_locate_longest_contact(self):
        ctx = sample()
        before = self.call("右脚触地最长的那一步", "timing", ctx)
        self.assertEqual(before["frames"], [73, 87])
        self.assertNotIn("毫秒", before["answer"])
        ctx["timing"] = True
        after = self.call("右脚触地最长的那一步", "timing", ctx)
        self.assertIn("116.7 毫秒", after["answer"])

    def test_unverified_model_numbers_discarded(self):
        result = self.call(
            "分析当前帧",
            "current",
            review="请检查左膝，数值为 999 度，建议进一步观察，明天就可以采用新技术。",
        )
        self.assertNotIn("999", result["answer"])
        self.assertIn("规则复核", result["answer"])

    def test_invalid_ollama_response_or_offline(self):
        with patch.object(coach, "_call", return_value={"message": {"content": "invalid"}}):
            with self.assertRaisesRegex(RuntimeError, "复核建议"):
                coach.ask(sample())
        with patch.object(coach, "_call", side_effect=RuntimeError("offline")):
            self.assertFalse(coach.status()["available"])
            with self.assertRaisesRegex(RuntimeError, "offline"):
                coach.ask(sample())

    def test_reject_invalid_question(self):
        with self.assertRaises(ValueError):
            coach.ask(sample(), "问" * 601)


if __name__ == "__main__":
    unittest.main()
