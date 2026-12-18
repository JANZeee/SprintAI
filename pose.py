"""Local top-down human pose inference. Returns original decoded frame coordinates."""

from functools import lru_cache
from pathlib import Path
from typing import Callable

import cv2
import numpy as np
import onnxruntime as ort

_MODELS = Path(__file__).resolve().parent / "models"
_MEAN = np.array([123.675, 116.28, 103.53], np.float32)
_STD = np.array([58.395, 57.12, 57.375], np.float32)


def ready() -> bool:
    return all(
        (_MODELS / name).is_file() and (_MODELS / name).stat().st_size == size
        for name, size in [("det.onnx", 20283006), ("pose.onnx", 55685444)]
    )


@lru_cache(maxsize=2)
def _session(name):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    opts.inter_op_num_threads = 1
    opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return ort.InferenceSession(str(_MODELS / name), opts, providers=["CPUExecutionProvider"])


def _runner(frame, detector, previous):
    """YOLOX HumanArt has embedded decoding and NMS; BGR, no normalization."""
    h, w = frame.shape[:2]
    scale = 416.0 / max(w, h)
    tensor = np.full((416, 416, 3), 114, np.float32)
    rh, rw = max(1, round(h * scale)), max(1, round(w * scale))
    tensor[:rh, :rw] = cv2.resize(frame, (rw, rh))
    dets = detector.run(["dets"], {"input": tensor.transpose(2, 0, 1)[None]})[0][0]
    dets = dets[dets[:, 4] >= 0.35]
    if not len(dets):
        return None
    boxes = np.clip(dets[:, :4] / scale, 0, [w, h, w, h])
    sizes = boxes[:, 2:] - boxes[:, :2]
    centers = (boxes[:, 2:] + boxes[:, :2]) / 2
    # Prioritize the foreground athlete, with a continuity bonus through crossings.
    rank = np.maximum(sizes[:, 1], 0) * dets[:, 4]
    if previous is not None:
        last_h = previous[3] - previous[1]
        last_c = (previous[:2] + previous[2:]) / 2
        dist = np.linalg.norm(centers - last_c, axis=1) / last_h
        match = np.abs(sizes[:, 1] / last_h - 1) < 0.4
        rank *= 1 + match * np.maximum(0, 1 - dist * 2) * 0.8
        rank[sizes[:, 1] < last_h * 0.54] = 0
    rank[(sizes[:, 0] < 8) | (sizes[:, 1] < max(32, h * 0.12))] = 0
    return boxes[rank.argmax()] if rank.max() > 0 else None


