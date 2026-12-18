"""One versioned, evidence-linked assessment per recording. No transcript is sent or printed."""

from __future__ import annotations

import json
import re
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, model_validator

import advanced
import coach
import evidence
import llama_service
import openai_service
import phase_readings
import split_metrics
import trackside
import visual_evidence
import whole_run


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: Literal["auto", "rule", "llama", "ollama", "openai"] = "auto"
    model: str = openai_service.DEFAULT
    vision: bool = False
    online: bool = False

    @model_validator(mode="after")
    def safe_options(self):
        if self.provider != "openai" and self.vision:
            raise ValueError("仅在明确选择 OpenAI 时可发送关键帧图。")
        if self.provider == "openai" and self.model not in openai_service.MODELS:
            raise ValueError("请选择支持的 OpenAI 模型。")
        return self


class Request(Options):
    revision: str
    split: split_metrics.Split | None = None
    refresh: bool = False


def materials(stage, topic, *, practice=False):
    if topic == "overview":
        return []
    cue = {
        "hips": "换腿时另一只脚离地，大腿的位置",
        "hipContact": "落地时另一条腿的位置",
        "foot": "落脚位置",
        "knees": "脚落地后膝盖弯曲",
        "timing": "短跑步频与触地计时",
        "trunk": "上身姿势",
        "elbows": "摆臂配合",
    }.get(topic, "")
    if practice:
        cue = {
            "elbows": "放松摆臂练习",
            "foot": "落脚与高抬腿走练习",
            "hips": "大腿换腿节奏练习",
            "trunk": "跑动中保持上身姿势",
        }.get(topic, cue)
    candidates = advanced._motor_refs(cue, topic, stage, practice)
    out = []
    for ref in candidates:
        if ref.get("docId") and ref.get("id") not in {n["id"] for n in out}:
            note = advanced._NOTES.get(ref["id"], {})
            out.append(
                {
                    k: ref.get(k)
                    for k in ("id", "title", "docId", "source", "chunk", "document", "year", "section")
                }
                | {"excerpt": note.get("takeaway", ref["text"][:120]), "check": note.get("check", "")}
            )
    return out[: 3 if practice else 2]


def review_sources(stage, report):
    metrics = report.get("dimensions")
    if not metrics:
        return materials(stage, report["topic"])
    # Each movement gets an independent lookup. A single retrieval failure
    # should not suppress other topics or block the local preview.
    primary = []
    optional = []
    for topic in whole_run.usable(metrics):
        try:
            refs = materials(stage, topic)
        except Exception:
            refs = []
        try:
            practice = materials(stage, topic, practice=True)
        except Exception:
            practice = []
        for ref in (refs or practice)[:1]:
            primary.append({**ref, "topic": topic})
        for ref in reversed(practice):
            if ref["id"] not in {r["id"] for r in primary} and any(
                word in ref.get("title", "") for word in ("练", "摆臂", "回摆", "换腿")
            ):
                optional.append({**ref, "topic": topic})
                break
    unique = {}
    for row in primary + optional:
        unique.setdefault(row["id"], row)
    return list(unique.values())[:6]


def inputs(report, *, with_image=False):
    """Allowlist the input. Exclude local file paths, athlete names, IDs and old answers."""
    data = {
        "观测": report["facts"],
        "本次能确定的事": report["headline"],
        "观察边界": report["limit"],
        "计时": report["timing"],
        "区间速度": split_metrics.split_text(report["split"]),
        "按同一步检查": report["curves"],
        "本机资料": [r["excerpt"] + r.get("check", "") for r in report["sources"]],
    }
    if report.get("dimensions"):
        # Give the model equal access to all four observations. Do not prime it
        # with the one-topic preview that was useful while the worker queued.
        for key in ("观测", "本次能确定的事", "观察边界"):
            data.pop(key)
        data["跑段"] = report["facts"].get("跑段", "未标注")
        data["标记"] = report["facts"].get("标记", "")
        data["四项证据"] = whole_run.readings(report["dimensions"])
        data["本机资料"] = [
            {
                "项目": whole_run.NAMES.get(r.get("topic"), "通用"),
                "要点": r["excerpt"],
                "练习或复核": r.get("check", ""),
            }
            for r in report["sources"]
        ]
    if report.get("papers"):
        data["联网论文摘要摘录（仅作参考）"] = [p["excerpt"] for p in report["papers"]]
    if with_image:
        grid = report["grid"]
        data["附图"] = {"顺序": grid["labels"], "说明": grid["legend"]}
    return data


