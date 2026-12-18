"""Paired, local video and HALPE26 evidence for one sprint review.

Indices refer to the normalised analysis video, never to an exported overlay.
Only keyframes with a usable pose leave this module. Selection does not modify
the event list or invent positions for missing joints.
"""

import itertools
import re
from pathlib import Path

import cv2
import numpy as np

import evidence
from media import GROUPS

_MAX = 4
_TILE = 264
_GAP = 8
_BAR = 36
_NEUTRAL = (52, 39, 26)  # OpenCV BGR
_OVERLAY = re.compile(r"SprintAI-[a-f0-9]{16}(?:\.motion)?(?: \(\d+\))?\.mp4$", re.I)


def _source(run):
    """Do not silently treat a reimported drawing or a demo as a clean image."""
    return (
        isinstance(run, dict)
        and not run.get("demo")
        and not _OVERLAY.fullmatch(str(run.get("name", "")))
        and isinstance(run.get("frames"), (list, tuple))
        and 0 < len(run["frames"]) <= 3600
        and all(type(run.get(k)) is int and 0 < run[k] <= 8192 for k in ("width", "height"))
    )


def _pose(run, index):
    if type(index) is not int or not 0 <= index < len(run["frames"]):
        return None
    try:
        pts = np.asarray(run["frames"][index], dtype=float)
    except (TypeError, ValueError, OverflowError):
        return None
    if pts.shape != (26, 3):
        return None
    xy = pts[:, :2]
    good = (
        np.isfinite(pts).all(axis=1)
        & (pts[:, 2] >= 0.30)
        & (xy >= 0).all(axis=1)
        & (xy < [run["width"], run["height"]]).all(axis=1)
    )
    if not (good[5:7].any() and good[11:13].all() and good[13:15].any() and good[15:17].any()):
        return None
    if good.sum() < 8:
        return None
    lo, hi = xy[good].min(axis=0), xy[good].max(axis=0)
    if hi[1] - lo[1] < 30:
        return None
    return xy, good, (lo + hi) * 0.5, float((hi - lo).max())


def _supports(run):
    rows = evidence._events(run, len(run["frames"]))
    for (a, kind, side), (b, next_kind, other) in itertools.pairwise(rows):
        if kind == "contact" and next_kind == "off" and side == other and b - a >= 3:
            yield a, b, side


def select(run, signals):
    """Choose complete, verified support pairs from evidence.extract, zero based."""
    if not _source(run) or not isinstance(signals, dict):
        return []
    # The representative touchdown and toe-off summaries may concern different
    # strides. Start with the chosen signal and recover the *same* foot's mate.
    supports = list(_supports(run))
    best = []
    for key in ("hips", "hipContact", "knees", "elbows", "foot", "trunk", "timing"):
        item = signals.get(key)
        if not isinstance(item, dict) or item.get("reliable") is not True:
            continue
        refs = item.get("frames")
        if not isinstance(refs, (list, tuple)):
            continue
        refs = {f for f in refs if type(f) is int}
        pairs = []
        for a, b, side in supports:
            if (b if key == "hips" else a) not in refs:
                continue
            poses = (_pose(run, a), _pose(run, b))
            if any(p is None or not p[1][15 + side] for p in poses):
                continue
            # Knee changes are read from touchdown to the support midpoint.
            # Preserve those exact samples, not the end of the support.
            end = (a + b) // 2 if key == "knees" else b
            if key == "knees" and (end not in refs or _pose(run, end) is None):
                continue
            if not best:
                best = [a, b]
            pairs.extend((a, end))
            if len(pairs) == _MAX:
                return pairs
    # A single complete support can still show the movement. It cannot show
    # repeatability or asymmetry. Do not borrow an unrelated frame.
    if best:
        mid = sum(best) // 2
        if _pose(run, mid) is not None:
            best.insert(1, mid)
    return best


