"""Read-only, within-bout checks of HALPE26 side views for coaching.

Use the angles already displayed by the app. Only adjacent, matched support
events inside one continuous track can contribute. All thresholds below are
sampling/geometry safeguards, not normative technique or performance cutoffs.
"""

import itertools
import math
from dataclasses import dataclass
from statistics import median

import numpy as np

_TOPICS = ("knees", "hips", "elbows", "trunk", "timing", "foot")
_NAMES = ("左", "右")
_SIDES = ("left", "right")
_TYPES = ("contact", "off")


@dataclass(frozen=True)
class Step:
    start: int
    stop: int
    side: int
    scale: float
    direction: int


@dataclass(frozen=True)
class Reading:
    side: int
    value: float
    frames: tuple[int, ...]
    trace: str


def _finite(v, high=180):
    return type(v) in (int, float) and math.isfinite(v) and 0 <= v <= high


def _entry(fact, caution, focus, frames=(), reliable=False, count=0):
    return {
        "fact": fact,
        "frames": list(dict.fromkeys(int(f) for f in frames)),
        "reliable": bool(reliable),
        "caution": caution,
        "focus": focus,
        "count": int(count),
    }


def _empty(why):
    return _entry(
        "没有足够的同一跑者连续支撑步用于这一项对比。",
        why,
        "从同一侧面完整拍到双脚，核对连续交替的触地和离地标记后再分析。",
    )


def _length(v):
    return np.hypot(v[..., 0], v[..., 1])


def _events(run, n):
    rows = []
    events = run.get("events")
    if not isinstance(events, (tuple, list)):
        return rows
    for e in events:
        if not isinstance(e, dict):
            continue
        t, side, kind = (e.get(k) for k in ("frame", "side", "type"))
        if type(t) is int and 0 <= t < n and side in _SIDES and kind in _TYPES:
            rows.append((t, kind, _SIDES.index(side)))
    return sorted(rows)


def _continuous_bout(run, xy, hip, torso, hz):
    """Choose a single uninterrupted series. Do not pool across likely switches."""
    events = _events(run, len(xy))
    width = run.get("width")
    # Missing pelvis, a translated hip jump, or a sudden size change breaks a track.
    valid = np.isfinite(torso) & (torso >= 10)
    a, b = torso[:-1], torso[1:]
    broken = (
        ~valid[:-1]
        | ~valid[1:]
        | (_length(np.diff(hip, axis=0)) > 1.2 * np.maximum(a, b))
        | (np.maximum(a, b) > 1.55 * np.minimum(a, b))
    )
    segment = np.r_[0, np.cumsum(broken)]
    bouts = []
    current = []
    previous_gap = None
    for row, end in itertools.pairwise(events):
        start, kind, k = row
        stop, endkind, endside = end
        if kind != "contact":
            continue
        length = stop - start
        if (
            endkind != "off"
            or k != endside
            or length < 3
            or (hz and not 0.04 <= length / hz <= 0.35)
            or segment[start] != segment[stop]
        ):
            current = []
            continue
        scale = float(np.median(torso[start : stop + 1]))
        # Keep the whole pelvis inside the shot and reject a nearly frontal view.
        if (
            _finite(width, 20000)
            and width
            and (
                hip[start : stop + 1, 0].min() < 0.45 * scale
                or hip[start : stop + 1, 0].max() > width - 0.45 * scale
            )
        ):
            current = []
            continue
        if (
            _length(xy[start, 11] - xy[start, 12]) > 0.6 * scale
            or _length(xy[start, 5] - xy[start, 6]) > 0.85 * scale
        ):
            current = []
            continue
        # Support ankle moves backward relative to the pelvis, even under panning.
        ankle = xy[[start, stop], 15 + k] - hip[[start, stop]]
        dx = ankle[0, 0] - ankle[1, 0]
        if (
            not np.isfinite(ankle).all()
            or not 0.20 * scale <= abs(dx) <= 2.25 * scale
            or ankle[0, 1] < 0.82 * scale
        ):
            current = []
            continue
        # Reject side swaps or contact labels on a raised swing leg. A temporary
        # occlusion inside the support is allowed but never fills a missing angle.
        feet = xy[start:stop, 15:17, 1]
        lead = feet[:, k] >= feet[:, 1 - k] - 0.08 * scale
        if not lead[0] or lead.mean() < 0.65 or np.isfinite(xy[start:stop, 15 + k, 0]).mean() < 0.65:
            current = []
            continue
        direction = int(np.sign(dx))
        if current:
            prev = current[-1]
            gap = start - prev.start
            flight = start - prev.stop
            if (
                segment[prev.stop] != segment[start]
                or k == prev.side
                or prev.direction != direction
                or flight <= 0
                or flight > 3.5 * max(length, prev.stop - prev.start)
                or (hz and (not 0.12 <= gap / hz <= 0.65 or not 0.02 <= flight / hz <= 0.30))
                or (previous_gap and max(previous_gap, gap) > 1.75 * min(previous_gap, gap))
            ):
                current = []
            previous_gap = gap if current else None
        if not current:
            previous_gap = None
            current = []
            bouts.append(current)
        current.append(Step(start, stop, k, scale, direction))
    # Clipping at either end and missed events can produce very short or
    # overlong supports even if the metadata clock is unusable. Split instead
    # of joining across the questionable step.
    clean = []
    for bout in bouts:
        mid = median(x.stop - x.start for x in bout)
        block = []
        for step in bout:
            if not 0.60 * mid <= step.stop - step.start <= 1.65 * mid:
                block = []
                continue
            if not block:
                clean.append(block)
            block.append(step)
    return max(clean, key=len, default=[])


