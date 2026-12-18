"""SprintAI single-user local server. All user data stays under data/."""

import hashlib
import json
import os
import re
import shutil
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import advanced
import evidence
import intent
import llama_service
import media
import metrics
import openai_service
import overview
import phase_readings
import pose
import reading
import retrieval
import split_metrics

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
DATA.mkdir(exist_ok=True)
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(reading.router)
app.include_router(openai_service.router)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
queue = ThreadPoolExecutor(max_workers=1)
guard = threading.RLock()
jobs = {}
STAGES = ["途中跑", "加速跑", "起跑", "冲刺跑"]
limit = 500 * 1024**2


@app.middleware("http")
async def local_only(req: Request, nxt):
    if req.method not in ("GET", "HEAD"):
        origin = req.headers.get("origin")
        if (origin and origin != "http://" + req.headers.get("host", "")) or req.headers.get(
            "x-sprint"
        ) != "1":
            return JSONResponse({"detail": "请从本机工作台操作。"}, 403)
    if int(req.headers.get("content-length", "0")) > limit + 16384:
        return JSONResponse({"detail": "文件超过 500 MB。"}, 413)
    res = await nxt(req)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
    )
    res.headers["Cache-Control"] = "no-store"
    return res


def folder(id):
    if not re.fullmatch("demo|[a-f0-9]{16}", id):
        raise HTTPException(404, "记录不存在。")
    return DATA / id


def save(p, d):
    tmp = p.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(d, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8"
    )
    tmp.replace(p)


def read(id):
    p = folder(id) / "analysis.json"
    if not p.is_file():
        raise HTTPException(404, "记录不存在或尚未完成。")
    try:
        return json.loads(p.read_text())
    except (OSError, ValueError):
        raise HTTPException(422, "分析记录无法读取，文件已保留。") from None


def update_metrics(d, events=None):
    d.update(metrics.compute(d["frames"], d["sampleFps"], events=events, timing=d["timing"]))
    d["messages"] = []
    d["revision"] = uuid.uuid4().hex
    return d


reviews = overview.ReviewStore(
    lambda rid: read(rid), lambda rid: folder(rid), lambda p, x: save(p, x), guard
)


def analyze(id, name, stage, source=None, options=None):
    def report(progress, label):
        jobs[id] = {"progress": round(progress, 2), "state": "working", "label": label}

    directory = folder(id)
    try:
        report(2, "正在准备视频")
        is_demo = id == "demo"
        if source:
            if source.stat().st_size < 3_000_000:
                # Also guard a fresh upload of the provided screen recording.
                with source.open("rb") as source_file:
                    digest = hashlib.file_digest(source_file, "sha256").hexdigest()
                    demo_path = DATA / "demo/video.mp4"
                    is_demo = (
                        digest == "9b517c8ab571247eb0429753efa7836bd1f843d53a2ed2ba85fbc99d1d1ab9aa"
                        or (
                            demo_path.is_file()
                            and digest == hashlib.sha256(demo_path.read_bytes()).hexdigest()
                        )
                    )
            fps, n = media.prepare(source, directory)
            source.unlink(missing_ok=True)
        else:
            fps, _, n = media.metadata(directory / "video.mp4")
            fps = float(fps)
        report(8, "正在加载姿态模型")

        def tick(v):
            report(8 + v * 88, f"正在识别骨骼  ·  {round(n * v)} / {n} 帧")

        raw = pose.analyze(str(directory / "video.mp4"), tick)
        frames = raw["frames"]
        if len(frames) != n:
            raise ValueError("解码帧数不一致，请换用完整原片。")
        if not any(any(p[2] >= 0.35 for p in f[5:17]) for f in frames):
            raise ValueError("未检测到清晰人体。请使用全身入镜的单人侧面跑步片段。")
        report(97, "正在计算关节角度和步态事件")
        idx = (
            36
            if is_demo
            else max(
                range(n), key=lambda i: sum(x[2] for x in frames[i][5:17]) - 0.5 * abs(i / n - 0.36)
            )
        )
        w, h = media.preview(directory, idx)
        d = dict(
            id=id,
            name=name,
            stage=stage,
            created=time.time(),
            demo=is_demo,
            model=raw["model"],
            width=w,
            height=h,
            fps=fps,
            sampleFps=fps,
            timing=False,
            frameCount=n,
            start=idx,
            frames=frames,
        )
        update_metrics(d)
        save(directory / "analysis.json", d)
        # Analysis is a durable result. A failed writer must never delete a video.
        if id != "demo":
            report(99, "已提取步态，正在准备第一份教练报告")
            try:
                reviews.start(d, options or overview.Options())
            except Exception:
                jobs[id] = {"state": "done", "progress": 100, "overviewFailed": True}
                return
        jobs[id] = {"state": "done", "progress": 100}
    except Exception as exc:
        traceback.print_exc()
        jobs[id] = {
            "state": "error",
            "label": str(exc) if isinstance(exc, ValueError) else "本地处理失败，请检查模型和视频格式。",
        }
        if id != "demo":
            shutil.rmtree(directory, ignore_errors=True)


