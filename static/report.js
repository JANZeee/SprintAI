"use strict";
const reports = (() => {
  const { question, plain, parse } = guidance;
  const hip = (m) => ["hips", "hipContact"].includes(m?.topic);
  const isPlan = (m) => m && m.kind === "plan" && guidance.classify(question(m)) === "report";
  const provider = (m) =>
    m.method === "openai"
      ? (m.model || "GPT").replace(
          /^gpt-(\d+\.\d+)-(\w+)$/,
          (_, v, l) => "GPT-" + v + " " + l[0].toUpperCase() + l.slice(1),
        )
      : engines.describe(m);
  function pair(ix) {
    const m = d.messages[ix];
    if (!isPlan(m) || !["openai", "llama"].includes(m.method)) return [];
    const alt = d.messages.findLastIndex(
      (x) =>
        isPlan(x) &&
        x.method === (m.method === "llama" ? "openai" : "llama") &&
        question(x) === question(m) &&
        (x.topic === m.topic || (hip(x) && hip(m))) &&
        (!/当前|这一帧/.test(question(m)) || x.frames[0] === m.frames[0]) &&
        JSON.stringify(guidance.storedSplit(x, d)) === JSON.stringify(guidance.storedSplit(m, d)),
    );
    return alt < 0 ? [] : m.method === "llama" ? [alt, ix] : [ix, alt];
  }
  function main(m) {
    // Never infer a need for practice from bilateral differences alone.
    const v = parse(m),
      requested = /怎么练|练习|如何练|训练|改进|纠错|纠正|怎么改|改善/.test(question(m));
    const uncertain = /证据不足|不足以|不足以判断|先不用|先不改|先别|不能确定|不能判断|无法判断|还不能/.test(
      v.教练解读 || "",
    );
    const practice = requested && !uncertain && v.练习示例;
    const lines = [
      [
        v.教练解读 ? "先看" : "回看",
        v.教练解读 || v.回看 || v.本次动作 || v.证据检查 || v.动捕读数 || v.测量范围,
      ],
      [v.教练解读 ? "回看" : "试试", v.教练解读 ? v.回看 : practice || v.纠错尝试],
      ["试试", v.教练解读 && practice],
      ["复测", practice && v.复测],
    ].filter((x) => x[1]);
    return lines
      .map(
        ([key, line], i) =>
          `<div class="tip-line${i ? "" : " lead"}">${i ? `<b>${key}</b>` : ""}<span>${esc(plain(line))}</span></div>`,
      )
      .join("");
  }
  function summary(m, ix) {
    const p = pair(ix);
    const suspect = guidance.isCopy(d);
    const head = `<div class="plan-head"><span>${icon("sparkles")} ${esc(provider(m))} · 摘要</span><button data-reader="${ix}">看图报告 ${icon("expand")}</button></div>`;
    if (suspect)
      return `<div class="plan">${head}<div class="muted">这条记录来自导出视频，请用原片复核。</div></div>`;
    const links = frameLinks({ frames: (m.primaryFrames || m.frames || []).slice(0, 2) });
    return `<div class="plan brief-card">${head}${main(m)}
    <div class="brief-jumps">${links}</div>
    ${p.length ? `<button class="pair-action" data-pair="${ix}">${icon("columns-2")} 对照 GPT 和 Qwen4</button>` : ""}
    ${ix === d.messages.length - 1 && m.frames?.length && d.angles.length < 2500 ? reportGraph(d, m, { compact: true }) : ""}
    </div>`;
  }
  function history(m, i) {
    const type = guidance.classify(question(m));
    if (m.kind === "chat") return guidance.bubble(question(m), m.answer);
    if (["greeting", "help", "thanks", "other"].includes(type))
      return (
        guidance.bubble(question(m), guidance.localAnswer(question(m), d)) +
        `<details class="old-answer"><summary>历史答复偏题，已折叠</summary><div>${esc(m.answer)}</div></details>`
      );
    return (
      `<div class="q">${esc(question(m))}</div>` +
      (m.kind === "plan"
        ? summary(m, i)
        : `<div class="byline">${esc(engines.describe(m))}</div><div class="ans">${esc(m.answer)}</div>${frameLinks(m)}${sources(m)}`)
    );
  }
  function stats(run, m) {
    const s = run.summary,
      times = run.timing && !run.demo;
    const num = (n, unit) =>
      times && Number.isFinite(n) ? esc(n) + ` <small>${unit}</small>` : times ? "数据不足" : "待核时";
    const speed = m ? guidance.storedSplit(m, run) : segmentTool.read(run);
    const cells = [
      ["步频", num(s.cadence, "步/分")],
      ["支撑", num(s.contactMs, "ms")],
      ["腾空", num(s.flightMs, "ms")],
      ["区间均速", speed ? speed.mps.toFixed(2) + " <small>m/s</small>" : "未标定"],
    ];
    const gaps = guidance.gaps(run);
    return `<div class="report-stats">${cells.map(([k, val]) => `<div>${k}<strong>${val}</strong></div>`).join("")}</div>
      <div class="stat-note">${!times ? "未确认拍摄帧率，不能换算真实时间。" : "支撑和腾空列出有效间隔的中位数。"}${gaps.length ? "相邻落脚间隔 " + gaps.join("、") + " 帧，标记需核对。" : ""}${speed ? esc(guidance.speedText(speed)) : ""}</div>`;
  }
  function originals(ms) {
    return ms
      .map((m) => {
        const lines = [esc(m.answer)];
        const extra = m.inputs
          ? Object.entries(m.inputs)
              .map(
                ([k, value]) =>
                  `<b>${esc(k)}</b>　${esc(typeof value === "object" ? Object.values(value).join("\n") : value)}`,
              )
              .join("\n")
          : m.question.split(coachBrief.mark)[1] || "";
        return `<details class="raw-answer"><summary>${esc(provider(m))} · 完整答复与读数</summary><div>${lines.join("\n")}</div>${extra ? `<h4>本次分析输入</h4><div>${m.inputs ? extra : esc(extra)}</div>` : ""}</details>`;
      })
      .join("");
  }
  function body(run, ms, print) {
    const m = ms[0],
      dual = ms.length === 2;
    const refs = Array.from(new Map(ms.flatMap((x) => (x.sources || []).map((r) => [r.id, r]))).values());
    const title = question(m);
    const compareHip = dual && hip(m) && m.topic !== ms[1].topic;
    const chart = compareHip ? ms.find((elt) => elt.topic === "hips") : m;
    const banner = guidance.isCopy(run)
      ? "这段视频可能已叠加骨架。请换成无画线原片，暂不依据本页调整动作。"
      : run.demo
        ? "翻拍示例，仅演示阅读方法。"
        : "";
    const short = compareHip
      ? "先对照左右脚刚落地的两帧，再对照刚离地的两帧。下方圆点标出离地时另一条腿的髋角。"
      : "";
    const evidence = refs.map((r) => guidance.note(r)).find(Boolean)?.takeaway;
    const film = m.frames?.length && !guidance.isCopy(run);
    const phase = hip(m) ? "换腿" : guidance.topicNames[m.topic] || "动作";
    const refined = ms.some((x) => main(x).includes("回看"));
    const full = /综合分析|速度|步频|时长|跑速|计时/.test(title);
    return `<div class="coaching-sheet">
      <div class="paper-brand"><strong>Sprint<span>AI</span></strong><span>${esc(run.stage)}　/　${esc(phase)}复核　·　${esc(run.name)}</span></div>
      <h1>${esc(title)}</h1>
      ${banner ? `<div class="coach-warning">${banner}</div>` : ""}
      ${!guidance.isCopy(run) ? `${refined ? '<div class="digest-label">教练要点 · 通俗转述</div>' : ""}<div class="report-tips${dual ? " two" : ""}">${ms.map((x) => `<article class="${x.method === "llama" ? "qwen" : "gpt"}"><header>${esc(provider(x))}${compareHip ? `<span>${x.topic === "hips" ? "看离地" : "看触地"}</span>` : ""}</header>${main(x)}</article>`).join("")}</div>` : ""}
      ${short ? `<div class="joint-explainer">${short}</div>` : ""}
      ${full ? stats(run, m) : ""}
      ${film ? '<div class="film-target"></div>' : ""}
      ${(film || full) && !guidance.isCopy(run) ? reportGraph(run, chart, { print }) : ""}
      ${evidence ? `<div class="research-line"><b>研究提示</b>${esc(evidence)}</div>` : ""}
      ${!full && !print && !guidance.isCopy(run) ? `<details class="more-stats"><summary>查看步频、时长和速度标定</summary>${stats(run, null)}</details>` : ""}
      ${
        print
          ? `<div class="paper-limit">二维侧拍估计 · ${run.autoEvents ? "自动判断触地和离地，请逐帧核实。" : "请复核手动标记。"}${hip(m) ? "上身姿势会影响髋角，不能把它当成大腿抬起的高度。" : ""}${!run.timing ? "未确认真实采样帧率。" : ""}</div>
        <div class="paper-sources">${refs.map((r, i) => `<span>${i + 1}. ${esc(r.title)}${r.year ? "（" + esc(r.year) + "）" : ""}</span>`).join("")}</div>`
          : originals(ms) + sources({ sources: refs })
      }
    </div>`;
  }
  const film = (node, run, m, print = false) => {
    const mount = node.querySelector(".film-target");
    if (mount) return window.renderFilmstrip(mount, run, m, { print });
  };
  async function printPlan(ms) {
    const run = d;
    const node = $("print");
    node.innerHTML = body(run, ms, true);
    await film(node, run, ms.find((x) => x.topic === "hips") || ms[0], true);
    if (d !== run) return;
    dialog.close();
    window.print();
  }
  function openList(indexes) {
    const ms = indexes.map((i) => d.messages[i]);
    if (!ms.length || !ms.every(isPlan)) return;
    const two = ms.length > 1,
      ix = indexes[0],
      other = pair(ix);
    modal(
      two ? "双教练对照" : "教练报告",
      `<div class="plan-full">
      <div class="report-toolbar">${!two && other.length ? `<button data-pair="${ix}">对照 GPT 和 Qwen4</button>` : ""}
      <button id="planSave">${icon("download")} 保存文字</button><button class="btn primary" id="planPrint">${icon("file-text")} 打印 / 保存 PDF</button></div>
      ${body(d, ms, false)}
      <div class="foot"><button class="btn" data-close>返回视频</button></div></div>`,
    );
    dialog.scrollTop = 0;
    void film($("dialogBody"), d, ms.find((x) => x.topic === "hips") || ms[0]);
    $("planPrint").onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        await printPlan(ms);
      } catch (err) {
        showError(err);
      } finally {
        btn.disabled = false;
      }
    };
    $("planSave").onclick = () => {
      const text = [
        d.name + " · " + d.stage,
        question(ms[0]),
        ...ms.flatMap((m) => [
          provider(m),
          m.answer,
          ...(m.sources || []).map(
            (s, i) =>
              `[${i + 1}] ${s.title}\n${s.document || ""} · ${s.section || ""}\n${s.text}\n${s.source}`,
          ),
        ]),
      ].join("\n\n");
      download(new Blob([text], { type: "text/plain;charset=utf-8" }), "技术报告.txt");
    };
  }
  document.addEventListener("click", (e) => {
    const node = e.target.closest("[data-reader],[data-pair]");
    if (!node || !d) return;
    openList(node.dataset.pair !== undefined ? pair(+node.dataset.pair) : [+node.dataset.reader]);
  });
  function show(which) {
    if (which === "compare") {
      const i = d.messages.findLastIndex((_, ix) => pair(ix).length);
      if (i >= 0) openList(pair(i));
    } else if (which === "latest") {
      const i = d.messages.findLastIndex(isPlan);
      if (i >= 0) openList([i]);
    }
  }
  return { history, show, stats, printPlan, isPlan };
})();