def _measure(step, angles, xy, hip, hz):
    a, b, k, s = step.start, step.stop, step.side, step.scale
    m = (a + b) // 2
    side = _NAMES[k]
    out = {}

    def angle(n, kind, idx, chain):
        v = angles[n].get(_SIDES[idx] + kind)
        if not _finite(v):
            return None
        bones = xy[n, [j + idx for j in chain]]
        lengths = _length(np.diff(bones, axis=0))
        if not ((lengths >= 0.18 * s) & (lengths <= 1.65 * s)).all():
            return None
        return v

    for topic, kind, chain, last in (
        ("knees", "Knee", [11, 13, 15], m),
        ("elbows", "Elbow", [5, 7, 9], b),
    ):
        series = [angle(n, kind, k, chain) for n in range(a, last + 1)]
        if None in series or any(abs(x - y) > 32 for x, y in itertools.pairwise(series)):
            continue
        first, final = series[0], series[-1]
        out[topic] = Reading(
            k, final - first, (a, last), f"{side}侧第{a + 1}→{last + 1}帧 {first:.1f}°→{final:.1f}°"
        )
    # At toe-off the opposite leg is in swing. Don't treat this as peak thigh lift.
    swing = angle(b, "Hip", 1 - k, [5, 11, 13])
    if swing is not None:
        out["hips"] = Reading(
            1 - k, swing, (b,), f"第{b + 1}帧{side}脚离地，{_NAMES[1 - k]}髋 {swing:.1f}°"
        )
    at_contact = angle(a, "Hip", 1 - k, [5, 11, 13])
    if at_contact is not None:
        out["hipContact"] = Reading(
            1 - k, at_contact, (a,), f"第{a + 1}帧{side}脚触地，{_NAMES[1 - k]}髋 {at_contact:.1f}°"
        )
    trunk = angles[a].get("trunk")
    if _finite(trunk, 90):
        out["trunk"] = Reading(k, trunk, (a,), f"第{a + 1}帧{side}脚触地 {trunk:.1f}°")
    if hz and hz >= 100:
        ms = 1000 * (b - a) / hz
        out["timing"] = Reading(k, ms, (a, b), f"{side}脚第{a + 1}→{b + 1}帧 {ms:.1f} 毫秒")

    # Confirm travel direction independently from visible toe/heel geometry.
    # Prefer a short local scale estimate to avoid overinterpreting a single frame.
    span = slice(a, m + 1)
    thigh = _length(xy[span, 11 + k] - xy[span, 13 + k])
    shin = _length(xy[span, 13 + k] - xy[span, 15 + k])
    good = (thigh > 0.35 * s) & (shin > 0.35 * s) & (thigh < 1.55 * s) & (shin < 1.55 * s)
    toe = (xy[a, 20 + k, 0] - xy[a, 24 + k, 0]) * step.direction
    same_view = abs(xy[a, 11, 0] - xy[a, 12, 0]) < 0.45 * s
    if good[0] and good.mean() >= 0.6 and 0.08 * s <= toe <= 0.7 * s and same_view:
        size = float(np.median((thigh + shin)[good]))
        delta = step.direction * (xy[a, 15 + k, 0] - hip[a, 0])
        ratio = 100 * delta / size
        out["foot"] = Reading(k, ratio, (a,), f"第{a + 1}帧{side}踝 {ratio:+.1f}%")
    return out


