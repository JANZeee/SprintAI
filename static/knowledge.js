"use strict";
function localText(id, chunk) {
  return `/library/${encodeURIComponent(id)}${Number.isInteger(chunk) ? "#p" + chunk : ""}`;
}
function edition(n) {
  return `${n.kind === "books" ? "书籍" : "论文"} · ${esc(n.scope)} · ${esc(n.year)}`;
}
function reference(n, position) {
  if (n.docId) {
    const hint = guidance.note(n);
    const full = n.id?.startsWith(n.docId + "-p");
    return `<article class="kb-entry kb-work">
      <small>${Number.isInteger(position) ? "[" + (position + 1) + "] " : ""}${edition(n)}</small>
      <strong>${esc(n.title)}</strong>
      ${hint ? `<div class="kb-plain">${esc(hint.takeaway)}<br><strong>回看方法</strong>　${esc(hint.check)}</div><details><summary>查看笔记</summary>` : ""}
      <p class="${full ? "kb-original" : ""}">${esc(full && n.text.length > 430 ? n.text.slice(0, 430) + "…" : n.text)}</p>
      ${hint ? "</details>" : ""}<div class="kb-biblio">${esc(n.document)} · ${esc(n.section)}</div>
      <div class="kb-links"><a target="_blank" rel="noreferrer" href="${localText(n.docId, n.chunk)}">${icon("book-open")} 本地原文 · 第 ${n.chunk + 1} 段</a>
      ${n.source?.startsWith("https://") ? `<a href="${esc(n.source)}" target="_blank" rel="noreferrer">出版来源 ${icon("external-link")}</a>` : ""}</div>
    </article>`;
  }

  const names = {
    "metrics.md": "本机 · 侧面跑姿测量口径",
    "使用说明.md": "本机 · SprintAI 使用说明",
    "对齐原理.md": "本机 · 双视频对齐和骨架重叠",
    "https://pmc.ncbi.nlm.nih.gov/articles/PMC9555766/": "研究原文 · 短跑加速阶段协调性",
    "https://onlinelibrary.wiley.com/doi/10.1111/sms.14693": "研究原文 · 运动事件判帧误差",
  };
  const name = esc(names[n.source] || "本地笔记 · " + n.source);
  return `<article class="kb-entry"><strong>${esc(n.title)}</strong><p>${esc(n.text)}</p><small>${n.source?.startsWith("https://") && names[n.source] ? `<a href="${esc(n.source)}" target="_blank" rel="noopener noreferrer">${name} ${icon("external-link")}</a>` : name}</small></article>`;
}
function sources(m) {
  if (!m.sources) return "";
  if (!m.sources.length) return '<p class="kb-none">本次没有适用的本地资料</p>';
  return `<details class="kb-sources"><summary>${icon("book-open")}${m.retrieved ? `引用 ${m.sources.length} / 检索 ${m.retrieved} 条资料` : `本次检索 · ${m.sources.length} 条资料`} ${icon("chevron-down")}</summary>${m.sources.map(reference).join("")}</details>`;
}
function frameLinks(m) {
  return (m.frames || [])
    .map((i) => `<button class="cite" data-go="${i}">第 ${i + 1} 帧 ${icon("arrow-up-right")}</button>`)
    .join("");
}
function workCard(w) {
  const authors = String(w.authors);
  return `<article class="shelf-item">
 <div>${edition(w)}<span>${esc(w.license)}</span></div>
 <b>${esc(w.subjects[0] || w.title)}</b>
 <p>${esc(w.title)}</p>
 <small>${esc(authors.length > 94 ? authors.slice(0, 94) + "…" : authors)}</small>
 <div class="kb-links"><a target="_blank" rel="noreferrer" href="${localText(w.id)}">${icon("book-open")} 阅读本地原文 · ${w.count} 段</a>
 <a target="_blank" rel="noreferrer" href="${esc(w.url)}">出版来源 ${icon("external-link")}</a></div>
 </article>`;
}
async function library() {
  modal("本地知识库", '<p id="kbWait">正在读取书刊与复核笔记…</p>');
  const waiting = $("kbWait");
  try {
    const [info, items] = await Promise.all([api("/api/library"), api("/api/knowledge")]);
    if (waiting !== $("kbWait") || !dialog.open) return;
    const papers = info.works.filter((w) => w.kind === "papers").length;
    const books = info.works.length - papers;
    modal(
      "本地知识库",
      `<div class="shelf">
    <div class="kb-stats"><b>${papers} 篇论文全文</b><b>${books} 本书的章节节选</b><b>${info.chunks} 段原文</b></div>
    <p>${info.indexed ? "本机多语种检索" : "本机关键词检索"} · ${info.notes} 条中文书刊笔记。点击「本地原文」离线阅读，出版来源会访问外部网站。</p>
    <label class="kb-search">${icon("list-filter")}<input id="kbSearch" type="search" maxlength="160" aria-label="检索本地知识库" placeholder="搜索动作、练习、作者或英文原文"></label>
    <div class="kb-pills">${["起跑第一步", "摆臂", "途中跑膝角", "左右差异", "雪橇拖跑", "200 米配速", "训练量"].map((t) => `<button data-find="${t}">${t}</button>`).join("")}</div>
    <div class="kb-tabs">${Object.entries({
      all: "全部书刊",
      papers: "论文",
      books: "书籍",
      notes: `复核笔记 ${items.length}`,
    })
      .map(([k, v]) => `<button data-kind="${k}" aria-pressed="${k === "all"}">${v}</button>`)
      .join("")}</div>
    <div id="kbList" aria-live="polite"></div></div>`,
    );
    let kind = "all",
      serial = 0,
      timer;
    const list = $("kbList"),
      input = $("kbSearch");
    const search = async () => {
      const q = input.value.trim().toLowerCase();
      const id = ++serial;
      clearTimeout(timer);
      list.scrollTop = 0;
      const empty = "<p>没有匹配的内容。可以换用动作名称或作者姓氏。</p>";
      if (kind === "notes") {
        list.innerHTML =
          items
            .filter((n) => (n.title + n.text).toLowerCase().includes(q))
            .map((n) => reference(n))
            .join("") || empty;
        return;
      }
      const docs = info.works.filter((w) => kind === "all" || w.kind === kind);
      if (!q) {
        list.innerHTML = docs.map(workCard).join("");
        return;
      }
      const matched = docs.filter((w) =>
        (w.title + " " + w.authors + " " + w.year + " " + w.subjects.join(" ")).toLowerCase().includes(q),
      );
      list.innerHTML = '<p class="kb-searching">检索本地书刊…</p>';
      timer = setTimeout(async () => {
        try {
          const result = await api("/api/library/search?" + new URLSearchParams({ q, kind }));
          if (serial !== id || list !== $("kbList")) return;
          list.innerHTML =
            (result.hits.length
              ? `<div class="kb-result">${esc(result.mode)} · ${result.hits.length} 条相关资料</div>` +
                result.hits.map((n) => reference(n)).join("")
              : "") + matched.map(workCard).join("") || empty;
        } catch (e) {
          if (id === serial) list.textContent = e.message;
        }
      }, 200);
    };
    input.oninput = search;
    const select = (key) => {
      kind = key;
      all(".kb-tabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kind === kind)));
      search();
    };
    all(".kb-tabs button").forEach((b) => (b.onclick = () => select(b.dataset.kind)));
    all(".kb-pills button").forEach(
      (b) =>
        (b.onclick = () => {
          input.value = b.dataset.find;
          select(kind === "notes" ? "all" : kind);
        }),
    );
    search();
    dialog.scrollTop = 0;
  } catch (e) {
    if (waiting === $("kbWait")) waiting.textContent = e.message;
  }
}
$("kbOpen").onclick = library;
window.coachCompare = async (runs, positions, side, joint, mode) => {
  const name = joint === "trunk" ? "躯干倾角" : sName(side) + joints[joint];
  const snapshots = runs.map((run, k) => ({ id: run.id, frame: positions[k], revision: run.revision }));
  const subtitle = `<div class="kb-pair">${runs.map((r, i) => `<div><b class="cp-tag slot${i}">${i ? "B" : "A"}</b><strong>${esc(r.name)}</strong>第 ${positions[i] + 1} 帧</div>`).join("")}</div>`;
  modal("AI 教练复核 · " + name, subtitle + `<p id="kbThinking">${esc(engines.pending())}</p>`);
  const node = $("kbThinking");
  try {
    const result = await api("/api/compare/coach", "POST", {
      ...engines.payload(),
      a: snapshots[0],
      b: snapshots[1],
      side,
      joint,
    });
    if (!dialog.open || $("kbThinking") !== node) return;
    modal(
      "AI 教练复核 · " + name,
      subtitle +
        `<div class="kb-answer">${result.answer
          .split("\n")
          .map((s) => `<p>${esc(s)}</p>`)
          .join("")}</div>${sources(result)}
    <p class="kb-mode">${esc(engines.describe(result))}。角度由本机计算。</p>
    <div class="foot"><button data-close class="btn">返回对比</button><button class="btn primary" id="kbDownload">${icon("download")}保存建议</button></div>`,
    );
    $("kbDownload").onclick = () => {
      const body =
        runs.map((r, i) => `${i ? "B" : "A"} · ${r.name} · 第 ${positions[i] + 1} 帧`).join("\n") +
        "\n\n" +
        engines.describe(result) +
        "\n" +
        result.answer +
        "\n\n" +
        result.sources.map((n) => n.title + "\n" + n.text + "\n" + n.source).join("\n\n");
      const el = document.createElement("a");
      el.href = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
      el.download = "SprintAI-动作对比复核.txt";
      el.click();
      setTimeout(() => URL.revokeObjectURL(el.href), 5000);
    };
  } catch (e) {
    if (dialog.open && node === $("kbThinking")) node.textContent = e.message;
  }
};