def local_inputs(report):
    """Frame anchors are drawn by the UI. Avoid tempting small writers to invent indices."""
    evidence = inputs(report)

    def without_frames(s):
        s = re.sub(r"第[0-9/和、→至]+帧", "", s)
        return re.sub(r"只差一帧", "差不多", s)

    if report.get("dimensions"):
        for info in evidence["四项证据"].values():
            for field in ["同阶段读数", "连续画面测量"]:
                if field in info:
                    info[field] = without_frames(info[field])
        evidence["按同一步检查"] = {k: without_frames(v) for k, v in report["curves"].items()}
        return evidence
    evidence["本次能确定的事"] = without_frames(report["headline"])
    evidence["观测"] = {
        k: without_frames(v) if isinstance(v, str) else v for k, v in report["facts"].items()
    }
    evidence["按同一步检查"] = {k: without_frames(v) for k, v in report["curves"].items()}
    evidence["计时"] = evidence["计时"].split("，连续交替落地间隔")[0]
    if report["topic"] == "timing":
        evidence["观察边界"] = (
            "落地和离地时刻要对着鞋底确认。下次关注是否有一步突然拖慢，别主动缩短触地。"
        )
    return evidence


def infer(report, options, jpeg):
    provider = options.provider
    if provider == "auto":
        provider = (
            "llama"
            if llama_service.status()["available"]
            else "ollama"
            if coach.status()["available"]
            else "rule"
        )
    if provider == "rule":
        return
    metrics = report.get("dimensions")
    system = whole_run.SYSTEM if metrics else trackside.SYSTEM
    spec = whole_run.schema(metrics) if metrics else trackside.schema()
    if provider == "openai":
        if options.vision and not jpeg:
            report["notes"].append("原片关键帧不足，本次只用文字读数。")
        if options.vision and jpeg:
            system += (
                whole_run.VISION
                if metrics
                else "\n先看上排鞋底是否真的落地或离地，再查下排骨架有没有错位。看不清就直接说要复核鞋底。不要猜测身份、年龄或健康状况。"
            )
        model = options.model
        # Provider-specific grammars vary. Validate length and safety again locally.
        for value in spec["properties"].values():
            value.pop("pattern", None)
        photo = jpeg if options.vision else None
        obj = openai_service.complete(
            model, system, inputs(report, with_image=bool(photo)), spec, jpeg=photo
        )
        # Mark image input confirmed only once the provider returns a structured response.
        report["imageSent"] = bool(photo)
    elif provider == "llama":
        model = llama_service.MODEL
        obj = llama_service.complete(system, local_inputs(report), spec)
    else:
        model = coach.MODEL
        response = coach._call(
            "chat",
            {
                "model": model,
                "stream": False,
                "think": False,
                "format": spec,
                "options": {
                    "temperature": 0.1,
                    "num_ctx": 8192 if metrics else 4096,
                    "num_predict": 850 if metrics else 250,
                },
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": json.dumps(local_inputs(report), ensure_ascii=False)},
                ],
            },
        )
        obj = json.loads(response["message"]["content"])
    words = whole_run.validate(obj, report) if metrics else trackside.validate(obj, report)
    report.update(words, method=provider, model=model)


def local_review(run, split=None):
    signals = evidence.extract(run, include_contact=True)
    base = trackside.brief(run, signals)
    topic = base["topic"]
    indices = visual_evidence.select(run, {topic: signals[topic]}) if topic in signals else []
    if not indices and topic != "overview":
        indices = visual_evidence.select(run, signals)
    curves = phase_readings.extract(run, signals)
    if "hips" in curves and "hipContact" in curves:
        curves.pop("hips" if topic == "hipContact" else "hipContact")
    report = {
        **base,
        "dimensions": whole_run.measure(run, signals) if topic != "overview" else {},
        "revision": run["revision"],
        "state": "working",
        "method": "rule",
        "model": "",
        "primaryFrames": base["frames"],
        "curves": curves if topic != "overview" else {},
        "timing": split_metrics.timing_text(run),
        "split": split_metrics.split_result(run, split),
        "grid": {},
        "papers": [],
        "sources": [],
        "notes": [],
        "imageSent": False,
        "online": False,
    }
    return report, indices