def _summary(topic, rows, context, allow):
    by_side = [[r for r in rows if r.side == s] for s in range(2)]
    groups = [g for g in by_side if len(g) >= 2]
    if not groups:
        return _entry(
            "同侧同一阶段的有效读数不足两步。",
            context + "所需关节点缺失、跳变或方向不清。",
            "用清楚的连续步次复拍，先检查足部和目标关节的跟踪。",
            count=len(rows),
        )
    title, unit, warning, focus = {
        "knees": (
            "触地至支撑中点膝内角变化",
            "°",
            "负值指膝内角减小。中点按支撑帧间隔取半，非最大屈膝时刻。",
            "核对{side}脚落地后的髋、膝、踝，比较从触地到支撑中点屈膝变化是否重复。",
        ),
        "elbows": (
            "同侧脚触地至离地肘内角变化",
            "°",
            "腕部遮挡会改变肘角，角度变化不等于摆臂幅度。",
            "回看{side}臂在同侧支撑期内的屈伸，分辨肘部开合和上臂前后摆动。",
        ),
        "hipContact": (
            "对侧脚触地时摆动腿髋内角",
            "°",
            "本机测肩髋膝夹角，不能直接套用文献中的大腿方位角。",
            "核对鞋底首次触地时的{side}侧大腿方向和肩髋连线，检查判帧变化是否影响比较。",
        ),
        "hips": (
            "对侧脚离地时摆动腿髋内角",
            "°",
            "髋角同时受肩髋连线影响，此处不取最高抬腿时刻。",
            "在对侧脚离地时对照{side}侧大腿前摆与躯干姿势，确认差异来自哪个环节。",
        ),
        "trunk": (
            "按支撑脚分组的触地躯干倾角",
            "°",
            "倾角只表示偏离画面竖直的大小，不含前后方向。",
            "先找竖直参照物检查机位，再核对{side}脚触地时肩髋连线是否重复偏移。",
        ),
        "timing": (
            "局部支撑时间",
            " 毫秒",
            "只统计连续有效支撑，可能与全片汇总不同。画面接触时刻有误差。",
            "逐帧检查{side}脚首次触地和首次完全离地，确认不同步次的时间差是否仍在。",
        ),
        "foot": (
            "触地踝相对髋中点的水平偏移占投影腿长比例",
            "%",
            "向跑进方向为正。此项不能代表重心距离或制动力。",
            "沿双髋中点画竖线，核对{side}踝在触地前后相对竖线的位置，并检查触地判帧。",
        ),
    }[topic]
    representatives = []
    stats = []
    for group in groups:
        med = median(r.value for r in group)
        rep = min(group, key=lambda r: round(abs(r.value - med), 6))
        representatives.append(rep)
        formatted = f"{med:+.1f}" if topic in ("knees", "elbows", "foot") else f"{med:.1f}"
        stats.append(f"{_NAMES[rep.side]}侧{len(group)}步 {formatted}{unit}")
    if len(groups) == 1:
        representatives = [groups[0][0], groups[0][-1]]
        context += "仅一侧有重复读数，不能比较左右。"
    # Prioritize repeatability on the side with greater within-side spread.
    varied = max(groups, key=lambda g: max(x.value for x in g) - min(x.value for x in g))
    fact = (
        f"{title}中位数，" + "，".join(stats) + "。" + "，".join(r.trace for r in representatives) + "。"
    )
    frames = [i for r in representatives for i in r.frames]
    return _entry(
        fact,
        context + warning,
        focus.format(side=_NAMES[varied[0].side]),
        frames,
        reliable=allow,
        count=sum(map(len, groups)),
    )