@app.get("/api/ping")
def ping():
    return {"service": "SprintAI", "pid": os.getpid()}


@app.get("/api/status")
def status():
    import coach

    return {
        "briefVersion": 3,
        "autoReview": True,
        "pose": pose.ready(),
        "coach": coach.status(),
        "notes": len(retrieval.catalog()),
        "llama": llama_service.status(),
        "openai": openai_service.config(),
    }


@app.get("/api/knowledge")
def knowledge():
    return retrieval.catalog()


class SourceFrame(BaseModel):
    id: str
    revision: str
    frame: int = Field(ge=0)


class Provider(BaseModel):
    provider: Literal["ollama", "llama", "openai"] = "ollama"
    model: str = Field(default=openai_service.DEFAULT, max_length=60)


class CompareReview(Provider):
    a: SourceFrame
    b: SourceFrame
    side: Literal["left", "right"]
    joint: Literal["Knee", "Hip", "Elbow", "trunk"]


@app.post("/api/compare/coach")
def compare_review(body: CompareReview):
    """Calculate the evidence on the server, without altering either recording."""
    import coach

    observations = []
    for source in (body.a, body.b):
        run = read(source.id)
        check(run, source.revision)
        if source.frame >= run["frameCount"]:
            raise HTTPException(422, "对比帧超出范围。")
        observations.append(
            {
                "frame": source.frame,
                "stage": run["stage"],
                "demo": run["demo"],
                "angles": run["angles"][source.frame],
                "quality": run["summary"]["quality"],
                "events": [e for e in run["events"] if e["frame"] == source.frame],
            }
        )
    try:
        if body.provider != "ollama":
            packet = advanced.compare(observations, body.side, body.joint, body.provider)
            return advanced.generate(packet, body.provider, body.model)
        return coach.compare(observations, body.side, body.joint)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(503, str(exc)) from exc


@app.get("/api/runs")
def list_runs():
    records = []
    for p in DATA.glob("*/analysis.json"):
        try:
            d = read(p.parent.name)
            row = {
                k: d[k]
                for k in (
                    "id",
                    "name",
                    "created",
                    "stage",
                    "frameCount",
                    "fps",
                    "demo",
                    "width",
                    "height",
                )
            }
            if (
                row["id"] != p.parent.name
                or not isinstance(row["created"], (int, float))
                or not isinstance(row["fps"], (int, float))
                or row["stage"] not in STAGES
            ):
                continue
            records.append(row)
        except (HTTPException, OSError, KeyError, TypeError, ValueError):
            continue
    return sorted(records, key=lambda d: d["created"], reverse=True)


@app.post("/api/runs")
def upload(file: UploadFile = File(...), stage: str = Form("途中跑"), reviewOptions: str = Form("{}")):
    try:
        if len(reviewOptions) > 512:
            raise ValueError
        options = overview.Options.model_validate_json(reviewOptions)
    except ValueError:
        raise HTTPException(422, "请检查自动分析模型和看图选项。") from None
    if options.provider == "openai" and not openai_service.config()["configured"]:
        raise HTTPException(400, "请先在教练设置中配置 OpenAI，或选用本机分析。")
    if stage not in STAGES:
        raise HTTPException(422, "请选择技术阶段。")
    if file.size and file.size > limit:
        raise HTTPException(413, "请将视频剪辑到 500 MB 以内。")
    id = uuid.uuid4().hex[:16]
    path = folder(id)
    path.mkdir()
    try:
        src = path / "input"
        with src.open("wb") as out:
            shutil.copyfileobj(file.file, out)
        jobs[id] = {"progress": 1, "state": "working", "label": "等待本机处理"}
        name = Path(file.filename or "训练视频").name[:130]
        queue.submit(analyze, id, name, stage, src, options)
    except Exception:
        shutil.rmtree(path, ignore_errors=True)
        raise
    return {"id": id}


