"""Local video normalization and skeleton export. Frame indices stay zero-based."""

import json
import subprocess
from fractions import Fraction

import cv2


def metadata(path, *, allow_estimate=True):
    """Return stream rate, duration and frame count, or None for an unknown exact count."""
    try:
        info = json.loads(
            subprocess.check_output(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-protocol_whitelist",
                    "file",
                    "-format_whitelist",
                    "mov,matroska,webm,avi",
                    "-select_streams",
                    "v:0",
                    "-show_streams",
                    "-show_format",
                    "-of",
                    "json",
                    str(path),
                ],
                stderr=subprocess.DEVNULL,
                timeout=25,
            )
        )
        stream = info["streams"][0]
        avg = stream.get("avg_frame_rate")
        # ffprobe uses 0/0 for unknown average rates, notably in WebM.
        rate = Fraction(avg) if avg and avg not in ("0/0", "N/A") else Fraction(0)
        if rate <= 0:
            rate = Fraction(stream["r_frame_rate"])
        duration = float(stream.get("duration") or info["format"]["duration"])
        count = stream.get("nb_frames")
        declared = int(count) if count and count != "N/A" else None
        count = declared or round(duration * float(rate))
        w, h = int(stream["width"]), int(stream["height"])
    except (
        KeyError,
        IndexError,
        TypeError,
        ValueError,
        ArithmeticError,
        subprocess.SubprocessError,
    ) as exc:
        raise ValueError("读不到有效视频。请使用本地 MP4、MOV、WebM 或 AVI 文件。") from exc
    if (
        not 1 <= rate <= 241
        or count < 3
        or not 0 < duration <= 60.05
        or count > 3600
        or max(w, h) > 8192
    ):
        raise ValueError("请选用 1–240 fps 的视频片段，最长 60 秒、最多 3600 帧，至少 3 帧。")
    return rate.limit_denominator(100000), duration, count if allow_estimate else (declared or None)


def prepare(path, folder):
    # A duration-based estimate is useful for input limits but may be wrong
    # for variable-rate video and containers whose audio outlasts the picture.
    rate, _, declared = metadata(path, allow_estimate=False)
    out = folder / "video.mp4"
    scale = "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
    # One decoded frame -> one output frame, even for slow-motion containers.
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-xerror",
        "-y",
        "-loglevel",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,matroska,webm,avi",
        "-i",
        str(path),
        "-map",
        "0:v:0",
        "-map_metadata",
        "-1",
        "-an",
        "-vf",
        f"{scale},settb={rate.denominator}/{rate.numerator},setpts=N",
        "-enc_time_base",
        f"{rate.denominator}:{rate.numerator}",
        "-fps_mode",
        "passthrough",
        "-frames:v",
        "3601",
        "-c:v",
        "libx264",
        "-threads",
        "4",
        "-preset",
        "veryfast",
        "-crf",
        "17",
        "-g",
        str(max(8, min(36, round(float(rate))))),
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(out),
    ]
    try:
        subprocess.run(cmd, check=True, timeout=180, stderr=subprocess.PIPE)
    except subprocess.SubprocessError as exc:
        raise ValueError("视频转码失败。请尝试将片段导出为常规 H.264 MP4。") from exc
    newrate, _, frames = metadata(out, allow_estimate=False)
    if frames is None or (declared is not None and frames != declared):
        raise ValueError("转码前后帧数不一致或无法确认，请检查原片是否完整后重新导入。")
    return float(newrate), frames


def preview(folder, index):
    video = cv2.VideoCapture(str(folder / "video.mp4"))
    try:
        video.set(cv2.CAP_PROP_POS_FRAMES, index)
        ok, frame = video.read()
        if not ok:
            raise ValueError("无法读取视频画面。")
        h, w = frame.shape[:2]
        cv2.imwrite(str(folder / "cover.jpg"), cv2.resize(frame, (360, round(h * 360 / w))))
        return w, h
    finally:
        video.release()


GROUPS = [
    ([(5, 7), (7, 9), (11, 13), (13, 15), (15, 24), (15, 20), (24, 20)], (45, 96, 255)),
    ([(6, 8), (8, 10), (12, 14), (14, 16), (16, 25), (16, 21), (25, 21)], (255, 156, 36)),
    ([(5, 6), (5, 11), (6, 12), (11, 12), (5, 0), (6, 0)], (255, 255, 255)),
]


def render(folder, d, plain=False):
    target = folder / ("motion.mp4" if plain else "skeleton.mp4")
    if target.is_file():
        return target
    tmp = folder / "rendering.mp4"
    v = cv2.VideoCapture(str(folder / "video.mp4"))
    w, h = d["width"], d["height"]
    sw = max(2, round(max(w, h) / 320))
    command = [
        "ffmpeg",
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{w}x{h}",
        "-r",
        str(d["fps"]),
        "-i",
        "pipe:0",
        "-an",
        "-vcodec",
        "libx264",
        "-threads",
        "4",
        "-crf",
        "18",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(tmp),
    ]
    try:
        with subprocess.Popen(command, stdin=subprocess.PIPE) as proc:
            for pts in d["frames"]:
                ok, img = v.read()
                if not ok:
                    raise ValueError("无法解码完整视频。")
                if plain:
                    img[:] = (42, 30, 20)
                for pairs, color in GROUPS:
                    for a, b in pairs:
                        if min(pts[a][2], pts[b][2]) < 0.30:
                            continue
                        x, y = [tuple(int(round(v)) for v in pts[i][:2]) for i in (a, b)]
                        cv2.line(img, x, y, (33, 32, 30), sw + 2, cv2.LINE_AA)
                        cv2.line(img, x, y, color, sw, cv2.LINE_AA)
                for x, y, conf in pts[5:17]:
                    if conf >= 0.30:
                        cv2.circle(img, (round(x), round(y)), sw, (24, 30, 40), -1, cv2.LINE_AA)
                        cv2.circle(img, (round(x), round(y)), sw - 1, (255, 255, 255), -1, cv2.LINE_AA)
                proc.stdin.write(img.tobytes())
            proc.stdin.close()
            if proc.wait(timeout=90) != 0:
                raise ValueError("视频编码失败。")
        tmp.replace(target)
        return target
    finally:
        v.release()
        tmp.unlink(missing_ok=True)
