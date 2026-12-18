"""Install verified ONNX files from the upstream releases listed in models/README.md."""

from __future__ import annotations

import argparse
import hashlib
import shutil
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1] / "models"
OPENMMLAB = "https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/onnx_sdk/"
E5 = "https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/"


@dataclass(frozen=True)
class File:
    name: str
    url: str
    digest: str
    archive_digest: str = ""


FILES = (
    File(
        "det.onnx",
        OPENMMLAB + "yolox_tiny_8xb8-300e_humanart-6f3252f9.zip",
        "ceb11c07298f95c50d7c5abeb906d03340c85f23aa79e3e66966e7fb6c307250",
        "36e09ca555916253fa1b5d51bec01e48e98e1f0af966c51ce3e844d8c8fc4cfc",
    ),
    File(
        "pose.onnx",
        OPENMMLAB + "rtmpose-m_simcc-body7_pt-body7-halpe26_700e-256x192-4d3e73dd_20230605.zip",
        "26f3a19e61304a600dfb82d1001d41d24343b89fc70a33ffc84657e0b0bf2ecf",
        "55b81170e236040b59fc792ad0a8315301ac4c079a3bdb1095d838aad3088d18",
    ),
    File(
        "e5/tokenizer.json",
        E5 + "tokenizer.json",
        "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
    ),
    File(
        "e5/model_quantized.onnx",
        E5 + "onnx/model_quantized.onnx",
        "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
    ),
)


def matches(path: Path, expected: str) -> bool:
    if not path.is_file():
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == expected


def install(item: File, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as directory:
        download = Path(directory) / "download"
        with urlopen(item.url, timeout=90) as response, download.open("wb") as dest:
            shutil.copyfileobj(response, dest, 1024 * 1024)
        payload = download
        if item.archive_digest:
            if not matches(download, item.archive_digest):
                raise ValueError("发布包 SHA-256 不符")
            payload = Path(directory) / "model"
            with zipfile.ZipFile(download) as archive:
                names = [n for n in archive.namelist() if Path(n).name == "end2end.onnx"]
                if len(names) != 1:
                    raise ValueError("发布包缺少唯一的 end2end.onnx")
                with archive.open(names[0]) as src, payload.open("wb") as dst:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
        if not matches(payload, item.digest):
            raise ValueError("模型 SHA-256 不符")
        payload.replace(target)


def main() -> int:
    parser = argparse.ArgumentParser(description="准备 SprintAI 动捕与语义检索模型")
    parser.add_argument("--only", choices=("all", "pose", "e5"), default="all", help="只处理指定模型组")
    parser.add_argument("--check", action="store_true", help="离线核验文件，缺失或不匹配时返回非零状态")
    args = parser.parse_args()
    failed = False
    for item in FILES:
        family = "e5" if item.name.startswith("e5/") else "pose"
        if args.only not in ("all", family):
            continue
        target = ROOT / item.name
        try:
            if not matches(target, item.digest):
                if args.check:
                    raise ValueError("文件缺失或 SHA-256 不符")
                print(f"正在下载 {item.name}", flush=True)
                install(item, target)
            print(f"已核验 {item.name}")
        except (OSError, ValueError, zipfile.BadZipFile) as exc:
            print(f"{item.name} 失败，{exc}")
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
