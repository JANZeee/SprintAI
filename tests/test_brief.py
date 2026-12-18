"""Offline prompt, phase ordering, and refusal checks using generated poses."""

import unittest
from unittest.mock import patch

from test_evidence import sample

import advanced
import corpus
import evidence
import phase_readings


def reply(text, **changes):
    return dict(
        {
            "focus": "hips",
            "sources": ["S1"],
            "interpretation": text,
            "verify": "左脚刚离地就暂停，看右大腿和上身。",
            "adjustment": "",
            "cue": "",
            "drill": "",
            "retest": "",
        },
        **changes,
    )


class BriefCoach(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Keep the real corpus and section anchors, without loading a model or changing the global cache.
        with patch.object(corpus.semantic, "vectors", return_value=None):
            index = corpus.Index()
        cls.enterClassContext(patch.object(corpus, "index", return_value=index))
        d = sample()
        d.update(stage="途中跑", frameCount=len(d["frames"]), currentFrame=20, samples=[], fps=120)
        d["signals"] = evidence.extract(d, include_contact=True)
        cls.context = d

    def test_derived_measurements_follow_scope(self):
        phase = phase_readings.extract(self.context, self.context["signals"])
        self.assertIn("hips", phase)
        self.assertIn("hipContact", phase)
        d = dict(
            self.context,
            phase={**phase, "frames": "private"},
            timingStats="步频约 235 步/分。",
            splitSpeed="分段均速 9.4 米每秒。",
        )
        for provider in ("openai", "llama"):
            p = advanced.prepare(d, "结合步频和速度综合分析", provider)
            self.assertEqual(set(p.data["关节曲线"]), set(phase) - {"hipContact"})
            self.assertEqual(p.data["步频与时长"], d["timingStats"])
            self.assertEqual(p.data["分段均速"], d["splitSpeed"])
            self.assertNotIn("private", str(p.data))
            for q, key in (
                ("落地时摆动腿如何", "hipContact"),
                ("换腿速度快吗", "hips"),
                ("膝角怎么看", "knees"),
            ):
                p = advanced.prepare(d, q, provider)
                self.assertEqual(p.data["关节曲线"], {key: phase[key]})
                self.assertNotIn("分段均速", p.data)
                self.assertNotIn("步频与时长", p.data)

    def test_no_joint_guess_for_performance(self):
        for timed in (True, False):
            d = dict(
                self.context,
                phase={"hips": "private"},
                timing=timed,
                timingStats="步频 240 步/分。" if timed else "尚未确认真实计时。",
                splitSpeed="分段均速 9.4 米每秒。" if timed else "尚未标定分段。",
            )
            for q, t, v in (
                ("步频多少", True, False),
                ("我能跑多快", False, True),
                ("我的速度和步频是多少", True, True),
            ):
                packet = advanced.prepare(d, q, "llama")
                self.assertFalse(packet.trial)
                self.assertNotIn("关节曲线", packet.data)
                self.assertEqual(packet.data["主看项"], "timing" if t else "splitSpeed")
                self.assertEqual(packet.data.get("步频与时长"), d["timingStats"] if t else None)
                self.assertEqual(packet.data.get("分段均速"), d["splitSpeed"] if v else None)
                self.assertNotIn("private", str(packet.data))
                result = advanced.render(
                    packet,
                    reply("先核对计时。", verify="按同一段重新计时。", focus=packet.data["主看项"]),
                    "llama",
                    "test",
                )
                if t:
                    self.assertIn(d["timingStats"], result["answer"])
                if v:
                    self.assertIn(d["splitSpeed"], result["answer"])

    def test_colloquial_sprint_questions(self):
        for q, key in (
            ("胳膊怎么摆", "elbows"),
            ("上身是不是太直", "trunk"),
            ("脚在髋前着地吗", "foot"),
            ("踩地太靠前了吗", "foot"),
            ("步幅是多少", "stride"),
            ("跑得快不快", "splitSpeed"),
            ("配速是多少", "splitSpeed"),
            ("左右腿摆动节奏", "hips"),
        ):
            with self.subTest(q=q):
                packet = advanced.prepare(self.context, q, "llama")
                self.assertEqual(packet.data["主看项"], key)

    def test_question_controls_phase_and_first_reference(self):
        for provider in ("llama", "openai"):
            for question, key, note in (
                ("换腿是不是慢了", "hips", "pmc7595692-0"),
                ("左脚离地时右髋夹角说明什么", "hips", "pmc11994691-1"),
                ("落地时摆动腿怎么看", "hipContact", "pmc11994691-2"),
                ("左右髋角不一样需要改吗", "hips", "pmc13631215-0"),
                ("支撑时屈膝是不是太多", "knees", "pmc7739839-0"),
            ):
                with self.subTest(provider=provider, q=question):
                    p = advanced.prepare(self.context, question, provider)
                    self.assertEqual(p.data["主看项"], key)
                    self.assertFalse(p.trial)
                    self.assertEqual(p.refs[0]["id"], note)
                    self.assertIn(advanced._NOTES[note]["takeaway"], str(p.data["资料"]["S1"]))
                    self.assertNotIn("跳步", str(p.data["资料"]))
                    self.assertIn(p.observations[key]["fact"], p.data["测量"][key])

    def test_coach_role_and_no_unrequested_exercises(self):
        for provider, service in (
            ("llama", advanced.llama_service),
            ("openai", advanced.openai_service),
        ):
            p = advanced.prepare(self.context, "先看哪里", provider)
            with patch.object(
                service, "complete", return_value=reply("先不用改。", drill="交替踏步。")
            ) as call:
                result = advanced.generate(p, provider, "test")
            system = call.call_args.args[-3]
            self.assertIn("资深短跑教练", system)
            self.assertIn("关键点", system)
            self.assertNotIn("练习示例", result["answer"])
            self.assertLess(result["answer"].index("教练解读"), result["answer"].index("动捕读数"))
        for q, want in (("换腿怎么练", True), ("不用给练习，只看换腿", False), ("", False)):
            self.assertEqual(advanced.prepare(self.context, q, "llama").trial, want)

    def test_no_unsupported_extremes_if_tracking_failed(self):
        d = dict(self.context, events=[])
        d["signals"] = evidence.extract(d, include_contact=True)
        p = advanced.prepare(d, "换腿怎么练", "openai")
        self.assertFalse(p.trial)
        self.assertNotIn("overview", p.observations)
        self.assertIn("读数不够", p.data["看动作"])

    def test_negative_advice_does_not_allow_a_second_unsafe_claim(self):
        p = advanced.prepare(self.context, "离地时的换腿", "llama")
        for text in ("不用刻意抬高右膝。", "不必刻意抬腿。", "先别多抬。", "不需要追求左右对称。"):
            self.assertIn(text, advanced.render(p, reply(text), "llama", "test")["answer"])
        for text in (
            "刻意抬高右膝。",
            "不用刻意抬左膝，右膝要多抬。",
            "尽量左右对称。",
            "让两侧髋角一样。",
            "前摆到顶时两侧一样开。",
            "离地时就是抬腿最高点。",
        ):
            with self.subTest(text=text), self.assertRaises(RuntimeError):
                advanced.render(p, reply(text), "llama", "test")


if __name__ == "__main__":
    unittest.main()
