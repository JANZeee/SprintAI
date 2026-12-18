"use strict";
// A review belongs to a recording revision. Opening an old record or switching tabs never requests inference.
const firstReview = (() => {
  let run,
    report,
    timer,
    ticket = 0,
    thread = false,
    error = "";
  const enabled = () => !!engines.status()?.autoReview;
  const applicable = () => enabled() && d && !d.demo && d === run;
  const current = () => (applicable() && report?.revision === d.revision ? report : null);
  const working = () => current()?.state === "working";
  const optionsUI = () => {
    if (!enabled()) return "";
    const { openai, llama, coach } = engines.status();
    return `<div class="review-options">
      <label class="field">自动生成综合分析<select id="reviewEngine">
      <option value="auto">本机自动 · 优先 Qwen4</option>
      <option value="llama" ${!llama.available ? "disabled" : ""}>Qwen4 · 35B${llama.available ? "" : "（未启动）"}</option>
      <option value="ollama" ${!coach.available ? "disabled" : ""}>Qwen3.5 · 4B${coach.available ? "" : "（未启动）"}</option>
      <option value="rule">仅用动捕数据和本机资料</option>
      ${Object.entries(openai.models)
        .map(
          ([id, label]) =>
            `<option value="${esc(id)}" ${openai.configured ? "" : "disabled"}>OpenAI · ${esc(label)}${openai.configured ? "" : "（未配置）"}</option>`,
        )
        .join("")}
      </select></label>
      <div id="reviewCloud" hidden><label><input type="checkbox" id="reviewVision"> 让 GPT 看原片和骨架对照图</label>
      <small>会发送测量摘要和资料，并产生 API 用量。勾选看图后，另发最多 4 组局部画面，可能包含人脸。完整视频留在本机。</small></div>
      <small id="reviewLocal">先看本机分析，教练在后台补充建议。本机模型读取动作数据，原片和骨架可同步回看。${openai.configured ? "" : "使用 GPT 前，请先在教练设置中填写密钥。"}</small>
      <label><input type="checkbox" id="reviewOnline"> 联网查近期论文</label>
      <small>仅向 Europe PMC 发送短跑研究关键词。</small></div>`;
  };
  function bindOptions() {
    const select = $("reviewEngine");
    if (!select) return;
    select.onchange = () => {
      const cloud = Object.hasOwn(engines.status().openai.models, select.value);
      $("reviewCloud").hidden = !cloud;
      $("reviewLocal").hidden = cloud;
      if (!cloud) $("reviewVision").checked = false;
      $("reviewVision").disabled = !cloud;
    };
    select.onchange();
  }
  function options() {
    const value = $("reviewEngine").value;
    const cloud = Object.hasOwn(engines.status().openai.models, value);
    return {
      provider: cloud ? "openai" : value,
      model: cloud ? value : undefined,
      vision: cloud && $("reviewVision").checked,
      online: $("reviewOnline").checked,
    };
  }
  function showThread(on = true) {
    thread = on;
    paint();
  }
  function controls() {
    return applicable()
      ? `<button id="reviewTab">本次分析</button><button id="threadTab">追问记录</button>`
      : `<button data-prompt="${guidance.general}">综合分析</button>`;
  }
  function bind() {
    if ($("reviewTab")) {
      $("reviewTab").onclick = () => showThread(false);
      $("threadTab").onclick = () => {
        showThread(true);
        chat();
      };
    }
    paint();
  }
  const label = (r) => (r.method === "rule" ? "本机初看" : engines.describe(r));
  const status = (r) =>
    r.state === "working"
      ? `本机初看 · ${esc(r.phase)}…`
      : esc(label(r)) + (r.imageSent ? " · 已看对照图" : "");
  const notes = (r) =>
    r.notes.length ? `<div class="review-notes">${r.notes.map(esc).join(" ")}</div>` : "";
  const nextCue = (r) => r.next.replace(/^(?:下一?趟|下次)(?:跑的?时候|跑时)?[，、：:\s]*/, "");
  const proof = (r) => root() + "/proof?ticket=" + encodeURIComponent(r.ticket);
  const topics = {
    elbows: ["肘角", "leftElbow", "rightElbow"],
    foot: ["膝角辅助", "leftKnee", "rightKnee"],
    trunk: ["躯干倾角", "trunk"],
    hips: ["髋角", "leftHip", "rightHip"],
  };
  const validFrame = (n) =>
    Number.isSafeInteger(n) &&
    n >= 0 &&
    n < (run.frameCount ?? run.angles?.length ?? Number.MAX_SAFE_INTEGER);
  function areas(r) {
    if (!Array.isArray(r.areas)) return [];
    return r.areas
      .filter((a) => typeof a?.topic === "string" && Object.hasOwn(topics, a.topic))
      .map((a) => ({
        ...a,
        frames: [...new Set(Array.isArray(a.frames) ? a.frames.filter(validFrame) : [])],
        primary: a.topic === r.priority,
      }))
      .sort((a, b) => Number(b.primary) - Number(a.primary));
  }
  const readings = (a, r) => [
    ...new Set([a.fact, a.extra, r.curves?.[a.topic]].filter((s) => s && s !== a.observation && s !== a.cue)),
  ];
  const frameText = (frames) =>
    frames.length
      ? `第 ${[...frames]
          .sort((a, b) => a - b)
          .map((n) => n + 1)
          .join("、")} 帧`
      : "";
  const frameLinks = (frames) =>
    [...frames]
      .sort((a, b) => a - b)
      .map((n) => `<button data-go="${n}" aria-label="回看第 ${n + 1} 帧">${n + 1} 帧</button>`)
      .join("");
  function training(r, compact = false) {
    const drill = r.drill;
    if (!drill?.name) return "";
    const name = `<b>专项练习</b>${esc(drill.name)}`;
    const steps = `<div class="review-tip"><b>怎么练</b>${esc(drill.how)}</div>
      <div class="review-tip"><b>怎么检查</b>${esc(drill.check)}</div>`;
    return compact
      ? `<details class="review-drill"><summary>${name}</summary>${steps}</details>`
      : `<section class="review-drill"><h3>${name}</h3>${steps}</section>`;
  }
  function areaTitle(a) {
    return `${esc(a.title)}${a.primary ? '<span class="review-priority">重点</span>' : ""}
      ${a.reliable === false ? '<span class="review-uncertain">待核对</span>' : ""}`;
  }
  function quickReview(r, list) {
    const rows = list
      .map(
        (a) => `<details class="review-quick">
      <summary>${areaTitle(a)}</summary>
      <div>${esc(a.observation)}</div><div class="review-cue">${esc(a.cue)}</div>
      ${areaLinks(a, a !== list[0])}
      </details>`,
      )
      .join("");
    return `<div class="review-links">${frameLinks(list[0].frames)}
      <button data-review="play">${icon("circle-play")} 同步回放</button></div>
      ${training(r, true)}<div class="review-quick-list">${rows}</div>
      ${r.limit ? `<div class="review-limit">${esc(r.limit)}</div>` : ""}`;
  }
  function strip(r) {
    const group = r.grid?.frames;
    if (!Array.isArray(group) || group.length !== 4 || !group.every(validFrame)) return "";
    return `<div class="review-strip"><img alt="四个动作时刻的原片" src="${proof(r)}">${group.map((n, index) => `<button aria-label="回看${esc(r.grid.labels[index])}" title="${esc(r.grid.labels[index])}" data-go="${n}"><span>${n + 1}</span></button>`).join("")}</div>`;
  }
  function paint() {
    const active = applicable(),
      r = current(),
      panel = $("firstReview");
    $("chat").hidden = active && !thread;
    panel.hidden = !active || thread;
    if ($("reviewTab")) {
      $("reviewTab").setAttribute("aria-pressed", !thread);
      $("threadTab").setAttribute("aria-pressed", thread);
    }
    $("coach").classList.toggle("has-review", !!active);
    const button = $("runCoach");
    button.textContent = active ? (r ? "更新分析" : "生成分析") : "生成报告";
    button.disabled = asking || !!working();
    if (!active) {
      panel.innerHTML = "";
      delete panel.dataset.snapshot;
      return;
    }
    button.title = "选择本次分析模型、看图和联网选项";
    const list = r ? areas(r) : [];
    const link = `<button class="review-link" data-review="full">${icon("file-text")} 完整报告</button>`;
    const content = r
      ? `<div class="review-by"><span role="status">${status(r)}</span>${link}</div>
      <strong class="review-lead">${esc(r.headline)}</strong>
      <div class="review-tip"><b>回看</b>${esc(r.watch)}</div>
      <div class="review-tip"><b>下趟</b>${esc(nextCue(r))}</div>
      ${
        list.length
          ? quickReview(r, list)
          : `<div class="review-links">${frameLinks(r.frames.filter(validFrame))}
      ${!r.frames.length ? "" : `<button data-review="play">${icon("circle-play")} 同步回放</button>`}</div>`
      }${notes(r)}${strip(r)}`
      : `<div class="review-empty">${icon("sparkles")}<strong>给这趟跑做一次分析</strong>
      <div>一起看原片、骨架和角度曲线。上次的问答保留在追问记录里。</div>
      <button class="btn primary" data-review="make">生成分析</button></div>`;
    const html = error ? `<p>${esc(error)} <button data-review="retry">重新读取</button></p>` : content;
    if (panel.dataset.snapshot !== html) {
      panel.innerHTML = html;
      panel.dataset.snapshot = html;
    }
  }
  function schedule(key) {
    clearTimeout(timer);
    if (working() && key === ticket) timer = setTimeout(() => read(key), 2400);
  }
  async function read(key) {
    if (!applicable() || key !== ticket) return;
    try {
      const res = await api(root() + "/overview");
      if (!applicable() || key !== ticket) return;
      if (res.revision !== run.revision) throw Error("记录已变化，请重新打开视频。");
      const before = report;
      report = res.report;
      error = "";
      paint();
      if (
        dialog.open &&
        $("reviewSheet") &&
        before?.ticket === report?.ticket &&
        (before?.state !== report?.state || (!before?.grid?.frames && report?.grid?.frames))
      ) {
        const top = dialog.scrollTop;
        full();
        dialog.scrollTop = top;
      }
      schedule(key);
    } catch (e) {
      if (key !== ticket) return;
      error = e.message;
      paint();
    }
  }
  async function attach(record) {
    clearTimeout(timer);
    run = record;
    thread = false;
    report = null;
    error = "";
    const key = ++ticket;
    $("firstReview").scrollTop = 0;
    paint();
    if (applicable()) await read(key);
  }
  function create() {
    if (!applicable() || working()) return;
    const record = d;
    modal(
      current() ? "更新这趟的分析" : "生成这趟的分析",
      optionsUI() +
        `<p>${current() ? "新版会替换这趟的总评，" : "原片和骨架会按帧对齐，"}追问记录单独保留。${segmentTool.read(d) ? "本次会使用已标定的区间均速。" : ""}</p>` +
        foot("开始分析"),
    );
    bindOptions();
    dialog.scrollTop = 0;
    const start = $("ok");
    start.onclick = async () => {
      if (record !== d) return;
      start.disabled = true;
      const key = ++ticket;
      try {
        const data = await api(root() + "/overview", "POST", {
          revision: d.revision,
          split: segmentTool.read(d),
          refresh: true,
          ...options(),
        });
        if (key !== ticket || d !== record) return;
        if (start === $("ok")) dialog.close();
        report = data;
        error = "";
        showThread(false);
        schedule(key);
      } catch (e) {
        if (start === $("ok")) showError(e);
      } finally {
        start.disabled = false;
      }
    };
  }

  function summary(run, r) {
    const values = [];
    if (run.timing) {
      for (const [k, name, unit] of [
        ["cadence", "步频", "步/分"],
        ["contactMs", "支撑", "毫秒"],
        ["flightMs", "腾空", "毫秒"],
      ]) {
        if (Number.isFinite(run.summary[k])) values.push(`${name} ${run.summary[k]} ${unit}`);
      }
    }
    if (r.split) values.push(`${r.split.distance} 米均速 ${r.split.mps.toFixed(2)} 米/秒`);
    if (!values.length)
      return run.timing ? "可用的连续脚步太少，暂不计时。" : "拍摄帧率未经确认，暂不计算步频和速度。";
    return values.join("　·　");
  }
  function picture(r, print) {
    const g = r.grid;
    if (!Array.isArray(g?.frames) || !g.frames.length || !g.frames.every(validFrame)) return "";
    return `<figure class="review-pair" style="--columns:${g.frames.length}">
      <figcaption>原片与骨架 <span>${run.autoEvents !== false ? "触地、离地待核对鞋底" : "按人工标记"} · 橙左蓝右</span></figcaption>
      <img src="${proof(r)}" alt="${esc(g.legend)}">
      <div style="grid-template-columns:repeat(${g.frames.length},minmax(0,1fr))">${g.frames
        .map((n, i) => {
          const text = esc(g.labels[i].replace(/第\s*(\d+)\s*帧\s*·\s*/, "$1 帧 "));
          return print ? `<span>${text}</span>` : `<button data-go="${n}">${text}</button>`;
        })
        .join("")}</div>
    </figure>`;
  }
  function evidenceList(r, print, list = []) {
    const rows = r.sources.map(
      (s) =>
        `<li><a href="${localText(s.docId, s.chunk)}" target="_blank" rel="noreferrer">${esc(s.title)}</a> · ${esc(s.year)}<div>${esc(s.excerpt)}</div></li>`,
    );
    const papers = r.papers.filter((p) =>
      /^https:\/\/pmc\.ncbi\.nlm\.nih\.gov\/articles\/PMC\d+\/$/.test(p.url),
    );
    for (const p of papers)
      rows.push(
        `<li>联网 · <a href="${esc(p.url)}" target="_blank" rel="noreferrer">${esc(p.title)}</a> · ${esc(p.year)}</li>`,
      );
    if (print) {
      const names = [...new Set([...r.sources.map((s) => s.title), ...papers.map((p) => p.id)])];
      return names.length ? `<div class="review-cites">参考　${names.map(esc).join("　·　")}</div>` : "";
    }
    const seen = new Set(list.flatMap((a) => [a.observation, a.cue, ...readings(a, r)]));
    const facts = [...new Set([r.facts?.观测, ...Object.values(r.curves || {}), r.timing])].filter(
      (s) => s && !seen.has(s),
    );
    return `<div class="review-detail">${
      facts.length
        ? `<details><summary>这几步怎么量的</summary>${facts
            .map((t) => `<p>${esc(t)}</p>`)
            .join("")}</details>`
        : ""
    }
    ${rows.length ? `<details><summary>参考资料　${r.sources.length} 条本机笔记${r.online ? ` · ${papers.length} 篇联网论文` : ""}</summary><ol>${rows.join("")}</ol></details>` : ""}</div>`;
  }
  function hasCurve(a) {
    const [, ...keys] = topics[a.topic];
    return run.angles?.some((row) =>
      keys.some((k) => {
        const v = row?.[k];
        return Number.isFinite(v) && v >= 0 && v <= 180;
      }),
    );
  }
  function areaLinks(a, includeFrames = true) {
    const frames = includeFrames ? frameLinks(a.frames) : "";
    const curve = hasCurve(a)
      ? `<button data-review="curve" data-topic="${a.topic}">看${topics[a.topic][0]}曲线</button>`
      : "";
    return frames || curve ? `<div class="review-links">${frames}${curve}</div>` : "";
  }
  function areaRow(a, r, print) {
    const facts = readings(a, r);
    return `<section class="review-area${a.primary ? " is-primary" : ""}">
      <div><h3>${areaTitle(a)}</h3>${print ? `<small>${frameText(a.frames)}</small>` : ""}</div>
      <div><div>${esc(a.observation)}</div>
      <div class="review-cue"><b>动作提示</b>${esc(a.cue)}</div>
      ${print && a.metric ? `<div class="review-metric">${esc(a.metric)}</div>` : ""}
      ${print ? "" : areaLinks(a)}
      ${print || !facts.length ? "" : `<details><summary>查看本机读数</summary>${facts.map((s) => `<div>${esc(s)}</div>`).join("")}</details>`}
      </div></section>`;
  }
  function graph(list, print, topic) {
    // Rebuild the graph with this area's event frames. Changing the joint alone
    // would leave the dots on a different stride and may select the wrong side.
    const available = list.filter(hasCurve);
    const selected = available.find((a) => a.topic === topic) || available[0];
    if (!selected) return '<div class="review-limit">没有可用的角度曲线。</div>';
    const tabs = available
      .map(
        (a) =>
          `<button data-review="curve" data-topic="${a.topic}" aria-pressed="${a === selected}">${esc(a.title)} · ${topics[a.topic][0]}</button>`,
      )
      .join("");
    const chart = reportGraph(run, { topic: selected.topic, frames: selected.frames }, { print });
    return `${print ? `<h3>${esc(selected.title)} · ${topics[selected.topic][0]}</h3>` : `<div class="review-links">${tabs}</div>`}
      ${chart}`;
  }
  function switchCurve(topic) {
    const r = current();
    const target = $("reviewCurve");
    if (!r || !target) return;
    target.innerHTML = graph(areas(r), false, topic);
    target.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }
  // A forearm-length change in 2D is not a swing cue. For an arm priority
  // show the elbow relative to the torso at the very instants we measured.
  function armSequence(a, print) {
    if (a.topic !== "elbows" || !a.reliable || !a.extra || !run.frames || !run.events) return "";
    function pose(n, side) {
      const joints = run.frames[n],
        ids = [5, 6, 11, 12, 5 + side, 7 + side, 9 + side];
      if (
        !joints ||
        !ids.every((i) => {
          const p = joints[i];
          return (
            Array.isArray(p) &&
            p.slice(0, 3).every(Number.isFinite) &&
            p[2] >= 0.3 &&
            p[0] >= 0 &&
            p[0] < run.width &&
            p[1] >= 0 &&
            p[1] < run.height
          );
        })
      )
        return "";
      const [l, r, lh, rh, s, e, w] = ids.map((i) => joints[i]);
      const torso = [0, 1].map((i) => (lh[i] + rh[i] - l[i] - r[i]) / 2);
      const scale = 47 / Math.hypot(...torso);
      if (!Number.isFinite(scale) || torso[1] <= 0) return "";
      const point = (p) => [(54 + (p[0] - s[0]) * scale).toFixed(1), (12 + (p[1] - s[1]) * scale).toFixed(1)];
      const [x, y] = point(e),
        [u, v] = point(w);
      if ([+x, +u].some((k) => k < 3 || k > 105) || [+y, +v].some((k) => k < 3 || k > 72)) return "";
      const color = side ? "#216ec9" : "#d9491c";
      const svg = `<svg viewBox="0 0 108 76" aria-hidden="true">
        <path d="M54 12l${(torso[0] * scale).toFixed(1)} ${(torso[1] * scale).toFixed(1)}" stroke="#8293aa" stroke-width="2.4" stroke-dasharray="4 3"/>
        <path d="M54 12 L${x} ${y} L${u} ${v}" stroke="${color}" stroke-width="3.7" fill="none" stroke-linecap="round"/>
        <circle cx="54" cy="12" r="3.5" fill="#273d5b"/>
        <circle cx="${x}" cy="${y}" r="4.3" fill="${color}" stroke="white" stroke-width="1.4"/>
        <circle cx="${u}" cy="${v}" r="2.5" fill="${color}"/>
        </svg>`;
      return print ? `<span>${svg}${n + 1} 帧</span>` : `<button data-go="${n}">${svg}${n + 1} 帧</button>`;
    }
    const groups = [];
    for (let i = 0; i + 1 < a.frames.length; i += 2) {
      const from = a.frames[i],
        to = a.frames[i + 1];
      const event = run.events.find((e) => e.frame === from && e.type === "contact");
      if (
        !event ||
        to - from < 3 ||
        !run.events.some((e) => e.frame === to && e.type === "off" && e.side === event.side)
      )
        continue;
      const side = event.side === "right" ? 1 : 0;
      const frames = [from, Math.floor((from + to) / 2), to].map((n) => pose(n, side));
      if (frames.every(Boolean))
        groups.push(`<div><strong>${side ? "右" : "左"}臂</strong>${frames.join("")}</div>`);
    }
    if (!groups.length) return "";
    return `<div class="arm-sequence"><div>触地 → 支撑中段 → 离地　<span>彩色圆点是肘，虚线表示躯干方向</span></div><section>${groups.join("")}</section></div>`;
  }

  function detailedSheet(r, list, title, print) {
    const image = picture(r, print);
    const second = print ? '<div class="review-meta"><b>SprintAI</b><span>动作回看　2 / 2</span></div>' : "";
    return `<article class="review-sheet review-complete">
      <section class="review-coaching">
      <div class="review-meta"><b>SprintAI</b><span>${title}</span><span>${status(r)}${print ? "　1 / 2" : ""}</span></div>
      <h1>${esc(r.headline)}</h1>
      <div class="review-tip"><b>回看哪里</b>${esc(r.watch)}</div>
      <div class="review-tip"><b>下一趟</b>${esc(nextCue(r))}</div>
      ${!print ? notes(r) : ""}
      <div class="review-areas">${list.map((a) => areaRow(a, r, print)).join("")}</div>
      ${armSequence(list[0], print)}
      ${training(r)}
      ${r.limit ? `<div class="review-limit">${esc(r.limit)}</div>` : ""}
      </section>
      <section class="review-evidence">${second}
      <div class="review-stats">${esc(summary(run, r))}</div>
      ${
        image
          ? `<div class="review-limit">上排是原片局部，下排是同帧纯骨架。左右按运动员自身区分，脚的标签指支撑脚。</div>${image}`
          : '<div class="review-limit">没有可用的原片与骨架对照图。</div>'
      }
      <div class="review-curve"${print ? "" : ' id="reviewCurve"'}>${graph(list, print)}</div>
      ${evidenceList(r, print, list)}
      </section></article>`;
  }
  function sheet(r, print = false) {
    const title = `${esc(run.stage)} · ${esc(run.name)}`;
    const list = areas(r);
    if (list.length) return detailedSheet(r, list, title, print);
    return `<article class="review-sheet">
      <div class="review-meta"><b>SprintAI</b><span>${title}</span><span>${status(r)}</span></div>
      <h1>${esc(r.headline)}</h1>
      <div class="review-tip"><b>回看哪里</b>${esc(r.watch)}</div>
      <div class="review-tip"><b>下一趟</b>${esc(nextCue(r))}</div>
      ${!print ? notes(r) : ""}
      ${picture(r, print)}
      ${r.limit ? `<div class="review-limit">${esc(r.limit)}</div>` : ""}
      <div class="review-stats">${esc(summary(run, r))}</div>
      ${r.topic === "overview" ? "" : reportGraph(run, r, { print })}
      ${evidenceList(r, print)}
    </article>`;
  }
  function full() {
    const r = current();
    if (!r) return create();
    modal(
      "本次综合分析",
      `<div class="plan-full" id="reviewSheet"><div class="report-toolbar">
      <button class="btn" data-review="play">${icon("circle-play")} 同步回放</button>
      <button class="btn" data-review="save">${icon("download")} 保存文字</button>
      <button class="btn primary" data-review="print">保存 PDF</button></div>
      ${sheet(r)}</div>`,
    );
    dialog.scrollTop = 0;
  }
  function save() {
    const r = current();
    if (!r) return;
    const list = areas(r);
    const detail = list.flatMap((a) => [
      `\n【${a.title}】${a.primary ? "重点" : ""}${a.reliable === false ? " 待核对" : ""}`,
      a.observation,
      "动作提示　" + a.cue,
      frameText(a.frames),
      ...readings(a, r),
    ]);
    if (list.length && r.drill?.name)
      detail.push("\n专项练习　" + r.drill.name, "怎么练　" + r.drill.how, "怎么检查　" + r.drill.check);
    const lines = [
      `SprintAI · ${d.stage} · ${label(r)}`,
      d.name,
      "",
      r.headline,
      "回看哪里　" + r.watch,
      "下一趟　" + nextCue(r),
      ...detail,
      r.limit,
      summary(run, r),
      list.length && r.grid.legend,
      ...(r.grid.labels || []),
      ...r.sources.map((n) => n.title + "　" + n.source),
      ...r.papers.map((n) => n.title + "　" + n.url),
    ];
    download(new Blob([lines.filter(Boolean).join("\n")], { type: "text/plain;charset=utf-8" }), "txt");
  }
  async function print() {
    const r = current();
    if (!r) return;
    const node = $("print");
    node.innerHTML = sheet(r, true);
    const image = node.querySelector("img");
    if (image) {
      try {
        await image.decode();
      } catch {
        throw Error("对照图没有加载成功，请重新打开记录后再导出。");
      }
    }
    if (current()?.ticket !== r.ticket) throw Error("内容已更新，请重新点保存。");
    if (dialog.open) dialog.close();
    window.print();
  }
  function play() {
    const r = current();
    if (!r) return;
    const record = run;
    modal(
      "原片与骨架同步回放",
      `<div id="reviewFilm">
      <div class="review-views"><div><video id="rawReview" playsinline muted preload="auto" src="${root()}/video"></video><span>原片</span></div>
      <div><canvas id="poseReview" width="${record.width}" height="${record.height}"></canvas><span>纯骨架</span></div></div>
      <div class="review-transport"><button class="btn" id="reviewToggle">慢放</button>
      <button id="reviewPrev" aria-label="上一帧">${icon("arrow-left")}</button>
      <input type="range" aria-label="回放帧" id="reviewSeek" min="0" max="${record.frameCount - 1}">
      <button id="reviewNext" aria-label="下一帧">${icon("arrow-right")}</button>
      <output id="reviewCount"></output></div>
      <div class="review-links">${(r.grid.frames || []).map((f, i) => (validFrame(f) ? `<button data-seek="${f}">${esc(r.grid.labels[i])}</button>` : "")).join("")}</div>
      <div class="foot"><a href="${root()}/video" download="原片.mp4">下载原片</a><a href="${root()}/render?plain=true" download>下载骨架视频</a>
      <button data-review="full" class="btn">返回报告</button></div></div>`,
    );
    dialog.scrollTop = 0;
    const video = $("rawReview"),
      canvas = $("poseReview"),
      ctx = canvas.getContext("2d"),
      seek = $("reviewSeek"),
      toggle = $("reviewToggle");
    let n = 0,
      callback;
    const valid = () => dialog.open && video.isConnected && record === d;
    const draw = (time) => {
      if (!valid()) return;
      n = clamp(time * record.fps);
      ctx.fillStyle = "#17202c";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawSkeleton(n, ctx);
      seek.value = n;
      $("reviewCount").textContent = `${n + 1} / ${record.frameCount}`;
    };
    const jumpTo = (i) => {
      video.pause();
      n = clamp(i);
      video.currentTime = (n + 0.1) / record.fps;
      draw(n / record.fps);
    };
    video.playbackRate = 0.25;
    video.onloadedmetadata = () =>
      jumpTo(r.grid.frames?.find(validFrame) ?? r.frames.find(validFrame) ?? record.start);
    video.onseeked = () => draw(video.currentTime);
    if (video.requestVideoFrameCallback) {
      const sync = (_time, meta) => {
        if (!valid()) return;
        draw(meta.mediaTime);
        callback = video.requestVideoFrameCallback(sync);
      };
      callback = video.requestVideoFrameCallback(sync);
    } else video.ontimeupdate = () => draw(video.currentTime);
    video.onplay = () => (toggle.textContent = "暂停");
    video.onpause = () => (toggle.textContent = "慢放");
    toggle.onclick = () => (video.paused ? video.play().catch(showError) : video.pause());
    $("reviewPrev").onclick = () => jumpTo(n - 1);
    $("reviewNext").onclick = () => jumpTo(n + 1);
    seek.oninput = () => jumpTo(+seek.value);
    all("#reviewFilm [data-seek]").forEach((b) => (b.onclick = () => jumpTo(+b.dataset.seek)));
    const cleanup = () => {
      if (callback !== undefined) video.cancelVideoFrameCallback(callback);
      video.pause();
      video.removeAttribute("src");
      video.load();
      dialog.removeEventListener("close", cleanup);
      observer.disconnect();
    };
    const observer = new MutationObserver(() => {
      if (!valid()) cleanup();
    });
    observer.observe($("dialogBody"), { childList: true });
    dialog.addEventListener("close", cleanup);
  }
  document.addEventListener("click", (e) => {
    const button = e.target.closest("[data-review]");
    const key = button?.dataset.review;
    if (!key || !applicable()) return;
    if (key === "curve") {
      if (button.closest?.("#firstReview")) full();
      return switchCurve(button.dataset.topic);
    }
    const action = { full, play, save, print, make: create, retry: () => read(ticket) }[key];
    if (action) Promise.resolve(action()).catch(showError);
  });
  return {
    attach,
    optionsUI,
    bindOptions,
    options,
    applicable,
    current,
    controls,
    bind,
    showThread,
    full,
    create,
    print,
  };
})();
