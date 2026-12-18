"""Offline API/queue integration for the automatic sprint review.

The queue is advanced one function at a time so stale writes, duplicate requests
and cancellation can be exercised deterministically without real models, user
files, codec/network I/O or a running server.
"""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from test_evidence import sample

import app
import live_papers
import overview
import whole_run

_REPLY = {
    "headline": "换腿时把上身带稳，手臂顺着脚步摆。",
    "watch": "左脚刚离地时，暂停看右大腿和上身。",
    "next": "脚落下，手顺势摆过腰。",
    "priority": "hips",
    "hips": {
        "observation": "脚离地时，两条大腿先后往前摆。",
        "cue": "大腿自然往前送，膝盖不必刻意拔高。",
    },
    "foot": {"observation": "脚刚落地时，脚踝在髋前。", "cue": "脚往下落，不朝前伸着够跑道。"},
    "trunk": {
        "observation": "刚落地时，上身和竖直线的夹角很小。",
        "cue": "眼睛看向跑道前方，让肩自然放松。",
    },
    "elbows": {"observation": "左脚支撑时左肘有开合。", "cue": "让手臂随步子前后摆，不要锁住肘。"},
    "drill": {
        "name": "交替抬腿走",
        "how": "从自然走开始，左右交替提膝再顺势放下，过渡到轻松跑。",
        "check": "同一段侧拍，对比另一只脚离地时大腿能否顺畅向前摆。",
    },
}
_JPEG = b"\xff\xd8synthetic-only\xff\xd9"
_SOURCE = {
    "id": "excerpt-demo",
    "docId": "local-demo",
    "excerpt": "髋角受上身姿势影响。",
    "check": "先看离地时刻。",
}


class _Queue:
    def __init__(self, **kwargs):
        self.pending = []

    def submit(self, fn, *args, **kwargs):
        self.pending.append((fn, args, kwargs))

    def advance(self):
        fn, args, kwargs = self.pending.pop(0)
        fn(*args, **kwargs)