def extract(run: dict, *, include_contact: bool = False) -> dict:
    """Build six bounded evidence items without mutating the stored analysis.

    reliable means repeat observations in one usable segment, not that a
    technique flaw has been proven. Display frame numbers start at one.
    """

    topics = (*_TOPICS, "hipContact") if include_contact else _TOPICS

    def none(reason):
        return {k: _empty(reason) for k in topics}

    try:
        f = np.asarray(run.get("frames", []), dtype=float)
    except (ValueError, TypeError, OverflowError):
        return none("关键点格式无效。")
    angles = run.get("angles")
    if (
        f.ndim != 3
        or f.shape[1:] != (26, 3)
        or len(f) < 4
        or not isinstance(angles, (list, tuple))
        or len(angles) != len(f)
        or not all(isinstance(a, dict) for a in angles)
    ):
        return none("缺少完整的关键点与角度序列。")
    ok = (f[:, :, 2] >= 0.30) & np.isfinite(f).all(axis=2)
    for axis, name in enumerate(("width", "height")):
        size = run.get(name)
        if _finite(size, 20000) and size > 0:
            ok &= (f[:, :, axis] >= 0) & (f[:, :, axis] < size)
    xy = np.where(ok[:, :, None], f[:, :, :2], np.nan)
    hip = xy[:, 11:13].mean(axis=1)
    torso = _length(hip - xy[:, 5:7].mean(axis=1))
    demo = bool(run.get("demo"))
    rate = run.get("sampleFps")
    hz = rate if run.get("timing") is True and not demo and _finite(rate, 1000) and rate >= 1 else None
    seq = _continuous_bout(run, xy, hip, torso, hz)
    if len(seq) < 3:
        return none("同一轨迹中未找到至少三步连续交替、可核对的支撑。请检查遮挡、边缘截断或人物切换。")
    data = [_measure(step, angles, xy, hip, hz) for step in seq]
    summary = run.get("summary")
    quality = summary.get("quality") if isinstance(summary, dict) else None
    low = _finite(quality, 100) and quality < 50
    context = "全片覆盖偏低，仅看局部并确认是同一跑者。" if low else ""
    if demo:
        context = "翻拍样片仅演示，不能判断实际技术。"
    context += "事件为自动候选。" if run.get("autoEvents", True) else "请核对事件位置。"
    result = {k: _summary(k, [d[k] for d in data if k in d], context, not demo) for k in topics}
    if hz is None or hz < 100:
        why = (
            "未确认真实采样率，不能换算实际时长。"
            if hz is None
            else "本工具仅在至少 100 fps 下估算支撑时长。"
        )
        item = seq[0]
        result["timing"] = _entry(
            f"局部有{len(seq)}组连续支撑候选，首组为{_NAMES[item.side]}脚第{item.start + 1}至{item.stop + 1}帧。",
            context + why,
            "确认原始文件真实采样率与逐帧关系，并核对触地、离地标记。",
            (item.start, item.stop),
        )
    return result
