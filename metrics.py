"""Side-view 2D running kinematics for HALPE26. Coordinates are pixels, y down.

Frame indices are zero-based. This is an image-based estimate, not a force
measurement. See metrics.md for conventions and the time-base contract.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from numbers import Integral

import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.signal import find_peaks

_MIN_SCORE = 0.30
_SIDES = ("left", "right")
_TYPES = ("contact", "off")


def _finite(x):
    return x[np.isfinite(x)]


def _number(x):
    """Map NaN/Infinity to JSON null, never to a spurious zero angle."""
    return round(float(x), 1) if np.isfinite(x) else None


def _smooth(x, sigma):
    """Smooth each continuous track independently, so gaps cannot mix poses."""
    valid = np.isfinite(x)
    params = {"sigma": sigma, "axis": 0, "mode": "nearest", "truncate": 2.5}
    if valid.all():
        return gaussian_filter1d(x, **params)
    # Missing landmarks do not interrupt the other joints or the other side.
    tracks = x.reshape(len(x), -1)
    result = np.full(tracks.shape, np.nan)
    for j, visible in enumerate(valid.reshape(len(x), -1).T):
        for start, stop in _runs(visible):
            segment = tracks[start:stop, j]
            result[start:stop, j] = (
                gaussian_filter1d(segment, **params) if len(segment) > 1 else segment
            )
    return result.reshape(x.shape)


def _length(v):
    return np.hypot(v[..., 0], v[..., 1])


def _angle(a, b, c):
    """Unsigned angle ABC (0..180), excluding coincident points."""
    u, v = a - b, c - b
    dot = np.sum(u * v, axis=-1)
    cross = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
    deg = np.degrees(np.arctan2(np.abs(cross), dot))
    return np.where((_length(u) >= 2) & (_length(v) >= 2), deg, np.nan)


def _angles(points):
    values = {}
    for i, side in enumerate(_SIDES):
        shoulder, elbow, wrist, hip, knee, ankle = (points[:, j + i] for j in (5, 7, 9, 11, 13, 15))
        values[side + "Knee"] = _angle(hip, knee, ankle)
        values[side + "Hip"] = _angle(shoulder, hip, knee)
        values[side + "Elbow"] = _angle(shoulder, elbow, wrist)
    # Compare shoulders versus hips to screen-up. Both sides are required.
    shoulders = (points[:, 5] + points[:, 6]) / 2
    hips = (points[:, 11] + points[:, 12]) / 2
    values["trunk"] = _angle(shoulders, hips, hips + [0, -10])
    return values


def _runs(mask):
    """Yield half-open runs of visible observations. Don't bridge occlusions."""
    mask = np.r_[False, mask, False]
    yield from zip(np.flatnonzero(~mask[:-1] & mask[1:]), np.flatnonzero(mask[:-1] & ~mask[1:]))


def _candidate_events(points, fps):
    """Find sustained low-foot bands, requiring entry and exit in the shot.

    Scale using the observed projected leg, then remove slow vertical drift
    shared with the pelvis. This avoids needing a perfectly horizontal ground
    line. No pixel-to-metre conversion or horizontal velocity is assumed.
    """
    events = []
    if len(points) < 6:
        return events
    leg = _length(points[:, 11:13] - points[:, 13:15]) + _length(points[:, 13:15] - points[:, 15:17])
    usable = _finite(leg)
    if not len(usable) or (scale := np.median(usable)) < 10:
        return events

    hips = (points[:, 11, 1] + points[:, 12, 1]) / 2
    baseline = _smooth(hips, min(max(fps * 0.16, 4), len(points) / 3))
    # Detect both feet jointly. A one-frame side swap must not split a stance
    # into two contacts. Each side then votes within the whole stance window.
    bottoms = np.fmax.reduce(points[:, 20:26, 1].reshape(-1, 3, 2), axis=1)
    bottoms[~np.isfinite(points[:, 15:17, 1])] = np.nan
    # Fill brief per-foot occlusions only while seeking peaks. Never infer
    # side, or place an event boundary, from interpolated data alone.
    trace_feet = bottoms.copy()
    for col in trace_feet.T:
        for start, end in _runs(~np.isfinite(col)):
            if start > 0 and end < len(points) and end - start <= 3:
                col[start:end] = np.linspace(col[start - 1], col[end], end - start + 2)[1:-1]
    height = (np.fmax.reduce(trace_feet, axis=1) - baseline) / scale
    for start, end in _runs(np.isfinite(height)):
        if end - start < 6:
            continue
        trace = median_filter(height[start:end], size=3, mode="nearest")
        trace = _smooth(trace, np.clip(0.006 * fps, 0.55, 1.5))
        # Positive peaks are the lowest foot positions (image y down).
        peaks, properties = find_peaks(trace, prominence=0.115, width=2)
        for peak, left, right in zip(peaks, properties["left_bases"], properties["right_bases"]):
            if trace[peak] < 0.78:
                continue
            threshold = trace[peak] - 0.055
            on, off = peak, peak + 1
            while on > left and trace[on - 1] >= threshold:
                on -= 1
            while off < right and trace[off] >= threshold:
                off += 1
            on, off = int(start + on), int(start + off)
            if off - on < 2:
                continue
            stance = bottoms[on:off]
            leads = np.isfinite(stance) & (
                ~np.isfinite(stance[:, ::-1]) | (stance > stance[:, ::-1] + 0.04 * scale)
            )
            counts = leads.sum(axis=0)
            if counts.max() < max(2, (off - on) * 0.45) or counts.max() <= 1.5 * counts.min():
                continue
            foot = counts.argmax()
            side = _SIDES[foot]
            if not np.isfinite(bottoms[on, foot]):
                on += 1
            if not np.isfinite(bottoms[off, foot]) and off + 1 < end:
                off += 1
            if off - on < 2 or not np.isfinite(bottoms[[on, off], foot]).all():
                continue
            events.extend(
                [
                    {"frame": on, "side": side, "type": "contact"},
                    {"frame": off, "side": side, "type": "off"},
                ]
            )
    return events