class OverviewTests(unittest.TestCase):
    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory(prefix="sprintai-overview-"))
        self.enterContext(patch.object(app, "DATA", Path(tmp)))
        self.enterContext(patch.object(app, "jobs", {}))
        self.uploads = self.enterContext(patch.object(app, "queue", _Queue()))
        with patch.object(overview, "ThreadPoolExecutor", _Queue):
            self.store = overview.ReviewStore(app.read, app.folder, app.save, app.guard)
        self.enterContext(patch.object(app, "reviews", self.store))
        self.client = self.enterContext(
            TestClient(app.app, base_url="http://127.0.0.1:8765", headers={"X-Sprint": "1"})
        )

        def replace(module, method, result):
            return self.enterContext(patch.object(module, method, return_value=result))

        self.local = replace(overview.llama_service, "complete", _REPLY)
        self.availability = replace(overview.llama_service, "status", {"available": True})
        self.ollama = replace(overview.coach, "_call", {"message": {"content": json.dumps(_REPLY)}})
        self.ollama_status = replace(overview.coach, "status", {"available": False})
        self.config = replace(overview.openai_service, "config", {"configured": True})
        self.cloud = replace(overview.openai_service, "complete", _REPLY)
        self.search = replace(
            live_papers,
            "search",
            [
                {"id": "LOCAL-DEMO", "excerpt": "重复材料。"},
                {"id": "online-demo", "excerpt": "论文摘要样例。"},
            ],
        )
        self.materials = replace(overview, "materials", [_SOURCE])
        self.build = replace(
            overview.visual_evidence, "build", (_JPEG, {"labels": ["触地", "离地"], "legend": "示意图"})
        )

        self.run_data = sample()
        self.run_data.update(
            id="1" * 16,
            revision="private-revision",
            name="private-athlete.mov",
            frameCount=len(self.run_data["frames"]),
            demo=False,
            stage="途中跑",
            timing=False,
            fps=120,
            messages=[{"question": "private-question", "answer": "private-reply"}],
        )
        self.folder = app.folder(self.run_data["id"])
        self.folder.mkdir()
        self.record = self.folder / "analysis.json"
        app.save(self.record, self.run_data)
        self.path = "/api/runs/" + self.run_data["id"]

    def request(self, **options):
        data = {"revision": self.run_data["revision"], **options}
        return self.client.post(self.path + "/overview", json=data)

    def report(self):
        response = self.client.get(self.path + "/overview")
        self.assertEqual(response.status_code, 200)
        return response.json()["report"]

    def finish(self):
        self.store._local.advance()
        for worker in (self.store._cloud, self.store._models):
            if worker.pending:
                worker.advance()
        report = self.report()
        self.assertEqual(report["state"], "ready")
        return report

    def proof(self, ticket):
        return self.client.get(self.path + "/proof", params={"ticket": ticket})

    def upload(self, options=None):
        data = {"stage": "途中跑"}
        if options is not None:
            data["reviewOptions"] = json.dumps(options)
        return self.client.post(
            "/api/runs", data=data, files={"file": ("never-send.mov", b"synthetic-video")}
        )

    def run_upload(self):
        original = app.update_metrics
        with (
            patch.object(app.media, "prepare", return_value=(120, self.run_data["frameCount"])),
            patch.object(app.media, "preview", return_value=(640, 360)),
            patch.object(
                app.pose,
                "analyze",
                return_value={"model": "synthetic", "frames": self.run_data["frames"]},
            ),
            patch.object(
                app,
                "update_metrics",
                side_effect=lambda run: original(run, events=self.run_data["events"]),
            ),
        ):
            self.uploads.advance()

    def test_upload_starts_local_review_without_page_or_chat(self):
        result = self.upload()
        self.assertEqual(result.status_code, 200)
        rid = result.json()["id"]
        self.path = "/api/runs/" + rid
        self.run_upload()
        self.assertEqual(self.client.get("/api/jobs/" + rid).json()["state"], "done")
        self.assertEqual(self.report()["state"], "working")
        self.assertEqual(len(self.store._local.pending), 1)
        self.local.assert_not_called()
        final = self.finish()
        self.assertEqual(final["method"], "llama")
        self.assertEqual(final["headline"], _REPLY["headline"])
        self.assertEqual(app.read(rid)["messages"], [])
        self.assertNotIn("never-send", repr(self.local.call_args))
        self.assertNotIn(_JPEG, self.local.call_args.args)
        self.cloud.assert_not_called()
        self.search.assert_not_called()

    def test_auto_never_falls_back_to_cloud(self):
        self.availability.return_value = {"available": False}
        self.request()
        self.assertEqual(self.finish()["method"], "rule")
        self.ollama_status.return_value = {"available": True}
        self.request(refresh=True)
        self.assertEqual(self.finish()["method"], "ollama")
        self.ollama.assert_called_once()
        self.assertNotIn("private", repr(self.ollama.call_args))
        self.local.assert_not_called()
        self.cloud.assert_not_called()
        self.search.assert_not_called()

    def test_no_api_key_rejects_explicit_cloud_requests_before_enqueue(self):
        self.config.return_value = {"configured": False}
        self.assertEqual(self.request(provider="openai").status_code, 400)
        self.assertEqual(self.upload({"provider": "openai", "vision": True}).status_code, 400)
        self.assertFalse(self.uploads.pending)
        self.assertFalse(self.store._local.pending)
        self.cloud.assert_not_called()

    def test_writer_setup_failure_keeps_import(self):
        rid = self.upload({"provider": "rule"}).json()["id"]
        with patch.object(self.store, "start", side_effect=RuntimeError("private error")):
            self.run_upload()
        status = self.client.get("/api/jobs/" + rid).json()
        self.assertEqual(status["state"], "done")
        self.assertTrue(status["overviewFailed"])
        self.assertTrue(app.read(rid)["frames"])
        self.assertFalse(self.store._local.pending)

    def test_separate_model_queues(self):
        self.request(provider="llama")
        self.store._local.advance()
        self.assertEqual(len(self.store._models.pending), 1)
        self.run_data["revision"] = "changed"
        app.save(self.record, self.run_data)
        self.request(provider="openai", vision=True)
        self.store._local.advance()
        self.store._cloud.advance()
        self.assertEqual(self.report()["method"], "openai")
        self.store._models.advance()
        self.local.assert_not_called()
        self.assertEqual(self.report()["method"], "openai")

    def test_dedup_before_during_after_then_replace_once(self):
        self.assertIsNone(self.report())
        before = self.record.read_bytes()
        token = self.request(provider="openai").json()["ticket"]
        self.assertEqual(self.request(provider="openai", refresh=True).json()["ticket"], token)
        self.assertEqual(len(self.store._local.pending), 1)
        self.store._local.advance()
        self.assertEqual(self.request(provider="openai").json()["ticket"], token)
        self.assertEqual(len(self.store._cloud.pending), 1)
        self.store._cloud.advance()
        self.assertEqual(self.request(provider="openai").json()["ticket"], token)
        self.assertFalse(self.store._local.pending)
        self.cloud.assert_called_once()
        self.assertEqual(self.proof(token).content, _JPEG)
        second = self.request(provider="llama", refresh=True).json()
        self.assertNotEqual(token, second["ticket"])
        self.assertEqual(self.proof(token).status_code, 404)
        final = self.finish()
        self.assertEqual(final["method"], "llama")
        self.assertEqual(final["ticket"], second["ticket"])
        self.assertEqual(self.proof(token).status_code, 404)
        self.assertEqual(self.proof(final["ticket"]).content, _JPEG)
        self.assertEqual(self.record.read_bytes(), before)
        self.cloud.assert_called_once()
        self.local.assert_called_once()

    def test_multiple_topics_share_one_call_and_fixed_measurements(self):
        self.request(provider="openai", vision=True)
        out = self.finish()
        self.assertEqual(out["priority"], "hips")
        self.assertEqual(out["drill"], _REPLY["drill"])
        self.assertEqual(out["frames"], out["dimensions"]["hips"]["frames"])
        self.assertEqual([a["topic"] for a in out["areas"]], list(whole_run.NAMES))
        for a in out["areas"]:
            self.assertEqual(a["frames"], out["dimensions"][a["topic"]]["frames"])
            self.assertTrue(a["fact"])
        self.cloud.assert_called_once()
        _, system, data, schema = self.cloud.call_args.args
        self.assertNotIn("只讲本次选定的一个动作", system)
        self.assertNotIn("本次能确定的事", data)
        self.assertEqual(set(data["四项证据"]), set(whole_run.NAMES))
        self.assertIn("落脚位置", str(data))
        self.assertIn("drill", schema["required"])
        self.assertNotIn("frames", str(schema))
        self.assertTrue(out["imageSent"])
        self.assertEqual(len(out["sources"]), 1)

    def test_limited_arm_visibility_excludes_assessment_and_priority(self):
        r, _ = overview.local_review(self.run_data)
        r["dimensions"]["elbows"].update(reliable=False, frames=[])
        props = whole_run.schema(r["dimensions"])["properties"]
        self.assertNotIn("elbows", props)
        self.assertNotIn("elbows", props["priority"]["enum"])
        obj = {k: v for k, v in _REPLY.items() if k != "elbows"}
        valid = whole_run.validate(obj, r)
        self.assertFalse(valid["areas"][0]["reliable"])
        self.assertEqual(valid["areas"][0]["frames"], [])
        with self.assertRaises(ValueError):
            whole_run.validate(dict(obj, priority="elbows"), r)

    def test_no_false_coaching_or_unanchored_jumps(self):
        r, _ = overview.local_review(self.run_data)
        for change in (
            {"foot": dict(_REPLY["foot"], observation="你的脚明显刹车。")},
            {"next": "照着第⑱帧的动作跑。"},
            {"next": _REPLY["headline"]},
            {"watch": "暂停在左脚刚离地前后，看左肘和左手腕的距离变化。"},
            {"watch": "看手腕与肘的距离。"},
            {"next": "落脚用力扒地。"},
            {"elbows": dict(_REPLY["elbows"], frames=[999])},
            {"trunk": dict(_REPLY["trunk"], observation="你落地就塌腰。")},
            {"priority": "knees"},
            {"drill": dict(_REPLY["drill"], how="多拍几遍再看。")},
            {"drill": dict(_REPLY["drill"], how="全力冲三十米。")},
            {"drill": dict(_REPLY["drill"], check="祝你跑得更好。")},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                whole_run.validate(dict(_REPLY, **change), r)

    def test_explicit_cloud_text_only_then_opt_in_images(self):
        self.request(provider="openai")
        result = self.finish()
        self.assertEqual(result["method"], "openai")
        self.assertFalse(result["imageSent"])
        self.assertIsNone(self.cloud.call_args.kwargs.get("jpeg"))
        text = self.cloud.call_args.args[2]
        self.assertIn(_SOURCE["excerpt"], str(text))
        self.assertIn("按同一步检查", text)
        self.assertNotIn("附图", text)
        self.assertNotIn("private", repr(self.cloud.call_args))
        self.assertNotIn(self.run_data["id"], repr(self.cloud.call_args))
        self.assertNotIn("messages", str(text))
        self.assertNotIn("frames", str(text))
        self.assertNotIn("angles", str(text))
        self.search.assert_not_called()

        self.request(provider="openai", vision=True, online=True, refresh=True)
        enhanced = self.finish()
        self.assertTrue(enhanced["imageSent"])
        self.assertTrue(enhanced["online"])
        self.assertEqual(self.cloud.call_args.kwargs["jpeg"], _JPEG)
        self.assertIn("附图", self.cloud.call_args.args[2])
        self.assertNotIn("private", repr(self.cloud.call_args))
        self.search.assert_called_once_with("hips", "途中跑")
        self.assertIn("论文摘要样例", str(self.cloud.call_args.args[2]))
        self.assertNotIn("重复材料", str(self.cloud.call_args.args[2]))
        self.assertNotIn("private", repr(self.search.call_args))

    def test_image_transport_failure_is_not_marked_successful(self):
        self.cloud.side_effect = app.openai_service.CloudError("请求失败。")
        self.request(provider="openai", vision=True)
        report = self.finish()
        self.assertEqual(report["method"], "rule")
        self.assertFalse(report["imageSent"])
        self.assertTrue(report["notes"])

    def test_no_implicit_images_from_local_or_auto(self):
        for provider in ("ollama", "llama", "auto", "rule"):
            with self.subTest(provider=provider):
                self.assertEqual(self.request(provider=provider, vision=True).status_code, 422)
                self.assertEqual(self.upload({"provider": provider, "vision": True}).status_code, 422)
        self.assertFalse(self.uploads.pending)
        self.assertFalse(self.store._local.pending)
        self.cloud.assert_not_called()

    def test_failed_image_decoding_cannot_resend_old_image(self):
        self.request(provider="openai", vision=True)
        previous = self.finish()
        self.assertEqual(self.proof(previous["ticket"]).content, _JPEG)
        self.build.side_effect = ValueError("private decoding exception")
        self.request(provider="openai", vision=True, refresh=True)
        current = self.finish()
        self.assertFalse(current["imageSent"])
        self.assertIsNone(self.cloud.call_args.kwargs.get("jpeg"))
        self.assertNotIn("附图", self.cloud.call_args.args[2])
        self.assertNotIn("private", str(current["notes"]))
        self.assertEqual(self.proof(current["ticket"]).status_code, 404)
        self.assertEqual(self.proof(previous["ticket"]).status_code, 404)

    def test_bad_frame_coverage_never_sends_or_retrieves(self):
        self.run_data["summary"]["quality"] = 7
        app.save(self.record, self.run_data)
        self.request(provider="openai", vision=True, online=True)
        report = self.finish()
        self.assertEqual(report["topic"], "overview")
        self.assertEqual(report["method"], "rule")
        self.assertFalse(report["imageSent"])
        self.assertFalse(report["curves"])
        for mock in (self.local, self.ollama, self.cloud, self.search, self.build, self.materials):
            mock.assert_not_called()

    def test_provider_failure_and_bad_output_keep_verified_readings(self):
        before = self.record.read_bytes()
        self.cloud.side_effect = RuntimeError("private detail")
        response = self.request(provider="openai").json()
        failed = self.finish()
        self.assertEqual(failed["method"], "rule")
        self.assertEqual(failed["headline"], response["headline"])
        self.assertEqual(failed["frames"], response["frames"])
        self.assertTrue(failed["notes"])
        self.assertNotIn("private detail", json.dumps(failed))
        self.cloud.assert_called_once()
        self.local.assert_not_called()
        self.ollama.assert_not_called()
        self.local.return_value = dict(_REPLY, headline="跑得太慢，右腿要多抬二十度。")
        self.request(provider="llama", refresh=True)
        invalid = self.finish()
        self.assertEqual(invalid["method"], "rule")
        self.assertEqual(invalid["headline"], response["headline"])
        self.assertEqual(self.record.read_bytes(), before)

    def test_lost_retrieval_never_invents_an_answer(self):
        self.materials.side_effect = RuntimeError("private corpus failure")
        self.search.side_effect = RuntimeError("external timeout")
        self.request(provider="openai", online=True)
        result = self.finish()
        self.assertEqual(result["method"], "rule")
        self.assertFalse(result["sources"])
        self.assertFalse(result["papers"])
        self.assertTrue(result["notes"])
        self.cloud.assert_not_called()

    def test_stale_before_call_and_during_return(self):
        self.assertEqual(self.request(revision="gone").status_code, 409)
        self.assertFalse(self.store._local.pending)
        self.request(provider="openai")
        self.store._local.advance()
        self.run_data["revision"] = "private-update"
        app.save(self.record, self.run_data)
        self.store._cloud.advance()
        self.cloud.assert_not_called()
        self.assertIsNone(self.report())
        self.assertFalse(self.store.active)

        def change_during_call(*args, **kwargs):
            self.run_data["revision"] = "private-newer"
            app.save(self.record, self.run_data)
            return _REPLY

        self.cloud.side_effect = change_during_call
        ticket = self.request(provider="openai").json()["ticket"]
        self.store._local.advance()
        self.store._cloud.advance()
        self.assertIsNone(self.report())
        self.assertEqual(self.proof(ticket).status_code, 404)
        self.assertNotEqual(self.request(provider="rule").json()["ticket"], ticket)
        self.assertEqual(self.finish()["method"], "rule")

    def test_delete_during_queue_never_recreates_files_or_sends(self):
        self.request(provider="openai", online=True, vision=True)
        self.store._local.advance()
        self.assertEqual(self.client.delete(self.path).status_code, 200)
        self.store._cloud.advance()
        self.assertFalse(self.folder.exists())
        self.assertFalse(self.store.active)
        self.cloud.assert_not_called()
        self.search.assert_not_called()

    def test_old_queue_cannot_cancel_new_revision(self):
        self.request(provider="openai", online=True, vision=True)
        self.store._local.advance()
        self.run_data["revision"] = "private-new"
        app.save(self.record, self.run_data)
        new = self.request(provider="llama").json()
        self.store._cloud.advance()
        self.assertEqual(self.report()["state"], "working")
        self.assertEqual(self.report()["ticket"], new["ticket"])
        self.assertEqual(self.finish()["method"], "llama")
        self.cloud.assert_not_called()
        self.search.assert_not_called()

    def test_restart_exposes_local_analysis_without_resubmitting(self):
        self.request(provider="openai")
        self.store.active.clear()
        report = self.report()
        self.assertEqual(report["state"], "ready")
        self.assertTrue(report["notes"])
        self.assertEqual(self.request(provider="openai").json()["ticket"], report["ticket"])
        self.store._local.advance()
        self.assertFalse(self.store._cloud.pending)
        self.cloud.assert_not_called()
