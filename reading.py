"""Local text reader and search. Only indexed IDs can address source files."""

from html import escape

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse

import corpus

router = APIRouter()


@router.get("/api/library")
def library():
    return corpus.catalog()


@router.get("/api/library/search")
def search(
    q: str = Query(min_length=1, max_length=160),
    kind: str = Query(default="all", pattern="^(all|books|papers)$"),
):
    return corpus.search(q, kind)


def lookup(did):
    if doc := corpus.index().documents.get(did):
        return doc
    raise HTTPException(404, "找不到这份本地资料。")


@router.get("/api/library/{did}/file")
def download(did: str):
    doc = lookup(did)
    path = doc["local"]
    if not path.is_file() or path.is_symlink():
        raise HTTPException(404, "资料原件不存在。")
    return FileResponse(path, media_type="application/octet-stream", filename=path.name)


@router.get("/library/{did}", response_class=HTMLResponse)
def reader(did: str):
    d = lookup(did)
    meta = {k: escape(str(d[k])) for k in ("title", "authors", "year", "url", "scope", "license")}
    parts = []
    section = None
    for i, c in enumerate(d["chunks"]):
        if section != c["section"]:
            section = c["section"]
            parts.append("<h2>" + escape(section) + "</h2>")
        parts.append(
            f'<p id="p{i}"><a href="#p{i}">` {i + 1} · {escape(section)}</a>{escape(c["text"])}</p>'
        )
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
    <title>{meta["title"]} · SprintAI</title>
    <style>
    body{{margin:0 auto;padding:0 22px 24vh;max-width:780px;color:#1e2630;font:16px/1.75 -apple-system,sans-serif;overflow-wrap:anywhere}}
    nav{{position:sticky;top:0;display:flex;align-items:center;gap:14px;padding:16px 0;background:white;border-bottom:1px solid #eee;font-size:13px}}
    nav b{{margin-right:auto}} a{{text-decoration:none;color:#2363a7}} a:hover{{text-decoration:underline}}
    h1{{font-size:clamp(22px,3vw,32px);line-height:1.28;margin-top:34px}} div{{color:#647184;font-size:14px}}
    h2{{font-size:20px;margin:38px 0 10px}} p{{font:18px/1.75 Georgia,serif;margin:0 -12px 12px;padding:14px;scroll-margin-top:90px}}
    p a{{display:block;font:500 12px/1.6 -apple-system,sans-serif;color:#7d7069;margin-bottom:8px}} p:target{{background:#fff1e7;box-shadow:inset 3px 0 #fa5226;border-radius:4px}}
    </style><nav><b>SprintAI · 本地原文</b><a href="/api/library/{did}/file" download>保存原件</a><a href="{meta["url"]}" rel="noreferrer" target="_blank">出版来源 ↗</a><a href="#top">顶部</a></nav>
    <main id="top"><h1>{meta["title"]}</h1><div>{meta["authors"]} · {meta["year"]}<br>
    {meta["scope"]} · {meta["license"]} · 共 {len(d["chunks"])} 段。此处为提取的正文，图表和公式请核对原件。段号由 SprintAI 编排。</div>
    {"".join(parts)}</main></html>"""
