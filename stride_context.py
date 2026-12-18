"""Short, frame-verifiable side-view traces for evidence.extract representatives."""

import numpy as np

from evidence import _continuous_bout, _finite, _length, _measure


_HEADERS = {
    "elbows": "同侧脚触地/支撑中段/离地，上臂（肩到肘）相对躯干向下轴的二维夹角（向前为正，另看肘屈伸）",
    "foot": "触地前两帧/触地/后两帧，踝相对双髋中点的水平偏移（占投影腿长，向前为正）",
    "trunk": "触地前两帧/触地/后两帧，躯干偏离画面竖直线的角度（不分前后）",
    "hips": "离地前两帧/离地/后两帧，对侧摆动腿髋内角（肩髋膝夹角）",
}


def _continuous(xy, hip, trunk, scale):
    # Geometric safeguards only. Never interpolate across an occlusion or track jump.
    length = _length(trunk)
    return (
        ((length > 0.7 * scale) & (length < 1.3 * scale)).all()
        and (trunk[:, 1] > 0).all()
        and (_length(xy[:, 11] - xy[:, 12]) < 0.6 * scale).all()
        and (_length(xy[:, 5] - xy[:, 6]) < 0.85 * scale).all()
        and (_length(np.diff(hip, axis=0)) <= 1.2 * scale).all()
        and (_length(np.diff(trunk, axis=0)) < 0.25 * scale).all()
    )


def _bone(vector, scale, low, high):
    size = _length(vector) / scale
    return ((low < size) & (size < high)).all() and (
        _length(np.diff(vector, axis=0)) < 0.35 * scale
    ).all()


