"""Checked split timing and step data. No conversion of image pixels to metres."""

import itertools
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field


class Split(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(ge=1)
    distance: float = Field(gt=0, le=400, allow_inf_nan=False)
    seconds: float = Field(gt=0, le=600, allow_inf_nan=False)
    source: Literal["frames", "manual"]


def split_result(run, split):
    if not split:
        return None
    if run.get("demo") or not (0 <= split.start < split.end < run["frameCount"]):
        raise HTTPException(422, "请检查区间起止帧。")
    seconds = split.seconds
    if split.source == "frames":
        if run.get("timing") is not True or not run.get("sampleFps"):
            raise HTTPException(422, "先确认真实采样率，或输入相同区间实测用时。")
        seconds = (split.end - split.start) / run["sampleFps"]
    if not 0 < seconds <= 600 or not 0 < split.distance / seconds <= 20:
        raise HTTPException(422, "请检查区间距离、用时与标线位置。")
    speed = split.distance / seconds
    return dict(
        start=split.start,
        end=split.end,
        source=split.source,
        distance=split.distance,
        seconds=seconds,
        mps=speed,
        kmh=speed * 3.6,
    )


def split_text(split):
    if not split:
        return "未标定距离和用时，不能估算跑速。"
    source = "实测计时" if split["source"] == "manual" else "按已确认采样率计时"
    return (
        f"第{split['start'] + 1}至{split['end'] + 1}帧，用户标定{split['distance']:g}米，"
        f"{source}{split['seconds']:.3f}秒，均速{split['mps']:.2f}米/秒。只代表该区间，不推断峰值或加速。"
    )


def timing_text(run):
    info = run["summary"]
    values = []
    if run.get("timing") is True and not run.get("demo"):
        for label, key, unit in [
            ("步频", "cadence", "步/分"),
            ("支撑", "contactMs", "毫秒"),
            ("腾空", "flightMs", "毫秒"),
        ]:
            if info.get(key) is not None:
                values.append(f"{label}{info[key]}{unit}")
    if not values:
        values.append(
            "未确认采样率，不能换算步频与时长" if not run.get("timing") else "连续事件不足以计时"
        )
    contacts = [e for e in run["events"] if e["type"] == "contact"]
    gaps = []
    for a, b in itertools.pairwise(contacts):
        if a["side"] == b["side"] or b["frame"] <= a["frame"]:
            gaps = []
            continue
        gaps.append(b["frame"] - a["frame"])
        if len(gaps) == 6:
            break
    if len(gaps) >= 2 and max(gaps) <= 1.75 * min(gaps):
        values.append("连续交替落地间隔候选" + "/".join(map(str, gaps)) + "帧，先核对标记")
    return "，".join(values) + "。"