@app.get("/api/jobs/{id}")
def job(id: str):
    if id not in jobs:
        raise HTTPException(404, "任务已中断，请从训练记录重新打开。")
    return jobs[id]


@app.get("/api/runs/{id}")
def get(id: str):
    return (
        FileResponse(folder(id) / "analysis.json")
        if (folder(id) / "analysis.json").exists()
        else read(id)
    )


@app.get("/api/runs/{id}/overview")
def get_review(id: str):
    with guard:
        d = read(id)
        return {"revision": d["revision"], "report": reviews.current(d)}


@app.post("/api/runs/{id}/overview")
def create_review(id: str, options: overview.Request):
    d = read(id)
    check(d, options.revision)
    if options.provider == "openai" and not openai_service.config()["configured"]:
        raise HTTPException(400, "请先配置 OpenAI 密钥，或使用本机分析。")
    return reviews.start(d, options, split=options.split, refresh=options.refresh)


@app.get("/api/runs/{id}/proof")
def contact_sheet(id: str, ticket: str):
    from fastapi.responses import Response

    with guard:
        report = reviews.current(read(id))
        if not report or report.get("ticket") != ticket or not report.get("grid"):
            raise HTTPException(404, "此版本暂无关键帧对照。")
        try:
            image = (folder(id) / "review.jpg").read_bytes()
        except OSError:
            raise HTTPException(404, "请在原片中复核动作。") from None
        return Response(image, media_type="image/jpeg")


@app.get("/api/runs/{id}/video")
def video(id: str):
    return FileResponse(folder(id) / "video.mp4", media_type="video/mp4")


@app.get("/api/runs/{id}/cover")
def cover(id: str):
    return FileResponse(folder(id) / "cover.jpg", media_type="image/jpeg")


@app.get("/api/runs/{id}/render")
def export(id: str, plain: bool = False):
    with guard:
        d = read(id)
        target = media.render(folder(id), d, plain=plain)
    return FileResponse(target, media_type="video/mp4", filename=f"SprintAI-{id}.mp4")


@app.delete("/api/runs/{id}")
def delete(id: str):
    if id == "demo":
        raise HTTPException(400, "保留内置示例。")
    with guard:
        read(id)
        shutil.rmtree(folder(id))
    return {"ok": True}


class Edit(BaseModel):
    messageRevision: str | None = None
    revision: str
    events: list[dict] | None = None
    timing: bool = False
    sampleFps: float = Field(default=30, ge=1, le=1000)
    stage: str


def check(d, rev):
    if d["revision"] != rev:
        raise HTTPException(409, "这条记录已在别处修改，请刷新页面重试。")


@app.put("/api/runs/{id}")
def edit(id: str, change: Edit):
    with guard:
        d = read(id)
        check(d, change.revision)
        if d["demo"] and change.timing:
            raise HTTPException(400, "示例是屏幕翻拍，无法校准计时。")
        if change.stage not in STAGES:
            raise HTTPException(400, "阶段不正确。")
        rate = change.sampleFps if change.timing else d["fps"]
        same_events = (change.events is None and d["autoEvents"]) or (
            not d["autoEvents"] and change.events == d["events"]
        )
        if (
            same_events
            and change.timing == d["timing"]
            and rate == d["sampleFps"]
            and change.stage == d["stage"]
        ):
            return d
        latest = d["messages"][-1].get("uid", "") if d["messages"] else ""
        if latest and latest != change.messageRevision:
            raise HTTPException(409, "有新教练答复，请刷新后先查看或导出，再改动记录。")
        d.update(
            sampleFps=rate,
            timing=change.timing,
            stage=change.stage,
        )
        try:
            update_metrics(d, change.events)
        except ValueError as e:
            raise HTTPException(422, str(e))
        save(folder(id) / "analysis.json", d)
        return d


