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
        (!(m.topic === "current" || /当前|这一帧/.test(question(m))) ||
          (Number.isInteger(m.frames?.[0]) && x.frames?.[0] === m.frames[0])) &&
        JSON.stringify(guidance.storedSplit(x, d)) === JSON.stringify(guidance.storedSplit(m, d)),
    );
    return alt < 0 ? [] : m.method === "llama" ? [alt, ix] : [ix, alt];
  }
  const keyOf = (s) =>
    s
      .normalize("NFKC")
      .replace(/\s+/gu, "")
      .replace(/[。!?.]+$/gu, "");
  // Split only on sentence endings. Numbers and the conditions of a drill must stay intact.
  function advice(m) {
    const v = parse(m);
    const seen = new Set([keyOf(question(m))]);
    const rows = [];
    function add(label, text) {
      if (!text) return;
      const clean = plain(text.split(coachBrief.mark)[0]).trim();
      for (const sentence of clean.match(/[^。！？!?]+[。！？!?]*/gu) || []) {
        const value = sentence.trim();
        const id = keyOf(value.replace(/^(?:问题|提问|你问的是|你问)[：:\s]*/u, ""));
        if (!id || seen.has(id)) continue;
        seen.add(id);
        rows.push({ label, value, id });
      }
    }
    const lead = v.先确认阶段 || v.教练解读 || v.限制 || v.判断范围;
    add("", lead);
    add("回看", v.回看 || v.先复核 || v.下次训练 || (!v.练习示例 && v.复测));
    // A left/right difference alone is never a reason to prescribe a drill.
    const requested = /怎么练|练习|如何练|训练|改进|纠错|纠正|怎么改|改善/.test(question(m));
    const uncertain = /证据不足|不足以|先不用|先不改|先别|不能确定|不能判断|无法判断|还不能|看不出/.test(
      lead || "",
    );
    if (requested && !uncertain && v.练习示例) {
      add("何时调整", v.纠错尝试);
      add("试试", v.练习示例);
      add("口令", v.提示语);
      add("复测", v.复测);
    }
    add("读数", v.动捕读数 || v.本次动作 || v.证据检查 || v.测量范围);
    if (!rows.length) add("", "这条记录没有可核对的结论，请重新分析。");
    return rows;
  }
  function lines(rows) {
    // Keep sentences from a single field together.
    const out = [];
    for (const { label, value } of rows) {
      if (out.at(-1)?.label === label) out.at(-1).value += value;
      else out.push({ label, value });
    }
    return out;
  }
  function tips(rows) {
    return rows
      .map(
        ({ label, value }, i) =>
          `<div class="tip-line${i ? "" : " lead"}">${i && label ? `<b>${label}</b>` : ""}<span>${esc(value)}</span></div>`,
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
    return `<div class="plan brief-card">${head}${tips(lines(advice(m)).slice(0, 2))}
    <div class="brief-jumps">${links}</div>
    ${p.length ? `<button class="pair-action" data-pair="${ix}">${icon("columns-2")} 对照 GPT 和 Qwen4</button>` : ""}
    ${ix === d.messages.length - 1 && m.frames?.length && d.angles.length < 2500 ? reportGraph(d, m, { compact: true }) : ""}
    </div>`;
  }
  function history(m, i) {
    const type = guidance.classify(question(m));
    if (m.kind === "chat") return guidance.bubble(question(m), m.answer);
    if (["greeting", "help", "thanks", "other", "follow"].includes(type))
      return guidance.bubble(question(m), guidance.localAnswer(question(m), d));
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
      <div class="stat-note">${!times ? "未确认拍摄帧率，不能换算真实时间。" : "支撑和腾空列出有效间隔的中位数。"}${gaps.length ? "相邻落脚间隔 " + gaps.join("、") + " 帧，标记需核对。" : ""}${speed ? esc(guidance.speedText(speed).split("。")[0]) + "。" : ""}</div>`;
  }
  const titles = {
    current: "定格画面",
    compare: "两次跑姿对照",
    capture: "下次拍摄方法",
    overview: "这趟跑的重点",
    study: "训练参考",
    hips: "离地时换腿",
    hipContact: "落地时换腿",
    knees: "落地后的屈膝",
    trunk: "上身姿势",
  };
  function report(run, ms) {
    const m = ms[0],
      copy = guidance.isCopy(run);
    const dualHip = ms.length === 2 && hip(m) && m.topic !== ms[1].topic;
    const focus = dualHip
      ? "落地和离地时的换腿动作"
      : titles[m.topic] || guidance.topicNames[m.topic] || "跑姿回看";
    const title =
      run.stage +
      " · " +
      focus +
      (m.topic === "current" && Number.isInteger(m.frames?.[0]) ? ` · 第 ${m.frames[0] + 1} 帧` : "");
    const banner = copy
      ? "这段视频可能已叠加骨架。请换成无画线的原片，暂不依据本页调整动作。"
      : run.demo
        ? "翻拍示例，仅演示阅读方法。"
        : "";
    if (copy) return { title, banner, groups: [], refs: [], readings: [] };

    const refs = Array.from(
      new Map(ms.flatMap((x) => (x.sources || []).map((r) => [r.id || r.title, r]))).values(),
    );
    const readings = new Map();
    const groups = ms.map((x) => {
      const rows = advice(x).filter((row) => {
        if (row.label !== "读数") return true;
        readings.set(row.id, row.value);
        return false;
      });
      const suffix = dualHip ? (x.topic === "hips" ? " · 离地" : " · 落地") : "";
      return { name: provider(x) + suffix, method: x.method, rows };
    });
    // Preserve each coach's distinct advice. Only share matching statements on the same movement.
    if (groups.length === 2 && !dualHip) {
      const [a, b] = groups;
      // Keep a drill next to its conditions whenever the two training plans differ.
      const training = (row) => !["", "回看"].includes(row.label);
      const planKey = (g) => JSON.stringify(g.rows.filter(training).map(({ label, id }) => [label, id]));
      const sameTraining = planKey(a) === planKey(b);
      const common = a.rows.filter(
        (row) =>
          (!training(row) || sameTraining) &&
          b.rows.some((other) => other.id === row.id && other.label === row.label),
      );
      if (common.length) {
        const keys = new Set(common.map((row) => row.id));
        for (const group of groups) group.rows = group.rows.filter((row) => !keys.has(row.id));
        groups.unshift({ name: a.name + " 和 " + b.name + " 都提到", rows: common });
      }
    }
    const trial = groups.some((g) => g.rows.some((r) => r.label === "试试"));
    const limit = [
      m.frames?.length && run.events?.length
        ? run.autoEvents
          ? "落地和离地由系统估算，请慢放核对。"
          : "请核对手动标记。"
        : "",
      hip(m) ? "上身姿势也会影响髋角，不能只看角度判断抬腿高度。" : "",
      trial ? "练习用熟悉的动作，保持原训练量，不适就停。" : "",
    ].join("");
    // Timing answers already contain the requested measurement, including exceptions
    // such as longest support. Avoid repeating them in the general timing summary.
    const full = ["timing", "splitSpeed"].includes(m.topic)
      ? !readings.size
      : m.topic === "overview" || /综合分析|速度|步频|时长|跑速|计时/.test(question(m));
    return {
      title,
      banner,
      refs,
      full,
      limit,
      readings: [...readings.values()],
      groups: groups.filter((g) => g.rows.length),
    };
  }
  const sourceTitle = (r) => r.title + (r.year ? "（" + r.year + "）" : "");
  function body(run, ms, print) {
    const { title, banner, groups, readings, refs, full, limit } = report(run, ms);
    const chart = ms.find((x) => x.topic === "hips") || ms[0];
    const film = chart.frames?.length && !guidance.isCopy(run);
    const cards = groups.map(
      (g) =>
        `<article class="${g.method === "llama" ? "qwen" : g.method ? "gpt" : ""}"><header>${esc(g.name)}</header>${tips(lines(g.rows))}</article>`,
    );
    const shared = cards.length > 1 && !groups[0].method ? cards.shift() : "";
    return `<div class="coaching-sheet">
      <div class="paper-brand"><strong>Sprint<span>AI</span></strong><span>${esc(run.name)}</span></div>
      <h1>${esc(title)}</h1>
      ${banner ? `<div class="coach-warning">${banner}</div>` : ""}
      ${shared ? `<div class="report-tips">${shared}</div>` : ""}
      ${cards.length ? `<div class="report-tips${cards.length === 2 ? " two" : ""}">${cards.join("")}</div>` : ""}
      ${full ? stats(run, ms[0]) : ""}
      ${film ? '<div class="film-target"></div>' : ""}
      ${film || full ? reportGraph(run, chart, { print }) : ""}
      ${readings.length ? `<div class="research-line"><b>本次测量</b>${esc(readings.join(""))}</div>` : ""}
      ${!full && !print && !guidance.isCopy(run) ? `<details class="more-stats"><summary>查看步频、时长和速度标定</summary>${stats(run, ms[0])}</details>` : ""}
      ${limit ? `<div class="paper-limit">${limit}</div>` : ""}
      ${
        !refs.length
          ? ""
          : print
            ? `<div class="paper-sources">${refs.map((r, i) => `<span>${i + 1}. ${esc(sourceTitle(r))}</span>`).join("")}</div>`
            : sources({ sources: refs })
      }
    </div>`;
  }
  function saveText(run, ms) {
    const { title, banner, groups, readings, refs, full, limit } = report(run, ms);
    const split = full && guidance.storedSplit(ms[0], run);
    return [
      title,
      run.name,
      banner,
      ...groups.map((g) =>
        [
          g.name,
          ...lines(g.rows).map(({ label, value }, i) => (i && label ? label + "　" + value : value)),
        ].join("\n"),
      ),
      readings.join(""),
      full && guidance.timing(run),
      split && guidance.speedText(split),
      limit,
      refs.map((r, i) => `[${i + 1}] ${sourceTitle(r)}${r.source ? "　" + r.source : ""}`).join("\n"),
    ]
      .filter(Boolean)
      .join("\n\n");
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
    const run = d;
    const ms = indexes.map((i) => run.messages[i]);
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
      const text = saveText(run, ms);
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
