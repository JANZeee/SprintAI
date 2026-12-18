"""Local, quantized multilingual E5. Build once with python semantic.py."""

import hashlib
import json
import os
import threading
from functools import lru_cache
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / "models/e5"
LIB = ROOT / "library"
FAMILIES = ("papers", "books", "sprint", "training", "coaching")
LOCK = threading.Lock()
VERSION = "e5-small-761b726-480-v1"


@lru_cache(maxsize=1)
def _encoder():
    import onnxruntime as ort
    from tokenizers import Tokenizer

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    opts.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(MODEL / "model_quantized.onnx"), sess_options=opts, providers=["CPUExecutionProvider"]
    )
    tokenizer = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=480)
    tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
    return session, tokenizer


def encode(strings):
    with LOCK:
        session, tokenizer = _encoder()
        tokens = tokenizer.encode_batch(strings)
        ids = np.array([t.ids for t in tokens], dtype=np.int64)
        mask = np.array([t.attention_mask for t in tokens], dtype=np.int64)
        data = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
        hidden = session.run(None, {x.name: data[x.name] for x in session.get_inputs()})[0]
        pooled = (hidden * mask[..., None].astype(np.float32)).sum(axis=1)
        return pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-9)


@lru_cache(maxsize=64)
def query(text):
    return encode(["query: " + text])[0]


def cache(doc):
    texts = ["passage: " + s["section"] + " — " + s["text"] for s in doc["chunks"]]
    key = hashlib.sha256((VERSION + json.dumps(texts, ensure_ascii=False)).encode()).hexdigest()[:24]
    return LIB / "vectors" / (key + ".npy"), texts


def vectors(doc):
    path, texts = cache(doc)
    if path.is_file():
        try:
            values = np.load(path, allow_pickle=False)
            if values.shape == (len(texts), 384) and np.isfinite(values).all():
                return values
        except (OSError, ValueError, EOFError):
            pass
    return None


def build(doc):
    path, texts = cache(doc)
    if vectors(doc) is not None:
        return
    path.parent.mkdir(exist_ok=True)
    rows = np.empty((len(texts), 384), dtype=np.float32)
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    for k in range(0, len(order), 6):
        sel = order[k : k + 6]
        rows[sel] = encode([texts[i] for i in sel])
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    with tmp.open("wb") as handle:
        np.save(handle, rows, allow_pickle=False)
    tmp.replace(path)
    print(doc["id"], rows.shape, flush=True)


if __name__ == "__main__":
    for family in FAMILIES:
        index = LIB / family / "index.json"
        if index.is_file():
            for doc in json.loads(index.read_text("utf-8")):
                build(doc)
