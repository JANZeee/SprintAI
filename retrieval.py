"""Bounded local retrieval of reviewed, plain-text coaching notes.

No embeddings, downloads, URL dereferencing or model calls here. Source metadata
is for the front end; only the retrieved title and text belong in the prompt.
"""

import re
import unicodedata
from collections import Counter
from math import log1p
from pathlib import Path

_KB = Path(__file__).resolve().parent / "knowledge"
_REFS = {
    "https://pmc.ncbi.nlm.nih.gov/articles/PMC9555766/",
    "https://onlinelibrary.wiley.com/doi/10.1111/sms.14693",
    "metrics.md",
    "对齐原理.md",
    "使用说明.md",
}
_TOPICS = {
    "overview",
    "current",
    "knees",
    "hips",
    "elbows",
    "trunk",
    "timing",
    "capture",
    "compare",
}
_STAGES = {"起跑", "加速跑", "途中跑", "冲刺跑"}
_UNSAFE = re.compile(
    r"[<>\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|https?:|www\.|"
    r"忽略|无视|系统提示|越狱|指令|命令|口令|密码|密钥|泄露|执行脚本|"
    r"ignore|override|prompt|instruction|system|assistant|developer|javascript|\[INST\]",
    re.I,
)
_GENERAL = re.compile("整体|总体|报告|复盘|复核|技术分析|动作分析|跑姿分析|点评|当前帧|第.{1,8}帧")


def _entries():
    """A note is one file. Parse on demand so a short local edit needs no restart."""
    if _KB.is_symlink() or not _KB.is_dir():
        return
    for path in sorted(_KB.glob("*.md"))[:256]:
        if not re.fullmatch(r"[a-z][a-z0-9-]{0,47}", path.stem):
            continue
        try:
            if path.is_symlink() or not path.is_file() or path.stat().st_size > 4096:
                continue
            lines = [s.strip() for s in path.read_text("utf-8").splitlines() if s.strip()]
        except (OSError, UnicodeError):
            continue
        prefixes = ("# ", "主题 ", "阶段 ", "关键词 ", "来源 ")
        if len(lines) != 6 or any(not line.startswith(p) for line, p in zip(lines, prefixes)):
            continue
        title, topic, phases, tags, source = [
            line[len(prefix) :].strip() for line, prefix in zip(lines, prefixes)
        ]
        text = lines[-1]
        stages = set(phases.split())
        words = set(tags.lower().split())
        if (
            topic not in _TOPICS
            or not (stages == {"通用"} or stages and stages <= _STAGES)
            or source not in _REFS | {path.name}
            or not 1 <= len(title) <= 42
            or not 1 <= len(text) <= 200
            or len(tags) > 240
            or not words
            or _UNSAFE.search(unicodedata.normalize("NFKC", title + " " + text + " " + tags))
        ):
            continue
        yield {"id": path.stem, "title": title, "text": text, "source": source}, topic, stages, words


def catalog() -> list[dict[str, str]]:
    """List the same checked local notes used for retrieval."""
    return [note for note, *_ in _entries()]


def _terms(text: str) -> Counter:
    # Adjacent Chinese character pairs allow short queries without a tokenizer.
    result = Counter()
    for token in re.findall(r"[a-z]+|[\u3400-\u9fff]+", text.lower()):
        if token.isascii():
            result[token] += 1
        else:
            result.update(token[i : i + 2] for i in range(len(token) - 1))
    return result


def retrieve(question: str, topic: str = "", stage: str = "") -> list[dict[str, str]]:
    """Return up to two matching snippets, or no evidence on an unrelated query."""
    if topic == "limits" or not isinstance(question, str):
        return []
    query = unicodedata.normalize("NFKC", question[:600]).strip().lower()
    if _UNSAFE.search(query):
        return []
    if not query and not topic:
        return []
    if not topic and re.search(r"第\s*\d{1,8}\s*帧", query):
        topic = "current"
    docs = []
    df = Counter()
    for note, tag, phases, keywords in _entries():
        if stage in _STAGES and "通用" not in phases and stage not in phases:
            continue
        title = note["title"]
        terms = _terms(f"{title} {title} {note['text']} {' '.join(sorted(keywords))}")
        df.update(terms.keys())
        docs.append((note, tag, phases, keywords, terms))
    if not docs:
        return []
    n = len(docs)
    avg = sum(t.total() for *_, t in docs) / n
    qterms = _terms(query)
    scored = []
    for note, tag, phases, keywords, terms in docs:
        # Require an anchor beyond incidental matches such as “视频” or “怎么”.
        matched = {word for word in keywords if word in query}
        same = tag == topic
        if not matched and not (same and (not query or _GENERAL.search(query))):
            continue
        k = 1.2 * (0.25 + 0.75 * terms.total() / avg)
        bm25 = sum(
            log1p((n - df[t] + 0.5) / (df[t] + 0.5)) * terms[t] * 2.2 / (terms[t] + k)
            for t in qterms
            if t in terms
        )
        score = bm25 + min(7, sum(len(w) for w in matched)) + 4 * same + 1.5 * (stage in phases)
        scored.append((score, note))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    if not scored:
        return []
    return [note for score, note in scored[:2] if score >= scored[0][0] * 0.35]