def _events(run):
    names = {}
    for a, b, side in _supports(run):
        names[a] = (side, "CONTACT", "触地")
        names[b] = (side, "TOE-OFF", "离地")
        names[(a + b) // 2] = (side, "MID", "支撑中段")
    return names


def _panel(image, pose, span, index, event):
    """The crop and skeleton share the same affine map, with no mirroring."""
    xy, good, centre, _ = pose
    factor = _TILE / span
    offset = _TILE * 0.5 - centre * factor
    matrix = np.array([[factor, 0, offset[0]], [0, factor, offset[1]]])
    crop = cv2.warpAffine(image, matrix, (_TILE, _TILE), borderValue=_NEUTRAL)
    joints = {i: tuple(np.rint(xy[i] * factor + offset).astype(int)) for i in np.flatnonzero(good)}
    draw = np.full_like(crop, _NEUTRAL)
    # Draw the trunk first so its links do not obscure either limb.
    for links, color in reversed(GROUPS):
        for a, b in links:
            if a in joints and b in joints:
                cv2.line(draw, joints[a], joints[b], color, 4, cv2.LINE_AA)
    for i, at in joints.items():
        if 5 <= i <= 16 or i == 0:
            cv2.circle(draw, at, 5, _NEUTRAL, -1, cv2.LINE_AA)
            cv2.circle(draw, at, 3, (255, 255, 255), -1, cv2.LINE_AA)
    bar = np.full((_BAR, _TILE, 3), _NEUTRAL, dtype=np.uint8)
    label = f"第 {index + 1} 帧"
    cv2.putText(
        bar, f"#{index + 1}", (12, 24), cv2.FONT_HERSHEY_DUPLEX, 0.59, (255, 255, 255), 1, cv2.LINE_AA
    )
    if event:
        side, tag, text = event
        color = GROUPS[side][1]
        label += " · " + "左右"[side] + "脚" + text
        cv2.circle(bar, (120, 18), 5, color, -1, cv2.LINE_AA)
        cv2.putText(
            bar,
            "LR"[side] + " " + tag,
            (134, 24),
            cv2.FONT_HERSHEY_DUPLEX,
            0.55,
            (246, 246, 246),
            1,
            cv2.LINE_AA,
        )
    return np.vstack([crop, bar, draw]), label


def build(run, video_path, indices):
    """Return (JPEG bytes, metadata) or (b"", {}) if no verified pair survived.

    meta.frames is zero-based and ordered exactly as the surviving image
    columns. Labels are one-based. No file or record identifiers are included.
    """
    if not _source(run) or not isinstance(indices, (list, tuple)):
        return b"", {}
    chosen = {}
    for i in indices:
        pose = _pose(run, i)
        if pose is not None:
            chosen[i] = pose
        if len(chosen) == _MAX:
            break
    if not chosen:
        return b"", {}
    cap = None
    try:
        path = Path(video_path)
        if not path.is_file() or path.suffix.lower() != ".mp4":
            return b"", {}
        cap = cv2.VideoCapture(str(path.resolve()), cv2.CAP_FFMPEG)
        if not cap.isOpened() or cap.get(cv2.CAP_PROP_FRAME_COUNT) != len(run["frames"]):
            return b"", {}
        span = max(p[-1] for p in chosen.values()) * 1.24
        names = _events(run)
        panels, frames, labels = [], [], []
        for i, pose in sorted(chosen.items()):
            try:
                if not cap.set(cv2.CAP_PROP_POS_FRAMES, i):
                    continue
                ok, image = cap.read()
                if not ok or cap.get(cv2.CAP_PROP_POS_FRAMES) != i + 1:
                    continue
                if image is None or image.shape != (run["height"], run["width"], 3):
                    continue
                panel, label = _panel(image, pose, span, i, names.get(i))
            except cv2.error:
                continue
            panels.append(panel)
            frames.append(i)
            labels.append(label)
        if not panels:
            return b"", {}
        sheet = np.full(
            (panels[0].shape[0], (_TILE + _GAP) * len(panels) - _GAP, 3), 250, dtype=np.uint8
        )
        for j, panel in enumerate(panels):
            x = j * (_TILE + _GAP)
            sheet[:, x : x + _TILE] = panel
        ok, jpg = cv2.imencode(".jpg", sheet, [cv2.IMWRITE_JPEG_QUALITY, 92])
        if not ok:
            return b"", {}
    except (OSError, TypeError, ValueError, cv2.error):
        return b"", {}
    finally:
        if cap is not None:
            cap.release()
    legend = "上排为原片局部，下排为同帧骨架。橙色 L 是运动员左侧，蓝色 R 是右侧。标签指支撑脚。"
    if run.get("autoEvents", True):
        legend += "触地和离地为自动估计，需核对鞋底。"
    else:
        legend += "触地和离地来自手动标记。"
    return jpg.tobytes(), {"frames": frames, "labels": labels, "legend": legend}