def _validate(events, count):
    if not isinstance(events, (list, tuple)):
        raise ValueError("事件需要以列表传入")
    result, seen = [], set()
    for event in events:
        if not isinstance(event, Mapping):
            raise ValueError("事件格式无效")
        frame, side, kind = (event.get(k) for k in ("frame", "side", "type"))
        if isinstance(frame, bool) or not isinstance(frame, Integral) or not 0 <= frame < count:
            raise ValueError("事件帧号必须是从 0 开始的视频帧序号")
        if side not in _SIDES or kind not in _TYPES:
            raise ValueError("事件侧别或类型无效")
        if (frame, side) in seen:
            raise ValueError("同一帧的同侧脚只能有一个事件")
        result.append({"frame": int(frame), "side": side, "type": kind})
        seen.add((frame, side))
    return sorted(result, key=lambda e: (e["frame"], e["type"] == "contact", e["side"]))


def _timings(events, fps, timing, warnings):
    summary = {"cadence": None, "contactMs": None, "flightMs": None}
    if not timing:
        warnings.append("未确认真实时基，暂不计算步频与支撑、腾空时间。")
        return summary
    # Cadence requires adjacent alternating steps. A lone interval or a gap
    # spanning a missed step is not a reliable sample.
    touches = [e for e in events if e["type"] == "contact"]
    dt = np.diff([e["frame"] for e in touches]) / fps
    keep = np.zeros(len(dt), bool)
    for i in range(len(dt) - 1):
        a, b, c = touches[i : i + 3]
        short, long = sorted(dt[i : i + 2])
        if (
            a["side"] != b["side"] != c["side"]
            and 0.12 <= short
            and long <= 0.65
            and long <= 1.75 * short
        ):
            keep[i : i + 2] = True
    if keep.any():
        summary["cadence"] = _number(60 / dt[keep].mean())
    else:
        warnings.append("连续交替触地的有效样本不足，暂不估算步频。")
    if fps < 100:
        warnings.append("实际帧率低于 100 fps，暂不估算支撑与腾空时间。")
        return summary

    support, flight = [], []
    for a, b in zip(events, events[1:]):
        ms = 1000 * (b["frame"] - a["frame"]) / fps
        same_foot = a["side"] == b["side"]
        if (a["type"], b["type"]) == ("contact", "off") and same_foot and 40 <= ms <= 350:
            support.append(ms)
        if (a["type"], b["type"]) == ("off", "contact") and not same_foot and 20 <= ms <= 300:
            flight.append(ms)
    if len(support) >= 2:
        summary["contactMs"] = _number(np.median(support))
    if len(flight) >= 2:
        summary["flightMs"] = _number(np.median(flight))
    if len(support) < 2 or len(flight) < 2:
        warnings.append("支撑或腾空的有效间隔少于两段，对应时间留空。")
    return summary


def compute(frames, fps, events=None, timing=False):
    """Compute angular and temporal metrics. See metrics.md for definitions.

    fps is the frame rate for analysis, not the playback speed. Set timing=True
    only for a verified uniform capture time base without duplicate frames.
    Supply events=[] to remove all events or None to run the foot heuristic.
    """
    if isinstance(fps, bool) or not isinstance(fps, (float, Integral, np.floating)):
        raise ValueError("帧率必须是正数")
    fps = float(fps)
    if not math.isfinite(fps) or not 0 < fps <= 10000:
        raise ValueError("帧率超出范围")
    raw = np.asarray(frames, dtype=float)
    if raw.shape == (0,):
        raw = raw.reshape(0, 26, 3)
    if raw.ndim != 3 or raw.shape[1:] != (26, 3):
        raise ValueError("仅支持每帧 26 个 [x, y, score] 关键点的 HALPE26 数据")
    valid = (raw[:, :, 2] >= _MIN_SCORE) & np.isfinite(raw).all(axis=2)
    points = np.where(valid[..., None], raw[:, :, :2], np.nan)
    values = _angles(_smooth(points, np.clip(0.008 * fps, 0.55, 2.5)))
    good = np.logical_and.reduce([np.isfinite(values[k]) for k in ("leftKnee", "rightKnee", "trunk")])
    quality = _number(good.mean() * 100) if len(good) else 0
    summary = {"quality": quality}
    for key in ("leftKnee", "rightKnee", "trunk"):
        valid_values = _finite(values[key])
        stat = np.median if key == "trunk" else np.min
        summary[key] = _number(stat(valid_values)) if len(valid_values) else None

    warnings = []
    if quality < 70:
        warnings.append("双膝和躯干角的有效帧占比不足 70%，请优先核对遮挡及出画片段。")
    automatic = events is None
    if automatic:
        events = _candidate_events(points, fps)
        if events:
            warnings.append("触地和离地为画面估计，请逐帧复核左右脚和事件位置。")
        else:
            warnings.append("没有检测到完整的支撑候选段，可手动标注触地与离地。")
    events = _validate(events, len(points))
    summary.update(_timings(events, fps, timing is True, warnings))
    angles = [{k: _number(v[i]) for k, v in values.items()} for i in range(len(points))]
    return dict(angles=angles, events=events, summary=summary, warnings=warnings, autoEvents=automatic)
