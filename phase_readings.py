"""Small, local phase traces tied to the representatives chosen by evidence.extract."""

import itertools
import math

from evidence import _events

_SIDES = ("left", "right")
_HIP = ("hips", "hipContact")
_LABELS = {
    "hips": "髋内角",
    "hipContact": "髋内角",
    "knees": "膝内角",
    "elbows": "肘内角",
    "trunk": "躯干倾角",
}
_LIMITS = {
    "hips": "髋内角受躯干影响，离地帧未必是抬腿最高点。",
    "hipContact": "髋内角受躯干影响，触地帧不代表抬腿高度。",
    "knees": "中段按帧取中点，未必是屈膝最深时。",
    "elbows": "肘角只反映屈伸，不能推断摆臂幅度。",
    "trunk": "相对画面竖直线，不含前后方向。",
}


def _number(v):
    return type(v) in (int, float) and -1e8 <= v <= 1e8


def _trace(values, high=180):
    # As in evidence._measure, the entire interval must be continuous.
    if not all(_number(v) and 0 <= v <= high for v in values):
        return ""
    if any(abs(v - u) > 32 for u, v in itertools.pairwise(values)):
        return ""
    return "/".join(f"{values[i]:.1f}" for i in (0, (len(values) - 1) // 2, -1)) + "°"


def _thigh(run, start, end, leg):
    """Unsigned 2-D direction from hip to knee, independent of shoulder position."""
    frames = run.get("frames")
    if not isinstance(frames, (list, tuple)) or len(frames) <= end:
        return ""
    series = []
    for frame in frames[start : end + 1]:
        if not isinstance(frame, (list, tuple)) or len(frame) <= 13 + leg:
            return ""
        hip, knee = frame[11 + leg], frame[13 + leg]
        for point in (hip, knee):
            if not isinstance(point, (list, tuple)) or len(point) < 3:
                return ""
            if not all(map(_number, point[:3])) or point[2] < 0.30:
                return ""
            for x, size in zip(point[:2], (run.get("width"), run.get("height"))):
                if _number(size) and not 0 <= x < size:
                    return ""
        dx, dy = knee[0] - hip[0], knee[1] - hip[1]
        if math.hypot(dx, dy) < 2:
            return ""
        series.append(math.degrees(math.atan2(abs(dx), dy)))
    return _trace(series)


def extract(run, signals):
    """Return only validated phase angles and one-based frame references, by topic."""
    if not isinstance(run, dict) or run.get("demo") or not isinstance(signals, dict):
        return {}
    angles = run.get("angles")
    if not isinstance(angles, (list, tuple)) or not angles:
        return {}
    events = _events(run, len(angles))
    supports = [
        (a, b, side)
        for (a, kind, side), (b, next_kind, next_side) in itertools.pairwise(events)
        if kind == "contact" and next_kind == "off" and side == next_side and b - a >= 3
    ]
    result = {}
    for topic, label in _LABELS.items():
        signal = signals.get(topic)
        if not isinstance(signal, dict) or signal.get("reliable") is not True:
            continue
        refs = signal.get("frames")
        if not isinstance(refs, (list, tuple)):
            continue
        refs = {i for i in refs if type(i) is int}
        groups = [[], []]
        for a, b, side in supports:
            if (b if topic == "hips" else a) not in refs or len(groups[side]) >= 2:
                continue
            leg = 1 - side if topic in _HIP else side
            key = {"knees": "Knee", "elbows": "Elbow"}.get(topic, "Hip")
            key = "trunk" if topic == "trunk" else _SIDES[leg] + key
            series = [row.get(key) if isinstance(row, dict) else None for row in angles[a : b + 1]]
            trace = _trace(series, 90 if topic == "trunk" else 180)
            if not trace:
                continue
            name = "" if topic == "trunk" else "左右"[leg]
            line = f"{'左右'[side]}脚支撑第{a + 1}/{(a + b) // 2 + 1}/{b + 1}帧，{name}{label} {trace}"
            if topic in _HIP:
                thigh = _thigh(run, a, b, leg)
                if thigh:
                    line += f"，{name}大腿与画面竖直向下夹角 {thigh}（无前后方向）"
            groups[side].append(line)
        if not any(groups):
            continue
        both = all(groups)
        lines = [group[0] for group in groups] if both else groups[0] + groups[1]
        comparison = "左右只比同阶段。" if both else "仅一侧，不能比较左右。"
        result[topic] = (
            "二维触地/支撑中段/离地，" + "。".join(lines) + "。" + comparison + _LIMITS[topic]
        )
    return result