class ReviewStore:
    """Keep coach latency separate from video ingestion. Never write into analysis.json."""

    def __init__(self, read, folder, save, lock):
        self.read, self.folder, self.save, self.lock = read, folder, save, lock
        self._local = ThreadPoolExecutor(max_workers=1, thread_name_prefix="frames")
        self._models = ThreadPoolExecutor(max_workers=1, thread_name_prefix="coach")
        self._cloud = ThreadPoolExecutor(max_workers=1, thread_name_prefix="cloud")
        self.active = {}

    def current(self, run):
        with self.lock:
            try:
                item = json.loads((self.folder(run["id"]) / "review.json").read_text("utf8"))
            except (OSError, ValueError):
                return None
            if not isinstance(item, dict) or item.get("revision") != run["revision"]:
                return None
            if item.get("state") == "working" and self.active.get(run["id"]) != item.get("ticket"):
                item["state"] = "ready"
                item["notes"] = ["上一次生成已中断，保留本机分析。"]
            return item

    def _fresh(self, run, ticket):
        rid = run["id"]
        with self.lock:
            if self.active.get(rid) != ticket:
                return False
            try:
                if self.read(rid)["revision"] == run["revision"]:
                    return True
            except HTTPException:
                pass
            self.active.pop(rid, None)
            return False

    def _publish(self, run, report, jpeg=None, finish=False):
        with self.lock:
            if not self._fresh(run, report["ticket"]):
                return False
            folder = self.folder(run["id"])
            if jpeg:
                temp = folder / "review-tmp.jpg"
                temp.write_bytes(jpeg)
                temp.replace(folder / "review.jpg")
            if finish:
                report["state"] = "ready"
            try:
                self.save(folder / "review.json", report)
            finally:
                if finish:
                    self.active.pop(run["id"], None)
            return True

    def start(self, run, options, *, split=None, refresh=False):
        rid = run["id"]
        with self.lock:
            if self.read(rid)["revision"] != run["revision"]:
                raise HTTPException(409, "记录已更新，请重新打开。")
            old = self.current(run)
            if old and (not refresh or old["state"] == "working"):
                return old
            report, indices = local_review(run, split)
            ticket = uuid.uuid4().hex
            report.update(ticket=ticket, requested=options.provider, phase="准备原片和骨架")
            self.save(self.folder(rid) / "review.json", report)
            self.active[rid] = ticket
            snapshot = {**report, "notes": list(report["notes"])}
            try:
                self._local.submit(self._prepare, run, report, indices, options)
            except RuntimeError:
                self.active.pop(rid, None)
                raise
            return snapshot

    def _prepare(self, run, report, indices, options):
        jpeg = None
        try:
            if not self._fresh(run, report["ticket"]):
                return
            if indices:
                try:
                    jpeg, report["grid"] = visual_evidence.build(
                        run, self.folder(run["id"]) / "video.mp4", indices
                    )
                except Exception:
                    report["notes"].append("关键帧解码未完成，可直接在播放器复核。")
            if report["topic"] == "overview":
                self._publish(run, report, finish=True)
                return
            try:
                report["sources"] = review_sources(run["stage"], report)
            except Exception:
                report["notes"].append("本地资料暂时不可用。")
            report["phase"] = "正在查论文" if options.online else "教练正在看动作"
            if not self._publish(run, report, jpeg):
                return
            if options.provider == "rule" and not options.online:
                self._publish(run, report, finish=True)
                return
            queue = self._cloud if options.provider == "openai" else self._models
            queue.submit(self._complete, run, report, options, jpeg if options.vision else None)
        except Exception:
            report["notes"].append("未能生成对照图，已保留本机读数。")
            self._publish(run, report, finish=True)

    def _complete(self, run, report, options, jpeg):
        try:
            if not self._fresh(run, report["ticket"]):
                return
            if options.online:
                import live_papers

                report["online"] = True
                try:
                    matches = live_papers.search(report["topic"], run["stage"])
                    local = {r["docId"].casefold() for r in report["sources"]}
                    report["papers"] = [row for row in matches if row["id"].casefold() not in local][:2]
                except Exception:
                    report["papers"] = []
                if not report["papers"]:
                    report["notes"].append("未找到额外的匹配论文，本次以本机资料为准。")
                report["phase"] = "教练正在看动作"
                if not self._publish(run, report):
                    return
            if not report["sources"] and not report["papers"]:
                report["notes"].append("缺少对应资料，本次仅显示本机观察。")
                return
            infer(report, options, jpeg)
        except openai_service.CloudError as exc:
            report["notes"].append(str(exc) + " 已保留本机分析。")
        except (ValueError, KeyError, TypeError):
            report["notes"].append("模型回复未通过动作与表述检查，已保留本机分析。")
        except Exception:
            report["notes"].append("教练暂时不可用，已保留本机分析。")
        finally:
            self._publish(run, report, finish=True)