class Ask(Provider):
    split: split_metrics.Split | None = None
    question: str = Field(default="", max_length=300)
    frame: int = Field(ge=0)
    revision: str


def local_response(id: str, q: Ask):
    if openai_service.KEY_PATTERN.search(q.question):
        raise HTTPException(400, "请把密钥填入教练设置，勿在问题框输入。")
    answer = intent.reply(q.question)
    if answer:
        run = read(id)
        check(run, q.revision)
        if q.frame >= run["frameCount"]:
            raise HTTPException(400, "视频帧号无效。")
        return run["messages"] + [answer]


def ask_context(id: str, q: Ask):
    if openai_service.KEY_PATTERN.search(q.question):
        raise HTTPException(400, "请把密钥填入教练设置，勿在问题框输入。")
    d = read(id)
    check(d, q.revision)
    n = d["frameCount"]
    if q.frame >= n:
        raise HTTPException(400, "视频帧号无效。")
    ids = list(
        dict.fromkeys(
            [q.frame] + [e["frame"] for e in d["events"]] + [round((n - 1) * i / 11) for i in range(12)]
        )
    )
    target = re.search(r"第\s*(\d{1,8})\s*帧", q.question)
    if target and 0 < int(target[1]) <= n:
        ids.append(int(target[1]) - 1)
    ctx = {k: d[k] for k in ("demo", "stage", "timing", "frameCount", "events", "summary")}
    ctx.update(
        signals=evidence.extract(d, include_contact=True),
        fps=d["sampleFps"],
        currentFrame=q.frame,
        samples=[dict(frame=i, **d["angles"][i]) for i in ids],
    )
    if q.provider != "ollama":
        ctx["phase"] = phase_readings.extract(d, ctx["signals"])
        ctx["timingStats"] = split_metrics.timing_text(d)
        ctx["segment"] = split_metrics.split_result(d, q.split)
        ctx["splitSpeed"] = split_metrics.split_text(ctx["segment"])
    return ctx


@app.post("/api/runs/{id}/evidence")
def preview(id: str, q: Ask):
    if answers := local_response(id, q):
        return {"briefVersion": 2, "local": answers[-1]["answer"], "sources": [], "training": False}
    ctx = ask_context(id, q)
    try:
        packet = advanced.prepare(ctx, q.question, "openai" if q.provider == "ollama" else q.provider)
        return {"data": packet.data, "sources": packet.refs, "training": packet.trial, "briefVersion": 2}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None


@app.post("/api/runs/{id}/coach")
def ask(id: str, q: Ask):
    import coach

    if answers := local_response(id, q):
        return answers

    ctx = ask_context(id, q)
    try:
        if q.provider == "ollama":
            result = coach.ask(ctx, q.question)
        else:
            packet = advanced.prepare(ctx, q.question, q.provider)
            result = advanced.generate(packet, q.provider, q.model)
            result["inputs"] = {
                k: packet.data[k]
                for k in ("关节曲线", "步频与时长", "分段均速", "看动作")
                if k in packet.data
            }
            result["briefVersion"] = 2
            if "分段均速" in result["inputs"]:
                result["split"] = ctx.get("segment")
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from None
    except Exception:
        if q.provider == "ollama":
            traceback.print_exc()
        raise HTTPException(503, "教练服务响应失败，未写入本次回答。请检查模型状态。") from None
    with guard:
        d = read(id)
        check(d, q.revision)
        d["messages"].append(
            dict(uid=uuid.uuid4().hex, question=q.question or "技术纠错与训练建议", **result)
        )
        d["messages"] = d["messages"][-30:]
        save(folder(id) / "analysis.json", d)
    return d["messages"]


@app.get("/")
def index():
    return FileResponse(ROOT / "static/index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")

if __name__ == "__main__":
    import uvicorn

    if (DATA / "demo/video.mp4").is_file() and not (DATA / "demo/analysis.json").exists():
        analyze("demo", "侧面短跑示例.mp4", "途中跑")
    uvicorn.run(app, host="127.0.0.1", port=int(os.getenv("SPRINTAI_PORT", "8765")), log_level="warning")