def _estimate(frame, box, model):
    """Crop the detected athlete and invert the 2× SimCC quantization in pixels."""
    h, w = frame.shape[:2]
    cx, cy = (box[:2] + box[2:]) / 2
    bw, bh = box[2:] - box[:2]
    step = 1.25 * max(bw / 192, bh / 256)
    x0, y0 = cx - 96 * step, cy - 128 * step
    affine = np.array([[step, 0, x0], [0, step, y0]])
    patch = cv2.warpAffine(frame, affine, (192, 256), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
    rgb = (patch[:, :, ::-1].astype(np.float32) - _MEAN) / _STD
    sx, sy = model.run(["simcc_x", "simcc_y"], {"input": rgb.transpose(2, 0, 1)[None]})
    x = x0 + sx[0].argmax(axis=1) * step / 2
    y = y0 + sy[0].argmax(axis=1) * step / 2
    scores = np.clip((sx[0].max(axis=1) + sy[0].max(axis=1)) / 2, 0, 1)
    points = np.column_stack((x, y, scores))
    points[(x < 0) | (x >= w) | (y < 0) | (y >= h) | ~np.isfinite(points).all(axis=1)] = 0
    return points


def _stabilize(points):
    """Use relative trajectories to veto abrupt label swaps in a side view."""
    base = points[:, 18, :2] - points[:, 19, :2]
    size = np.linalg.norm(base, axis=1)
    valid = np.min(points[:, 18:20, 2], axis=1) >= 0.3
    if not valid.any():
        return
    size[~valid] = np.median(size[valid])
    size = np.maximum(10, size)
    # Exclude anatomically unlikely jumps across feet before tracking. A single
    # occluded toe can otherwise reverse the sign of the entire limb track.
    for parent, child, limit in [(15, 20, 0.66), (15, 22, 0.66), (15, 24, 0.38), (7, 9, 0.9)]:
        for side in (0, 1):
            p = points[:, parent + side]
            q = points[:, child + side]
            bad = np.linalg.norm(p[:, :2] - q[:, :2], axis=1) > size * limit
            q[bad, 2] = np.minimum(q[bad, 2], 0.2)

    for left, weight in [([13, 15, 20, 22, 24], [1.4, 1, 0.25, 0.1, 0.25]), ([7, 9], [1, 0.75])]:
        right = [i + 1 for i in left]
        # Crossings can merge a pair into the same detection. Mask that pair
        # for voting, so it cannot induce swaps elsewhere on the limb.
        sep = (points[:, left, :2] - points[:, right, :2]) / size[:, None, None]
        confidence = np.minimum(points[:, left, 2], points[:, right, 2])
        distance = np.linalg.norm(sep, axis=2)
        usable = (confidence >= 0.3) & (distance > 0.08)
        vectors = (sep * (weight * confidence * usable)[..., None]).reshape(len(points), -1)
        strength = np.linalg.norm(vectors, axis=1)
        ix = np.flatnonzero(strength > 0.11)
        for span in np.split(ix, np.where(np.diff(ix) > 3)[0] + 1):
            if len(span) < 2:
                continue
            dot = (vectors[span[1:]] * vectors[span[:-1]]).sum(axis=1)
            flip = np.r_[False, np.cumsum(dot < 0) % 2 == 1]
            # An entire run of sign-consistent samples has two mirror solutions.
            # Follow the model's confidence-weighted majority side assignment.
            votes = np.minimum(1, strength[span])
            if votes[flip].sum() > votes[~flip].sum():
                flip = ~flip
            # Carry the orientation across frames with merged joints.
            loc = np.arange(span[0], span[-1] + 1)
            swapped = loc[flip[np.searchsorted(span, loc, side="right") - 1]]
            points[np.ix_(swapped, left + right)] = points[np.ix_(swapped, right + left)]

    # Where a detector assigns both limbs to a single image position, check
    # against flanking distinct measurements. Downgrade implausible branches
    # only; do not invent coordinates for occluded limbs.
    rel = (points[:, :, :2] - points[:, 19:20, :2]) / size[:, None, None]
    t = np.arange(len(points))
    for j in [7, 9, 13, 15, 20, 22, 24]:
        separation = np.linalg.norm(rel[:, j] - rel[:, j + 1], axis=1)
        known = (separation > 0.13) & (points[:, j : j + 2, 2].min(axis=1) >= 0.3)
        ix = t[known]
        if not len(ix):
            continue
        nearest = np.minimum(
            np.abs(t - ix[np.maximum(0, ix.searchsorted(t) - 1)]),
            np.abs(t - ix[np.minimum(len(ix) - 1, ix.searchsorted(t))]),
        )
        for side in (j, j + 1):
            estimate = np.stack([np.interp(t, ix, rel[ix, side, k]) for k in (0, 1)], axis=1)
            bad = (~known) & (nearest <= 5) & (np.linalg.norm(rel[:, side] - estimate, axis=1) > 0.45)
            points[bad, side, 2] = np.minimum(points[bad, side, 2], 0.2)

    # A very short projected shank during side-on running typically signals
    # that the ankle snapped to the knee in a partially occluded frame.
    for j in (15, 16):
        collapsed = np.linalg.norm(rel[:, j] - rel[:, j - 2], axis=1) < 0.22
        points[collapsed, j, 2] = np.minimum(points[collapsed, j, 2], 0.2)

    # Reject single-frame spikes only when bracketed by two reliable observations.
    jump = np.linalg.norm(np.diff(rel, axis=0), axis=2)
    bad = (
        (jump[1:] > 0.55)
        & (jump[:-1] > 0.55)
        & (np.linalg.norm(rel[2:] - rel[:-2], axis=2) < 0.45)
        & (points[:-2, :, 2] >= 0.3)
        & (points[2:, :, 2] >= 0.3)
    )
    points[1:-1, :, 2][bad] = np.minimum(points[1:-1, :, 2][bad], 0.2)


def analyze(video_path: str, progress: Callable[[float], None]) -> dict:
    """One primary athlete per frame. No synthetic filling of missing keypoints."""
    if not ready():
        raise RuntimeError("缺少动捕模型，请检查 models 目录中的两个 ONNX 文件。")
    progress(0.0)
    detector, model = _session("det.onnx"), _session("pose.onnx")
    video = cv2.VideoCapture(str(video_path))
    frames = []
    previous, misses = None, 0
    try:
        n = max(int(video.get(cv2.CAP_PROP_FRAME_COUNT)), 1)
        while True:
            ok, frame = video.read()
            if not ok:
                break
            box = _runner(frame, detector, previous)
            if box is not None:
                previous, misses = box, 0
            else:
                misses += 1
                if misses > 2:
                    previous = None
            points = np.zeros((26, 3))
            if previous is not None:
                points = _estimate(frame, previous, model)
                if np.count_nonzero(points[5:17, 2] >= 0.3) < 4:
                    points[:] = 0
            frames.append(points)
            progress(min(0.99, len(frames) / n))
    finally:
        video.release()
    if not frames:
        raise ValueError("未能读取视频帧，请检查源文件格式。")
    result = np.stack(frames)
    _stabilize(result)
    result[:, :, :2] = np.round(result[:, :, :2], 2)
    result[:, :, 2] = np.round(result[:, :, 2], 3)
    progress(1.0)
    return {"frames": result.tolist(), "model": "RTMPose-M · HALPE26"}