def _arm(step, xy, trunk):
    k = step.side
    arm = xy[:, 7 + k] - xy[:, 5 + k]
    if not _bone(arm, step.scale, 0.25, 1.1):
        return ""
    # Both vectors originate at the shoulder level. Zero is parallel to
    # shoulder-midpoint -> hip-midpoint. This is independent of elbow flexion.
    cross = trunk[:, 1] * arm[:, 0] - trunk[:, 0] * arm[:, 1]
    angle = np.degrees(np.arctan2(step.direction * cross, np.sum(trunk * arm, axis=1)))
    if (abs(np.diff(angle)) > 25).any():
        return ""
    return "/".join(f"{angle[j]:+.1f}" for j in (0, (len(angle) - 1) // 2, -1)) + "°"


def _foot(step, xy, hip):
    a, k, s = step.start, step.side, step.scale
    span = slice(a - 2, a + 3)
    local = xy[span]
    shank = local[:, 15 + k] - local[:, 13 + k]
    thigh = local[:, 13 + k] - local[:, 11 + k]
    ankle = local[:, 15 + k] - hip[span]
    if not all(_bone(v, s, 0.35, 1.55) for v in (shank, thigh)):
        return ""
    if (_length(np.diff(ankle, axis=0)) > 0.35 * s).any():
        return ""
    # Keep the same fixed projected leg length as evidence._measure at contact.
    half = xy[a : (a + step.stop) // 2 + 1]
    upper = _length(half[:, 13 + k] - half[:, 11 + k])
    lower = _length(half[:, 15 + k] - half[:, 13 + k])
    good = (upper > 0.35 * s) & (upper < 1.55 * s) & (lower > 0.35 * s) & (lower < 1.55 * s)
    size = np.median((upper + lower)[good])
    values = 100 * step.direction * ankle[:, 0] / size
    # Two percentage points per half-window is a reporting guard against tiny
    # changes, never a technique target. Keep the numbers even on reversals.
    trend = ""
    if (np.diff(values) < 0).all() and min(values[0] - values[2], values[2] - values[4]) >= 2:
        trend = "，这五帧踝相对髋连续后移"
    return "/".join(f"{v:+.1f}%" for v in values[::2]) + trend


def _near_angle(topic, step, xy, angles):
    key, high = "trunk", 90
    if topic == "hips":
        other = 1 - step.side
        if not _bone(xy[:, 13 + other] - xy[:, 11 + other], step.scale, 0.35, 1.55):
            return ""
        key, high = ("leftHip", "rightHip")[other], 180
    values = [row.get(key) for row in angles]
    if not all(_finite(v, high) for v in values) or (abs(np.diff(values)) > 20).any():
        return ""
    return "/".join(f"{v:.1f}" for v in values[::2]) + "°"


def extract(run, signals, *, highlights=None):
    """Return optional Chinese context, keyed by topic. Input references are zero-based."""
    if not isinstance(run, dict) or run.get("demo") or not isinstance(signals, dict):
        return {}
    refs = {}
    for topic in _HEADERS:
        item = signals.get(topic)
        if isinstance(item, dict) and item.get("reliable") is True:
            indices = item.get("frames")
            if isinstance(indices, (list, tuple)):
                refs[topic] = {i for i in indices if type(i) is int}
    if not refs:
        return {}
    try:
        raw = np.asarray(run.get("frames"), dtype=float)
    except (TypeError, ValueError, OverflowError):
        return {}
    angles = run.get("angles")
    if (
        raw.ndim != 3
        or raw.shape[1:] != (26, 3)
        or len(raw) < 5
        or not isinstance(angles, (list, tuple))
        or len(angles) != len(raw)
        or not all(isinstance(row, dict) for row in angles)
    ):
        return {}
    ok = np.isfinite(raw).all(axis=2) & (raw[:, :, 2] >= 0.30)
    for axis, name in enumerate(("width", "height")):
        size = run.get(name)
        if _finite(size, 20000) and size:
            ok &= (raw[:, :, axis] >= 0) & (raw[:, :, axis] < size)
    xy = np.where(ok[:, :, None], raw[:, :, :2], np.nan)
    hip = xy[:, 11:13].mean(axis=1)
    trunk = hip - xy[:, 5:7].mean(axis=1)
    rate = run.get("sampleFps")
    hz = rate if run.get("timing") is True and _finite(rate, 1000) and rate >= 1 else None
    steps = _continuous_bout(run, xy, hip, _length(trunk), hz)
    if len(steps) < 3:
        return {}

    lines = {topic: [] for topic in refs}
    brief = {topic: [] for topic in refs}
    for step in steps:
        a, b, k = step.start, step.stop, step.side
        if not any(a in frames or b in frames for frames in refs.values()):
            continue
        measured = _measure(step, angles, xy, hip, hz)
        for topic, frames in refs.items():
            if (
                topic not in measured
                or not frames.issuperset(measured[topic].frames)
                or len(lines[topic]) >= 2
            ):
                continue
            if topic in ("elbows", "foot") and "foot" not in measured:
                continue  # Direction requires toe/heel agreement, even for an arm trace.
            center = b if topic == "hips" else a
            first, last = (a, b) if topic == "elbows" else (center - 2, center + 2)
            if first < 0 or last >= len(raw):
                continue
            span = slice(first, last + 1)
            if not _continuous(xy[span], hip[span], trunk[span], step.scale):
                continue
            side = "左右"[k]
            if topic == "elbows":
                name = side + "臂"
                trace = _arm(step, xy[span], trunk[span])
            elif topic == "foot":
                name = side + "踝"
                trace = _foot(step, xy, hip)
            else:
                name = side + "脚" + ("离地时" + "左右"[1 - k] + "髋" if topic == "hips" else "触地")
                trace = _near_angle(topic, step, xy[span], angles[span])
            if trace:
                if topic == "foot":
                    label = side + "踝"
                    value = trace.split("，")[0].replace("/", " → ")
                elif topic == "elbows":
                    label = side + "肘"
                    col = ("leftElbow", "rightElbow")[k]
                    value = f"{angles[a][col]:.1f}° → {angles[b][col]:.1f}°"
                elif topic == "trunk":
                    label = side + "脚落地"
                    value = f"{angles[a]['trunk']:.1f}°"
                else:
                    label = side + "脚离地时" + "左右"[1 - k] + "髋"
                    value = f"{angles[b][('leftHip', 'rightHip')[1 - k]]:.1f}°"
                brief[topic].append(label + " " + value)
                lines[topic].append(
                    f"{name}第{first + 1}/{(first + last) // 2 + 1}/{last + 1}帧 {trace}"
                )
    if highlights is not None:
        headings = {
            "elbows": "触地到离地的肘角",
            "foot": "落地前、中、后踝相对髋的水平距离（占投影腿长，向前为正）",
            "trunk": "上身偏离竖直的角度",
            "hips": "大腿与上身的夹角",
        }
        highlights.update(
            {k: headings[k] + "　" + "　·　".join(rows) for k, rows in brief.items() if rows}
        )
    return {
        topic: _HEADERS[topic] + "。" + "。".join(rows) + "。" for topic, rows in lines.items() if rows
    }
