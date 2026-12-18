"use strict";
const $ = (id) => document.getElementById(id),
  all = (q) => Array.from(document.querySelectorAll(q));
const icon = (name) => `<svg class="i" aria-hidden="true"><use href="/static/i.svg#${name}"></use></svg>`;
all("[data-i]").forEach((n) => (n.outerHTML = icon(n.dataset.i)));
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const v = $("video"),
  dialog = $("modal"),
  player = $("player"),
  both = ["left", "right"],
  joints = { Knee: "膝关节", Hip: "髋关节", Elbow: "肘关节" };
let d,
  frame = 0,
  mode = "original",
  page = "lab",
  speed = 0.5,
  busy = false,
  asking = false,
  toastTimer,
  loading = 0,
  geo;
const clamp = (n) => Math.min(d.frameCount - 1, Math.max(0, Math.round(n)));
const seconds = (t) =>
  `${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(2).padStart(5, "0")}`;
const pretty = (n) => Number(n.toFixed(2)),
  degrees = (n) => (n == null ? "—" : n.toFixed(1) + "<small>°</small>");
const sName = (s) => (s === "left" ? "左" : "右"),
  ename = (e) => sName(e.side) + "脚" + (e.type === "contact" ? "触地" : "离地");
const stamp = (n) => seconds(n / d.fps),
  root = () => "/api/runs/" + d.id;
function toast(msg) {
  clearTimeout(toastTimer);
  $("toast").textContent = msg;
  $("toast").hidden = false;
  toastTimer = setTimeout(() => ($("toast").hidden = true), 3500);
}
async function api(p, method = "GET", data) {
  const opts = { method, headers: { "X-Sprint": "1" } };
  if (data instanceof FormData) opts.body = data;
  else if (data != null) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(data);
  }
  let r;
  try {
    r = await fetch(p, opts);
  } catch {
    throw Error("无法连接本地工作台，请检查服务是否运行。");
  }
  const out = await r.json().catch(() => null);
  if (!r.ok) throw Error(typeof out?.detail === "string" ? out.detail : "处理失败，请检查输入或稍后重试。");
  return out;
}
function showError(e) {
  if (dialog.open) {
    $("formError").textContent = e.message;
  } else toast(e.message);
}
function modal(title, body, locked = false) {
  v.pause();
  window.compareView?.stop();
  busy = locked;
  $("close").hidden = locked;
  $("dialogTitle").textContent = title;
  $("dialogBody").innerHTML = body + '<div id="formError" class="notice" role="alert"></div>';
  if (!dialog.open) dialog.showModal();
}
$("close").onclick = () => dialog.close();
dialog.oncancel = (e) => {
  if (busy) e.preventDefault();
};
dialog.onclick = (e) => {
  if (!busy && e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.x < r.left || e.x > r.right || e.y < r.top || e.y > r.bottom) dialog.close();
  }
};
const foot = (title, id = "ok") =>
  `<div class="foot"><button class="btn" data-close>取消</button><button class="btn primary" id="${id}">${title}</button></div>`;
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b?.closest(".speedBox")) $("speeds").hidden = true;
  if (!b) return;
  const a = b.dataset;
  if ("close" in a) dialog.close();
  if (a.page && a.page !== page) goPage(a.page);
  if (a.compare) goPage("compare", a.compare);
  if (a.tab) tab(a.tab);
  if (a.guide) guide(a.guide);
  if (a.mode) setMode(a.mode);
  if (a.go) {
    if (dialog.open) dialog.close();
    jump(+a.go);
  }
  if (a.prompt !== undefined) ask(a.prompt);
  if (a.load) load(a.load);
  if (a.remove) removeRun(a.remove);
});
const art = {
  Knee: '<path d="m9 3 8 10-9 10h5M11 8l-5 4 5 4"/><circle cx="17" cy="13" r="2" fill="white"/>',
  Hip: '<path d="M8 3 7 15l12 3M7 15l-3 9M12 9q5 1 4 5"/><circle cx="7" cy="15" r="2" fill="white"/>',
  Elbow: '<path d="m6 4 3 16 11-9M10 10q4 0 5 3"/><circle cx="9" cy="20" r="2" fill="white"/>',
};
$("joints").innerHTML = Object.entries(joints)
  .map(
    ([k, n]) =>
      `<div class="row"><span class="joint"><svg viewBox="0 0 24 26">${art[k]}</svg>${n}</span>${both.map((s) => `<div class="reading"><strong id="${s + k}"></strong><div class="bar"><b id="b${s + k}" class="${s}"></b></div></div>`).join("")}</div>`,
  )
  .join("");
function tab(t) {
  if (d && page === "lab") {
    const url = new URL(location.href);
    if (url.searchParams.has("run")) url.searchParams.set("run", d.id);
    if (t === "coach") url.searchParams.set("coach", "1");
    else url.searchParams.delete("coach");
    if (url.href !== location.href) window.history.replaceState(null, "", url.href);
  }
  all("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === t));
  $("live").hidden = t !== "live";
  $("coach").hidden = t !== "coach";
  if (t === "coach") {
    v.pause();
    chat();
  }
}
const links = [
  [
    [5, 7],
    [7, 9],
    [11, 13],
    [13, 15],
    [15, 24],
    [15, 20],
    [24, 20],
  ],
  [
    [6, 8],
    [8, 10],
    [12, 14],
    [14, 16],
    [16, 25],
    [16, 21],
    [25, 21],
  ],
  [
    [5, 6],
    [5, 11],
    [6, 12],
    [11, 12],
    [5, 0],
    [6, 0],
  ],
];
function drawSkeleton(n, ctx = $("bones").getContext("2d")) {
  const pts = d.frames[n],
    w = Math.max(2.5, Math.max(d.width, d.height) / 270);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  links.forEach((pairs, i) => {
    for (const [a, b] of pairs) {
      const A = pts[a],
        B = pts[b];
      if (A[2] < 0.3 || B[2] < 0.3) continue;
      ctx.beginPath();
      ctx.moveTo(A[0], A[1]);
      ctx.lineTo(B[0], B[1]);
      ctx.lineWidth = w + 2.8;
      ctx.strokeStyle = "#101b2bcc";
      ctx.stroke();
      ctx.lineWidth = w;
      ctx.strokeStyle = ["#ff602d", "#249cff", "#ffffff"][i];
      ctx.stroke();
    }
  });
  pts.slice(5, 17).forEach(([x, y, p]) => {
    if (p < 0.3) return;
    ctx.beginPath();
    ctx.arc(x, y, w, 0, 2 * Math.PI);
    ctx.fillStyle = "white";
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = "#152030";
    ctx.stroke();
  });
}
function setMode(m) {
  mode = m;
  player.classList.toggle("demo", d.demo);
  player.classList.toggle("skeleton", m === "skeleton");
  all("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  $("demoBadge").textContent =
    m === "skeleton"
      ? "RTMPose · 26 点"
      : d.demo
        ? "示例 · 原片含骨架"
        : m === "overlay"
          ? "RTMPose · 26 点"
          : "原始画面";
  update(frame);
}
function update(n) {
  frame = clamp(n);
  const f = d.angles[frame];
  for (const k in joints)
    for (const s of both) {
      const key = s + k;
      $(key).innerHTML = degrees(f[key]);
      $("b" + key).style.width = (f[key] || 0) / 1.8 + "%";
    }
  $("trunk").innerHTML = degrees(f.trunk);
  $("progress").value = frame;
  $("played").style.width = (frame / (d.frameCount - 1)) * 100 + "%";
  $("time").innerHTML = stamp(frame) + "<span>/ &nbsp;" + stamp(d.frameCount) + "</span>";
  $("counter").textContent = `第 ${frame + 1} / ${d.frameCount} 帧`;
  const c = $("bones").getContext("2d");
  c.clearRect(0, 0, d.width, d.height);
  if (mode !== "original") drawSkeleton(frame, c);
  all("#events .evrow").forEach((x) => x.classList.toggle("at", +x.dataset.go === frame));
  drawCursor();
}
function jump(n) {
  v.pause();
  update(n);
  v.currentTime = (frame + 0.18) / d.fps;
}
function toggle() {
  if (!d) return;
  if (!v.paused) {
    jump(frame);
    return;
  }
  if (frame >= d.frameCount - 1) jump(0);
  v.playbackRate = speed;
  v.play().catch((e) => {
    if (e.name !== "AbortError") toast("无法播放，请检查浏览器是否支持 H.264。");
  });
}
v.onplay = () => {
  $("play").innerHTML = icon("pause");
  $("play").ariaLabel = "暂停";
};
v.onpause = () => {
  $("play").innerHTML = icon("play");
  $("play").ariaLabel = "播放";
};
v.onended = () => update(d.frameCount - 1);
function sync(t, info) {
  if (!v.paused && d && !v.seeking) update(Math.floor((info?.mediaTime ?? v.currentTime) * d.fps + 0.001));
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(sync);
  else requestAnimationFrame(sync);
}
sync();
$("play").onclick = v.onclick = toggle;
$("prev").onclick = () => jump(frame - 1);
$("next").onclick = () => jump(frame + 1);
$("progress").oninput = (e) => jump(+e.target.value);
function setSpeed(s) {
  speed = s;
  v.playbackRate = s;
  $("speed").innerHTML = s + "×" + icon("chevron-down");
  $("speeds").hidden = true;
  $("speeds").innerHTML = [0.1, 0.25, 0.5, 1, 1.5, 2]
    .map((f) => `<button class="${s === f ? "active" : ""}">${f}×</button>`)
    .join("");
  all("#speeds button").forEach((b) => (b.onclick = () => setSpeed(parseFloat(b.textContent))));
}
setSpeed(0.5);
$("speed").onclick = () => {
  $("speeds").hidden = !$("speeds").hidden;
};
$("fullscreen").onclick = async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }
  if (!player.classList.contains("full") && player.requestFullscreen) {
    try {
      await player.requestFullscreen();
      return;
    } catch {}
  }
  player.classList.toggle("full");
};
document.onfullscreenchange = () =>
  ($("fullscreen").innerHTML = icon(document.fullscreenElement ? "minimize" : "maximize"));
document.addEventListener("keydown", (e) => {
  if (
    dialog.open ||
    page !== "lab" ||
    !d ||
    (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target !== $("progress"))
  )
    return;
  if (e.key === "Escape") player.classList.remove("full");
  if (!["ArrowRight", "ArrowLeft", " "].includes(e.key)) return;
  e.preventDefault();
  if (e.key === " ") toggle();
  else jump(frame + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 5 : 1));
});
function renderChart() {
  if (!d || page !== "lab") return;
  const c = $("curve"),
    w = c.clientWidth,
    h = c.clientHeight;
  if (!w || !h) return;
  const lo = 40,
    r = w - 16,
    t = 10,
    b = h - 29,
    key = $("chartType").value;
  const x = (i) => lo + ((r - lo) * i) / (d.frameCount - 1),
    y = (a) => b - ((b - t) * a) / 180;
  geo = { x, y, w, h, key, lo, r, b, t };
  let svg = "";
  for (const a of [0, 45, 90, 135, 180]) {
    svg += `<text x="0" y="${y(a) + 4}" fill="#89909d" font-size="11">${a}°</text><path d="M${lo} ${y(a)}H${r}" stroke="#e4e8ee" stroke-dasharray="${a === 0 ? "none" : "4 4"}"/>`;
  }
  let max = (d.frameCount - 1) / d.fps;
  let dt =
    [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 3, 5, 10, 15].find(
      (z) => max / z <= Math.max(4, Math.floor((r - lo) / 68)),
    ) || 15;
  for (let t = 0; t <= max + 0.00001; t += dt)
    svg += `<text x="${x(t * d.fps)}" y="${h - 3}" text-anchor="middle" fill="#89909d" font-size="11">${pretty(t)}s</text>`;
  for (const side of both) {
    let path = "",
      connected = false;
    d.angles.forEach((a, i) => {
      const val = a[side + key];
      if (val == null) {
        connected = false;
        return;
      }
      path += (connected ? "L" : "M") + x(i).toFixed(2) + " " + y(val).toFixed(2);
      connected = true;
    });
    svg += `<path fill="none" stroke="${side === "left" ? "#ff602d" : "#3086f9"}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" d="${path}"/>`;
  }
  c.innerHTML = svg + '<g id="cursor"></g>';
  drawCursor();
}
function drawCursor() {
  if (!geo || !$("cursor") || !d) return;
  const { x, y, b, key, t } = geo;
  $("cursor").innerHTML =
    `<path d="M${x(frame)} ${t - 6}V${b + 4}" stroke="#313944" stroke-dasharray="3 3"/>` +
    both
      .map((side) => {
        const a = d.angles[frame][side + key];
        return a == null
          ? ""
          : `<circle cx="${x(frame)}" cy="${y(a)}" r="4.7" fill="${side === "left" ? "#ff602d" : "#3086f9"}" stroke="white" stroke-width="2"/>`;
      })
      .join("");
}
function plotPos(e) {
  return clamp(
    ((e.clientX - $("plot").getBoundingClientRect().left - geo.lo) * (d.frameCount - 1)) / (geo.r - geo.lo),
  );
}
$("plot").onpointerdown = (e) => {
  if (geo) jump(plotPos(e));
};
$("plot").onpointermove = (e) => {
  if (!geo) return;
  const f = plotPos(e);
  if (e.buttons === 1) jump(f);
  const a = d.angles[f],
    h = $("hover");
  h.hidden = false;
  h.style.left = Math.min(geo.w - 123, geo.x(f) + 8) + "px";
  h.textContent =
    `第 ${f + 1} 帧 · ${pretty(f / d.fps)}s\n` +
    both.map((side) => sName(side) + "侧  " + (a[side + geo.key] ?? "—") + "°").join("\n");
};
$("plot").onpointerleave = () => {
  $("hover").hidden = true;
};
$("chartType").onchange = renderChart;
new ResizeObserver(renderChart).observe($("plot"));
function renderEvents() {
  $("count").textContent = d.events.length;
  $("eventsTitle").textContent = d.autoEvents ? "候选步态事件" : "步态事件";
  $("events").innerHTML =
    d.events
      .map(
        (e) =>
          `<button class="evrow" data-go="${e.frame}"><b class="dot ${e.side}"></b>${ename(e)}<div class="spacer"></div><small>第 ${e.frame + 1} 帧</small><time>${stamp(e.frame)}</time>${icon("chevron-right")}</button>`,
      )
      .join("") || '<p class="muted">未找到可靠的触地与离地组合。可在「校正」中逐帧添加。</p>';
  $("markers").innerHTML = d.events
    .map((e) => `<b style="left:${(100 * e.frame) / (d.frameCount - 1)}%"></b>`)
    .join("");
  const t = d.summary;
  $("timing").innerHTML =
    [
      ["步频", "步/分", t.cadence],
      ["支撑时间", "ms", t.contactMs],
      ["腾空时间", "ms", t.flightMs],
    ]
      .map(([n, u, v]) => `<div>${n} · ${u}<strong>${v ?? "—"}</strong></div>`)
      .join("") +
    `<p>${d.demo ? "屏幕翻拍无法确认真实运动时长，示例仅供回看。导入原片并确认采样帧率后可查看计时。" : esc((d.timing ? "实际采样率 " + pretty(d.sampleFps) + " fps。" : "") + d.warnings.join(" "))}</p>`;
  $("clock").innerHTML = icon("sliders-horizontal") + (d.demo ? "计时说明" : "设置时基");
}
function fill() {
  $("stage").innerHTML = esc(d.stage) + icon("chevron-down");
  $("meta").innerHTML =
    icon("file-video") +
    "<span>" +
    esc(d.name) +
    "</span><b></b>" +
    d.width +
    " × " +
    d.height +
    "<b></b>" +
    pretty(d.fps) +
    " FPS<b></b>" +
    d.frameCount +
    " 帧";
  $("quality").innerHTML = d.summary.quality + "<small>%</small>";
  renderEvents();
  renderChart();
  update(frame);
  chat();
}
async function load(id, fallback = true) {
  const token = ++loading;
  try {
    const result = await api("/api/runs/" + id);
    if (token !== loading) return;
    v.pause();
    d = result;
    localStorage.runId = id;
    page = "lab";
    window.compareView?.stop();
    layout();
    $("error").hidden = true;
    $("bones").width = d.width;
    $("bones").height = d.height;
    $("progress").max = d.frameCount - 1;
    frame = d.start;
    tab("live");
    v.onloadedmetadata = () => jump(d.start);
    v.src = root() + "/video";
    v.playbackRate = speed;
    $("events").scrollTop = 0;
    $("question").value = "";
    setMode(d.demo ? "original" : "overlay");
    const review = firstReview.attach(d);
    fill();
    await review;
  } catch (e) {
    if (token !== loading) return;
    if (fallback && id !== "demo") {
      return load("demo", false);
    }
    const records = await api("/api/runs").catch(() => []);
    if (token !== loading) return;
    if (records.length && id === "demo" && records[0].id !== id) return load(records[0].id, false);
    $("error").hidden = false;
    $("meta").textContent = "本机工作台";
    $("error").textContent = records.length
      ? e.message
      : "点「导入视频」开始分析，建议使用侧面全身入镜的跑步片段。";
    layout();
  }
}
function layout() {
  const lab = page === "lab";
  const comparing = page === "compare";
  $("history").hidden = page !== "history";
  $("cpCoach").hidden = $("compare").hidden = $("compareShot").hidden = !comparing;
  const url = new URL(location.href);
  if (comparing) url.searchParams.set("view", "compare");
  else url.searchParams.delete("view");
  if (url.href !== location.href) window.history.replaceState(null, "", url.href);
  document.title = "SprintAI · " + (comparing ? "动作对比" : lab ? "短跑技术分析" : "训练记录");
  $("lab").hidden = !lab || !d;
  $("stage").hidden = $("export").hidden = !lab || !d;
  $("title").textContent = comparing ? "动作对比" : lab ? "短跑技术分析" : "训练记录";
  all("[data-page]").forEach((b) => b.classList.toggle("active", b.dataset.page === page));
}
async function goPage(p, chosen) {
  ++loading;
  window.compareView?.stop();
  page = p;
  layout();
  v.pause();
  if (page === "compare") {
    await window.compareView.open(chosen);
    return;
  }
  if (page === "lab") {
    if (d) fill();
    else load(localStorage.runId || "demo");
    return;
  }
  try {
    const items = await api("/api/runs");
    if (page !== "history") return;
    $("meta").textContent = `本机已保存 ${items.length} 段视频，含内置示例`;
    $("history").innerHTML = items
      .map(
        (a) =>
          `<div class="record card"><img src="/api/runs/${a.id}/cover" alt=""><span><strong>${esc(a.name)}</strong><small>${a.stage} · ${pretty(a.fps)} FPS · ${a.frameCount} 帧 · ${a.id === "demo" ? "内置示例" : new Date(a.created * 1000).toLocaleString("zh-CN")}</small></span><button class="btn" data-compare="${a.id}">${icon("columns-2")}对比</button><button class="btn" data-load="${a.id}">打开分析</button>${a.id === "demo" ? "" : `<button aria-label="删除记录" class="danger" data-remove="${a.id}">${icon("trash-2")}</button>`}</div>`,
      )
      .join("");
  } catch (e) {
    showError(e);
  }
}
function removeRun(id) {
  modal(
    "删除这条训练记录？",
    "<p>本机保存的分析视频、角度数据和问答将一并删除，无法恢复。不会改动你导入前的原始文件。</p>" +
      foot("删除"),
  );
  $("ok").onclick = async () => {
    try {
      await api("/api/runs/" + id, "DELETE");
      if (d?.id === id) {
        localStorage.runId = "demo";
        d = null;
        v.removeAttribute("src");
        v.load();
      }
      dialog.close();
      goPage("history");
    } catch (e) {
      showError(e);
    }
  };
}
const stages = (selected) =>
  `<label class="field">技术阶段<select id="stageInput">${["途中跑", "加速跑", "起跑", "冲刺跑"].map((s) => `<option ${s === selected ? "selected" : ""}>${s}</option>`).join("")}</select></label>`;
function importDialog(file, target = 1) {
  if (busy) return;
  const comparing = page === "compare";
  modal(
    comparing ? "导入对比视频" : "导入训练视频",
    `<label class="dropzone" id="zone">${icon("cloud-upload")}<strong id="uploadName">点击选择或拖入视频</strong><span class="muted">MP4、MOV、WebM、AVI · 最大 500 MB</span><input id="file" type="file" accept="video/*,.mov,.avi" hidden></label>${comparing ? '<label class="field">导入位置<select id="targetSlot"><option value="0">A · 主视频</option><option value="1">B · 参考视频</option></select></label>' : ""}${stages("途中跑")}${firstReview.optionsUI()}<p>单人侧面、全身清楚入镜。最长 60 秒，最多 3600 帧。建议 120 fps 原片不超过 30 秒，240 fps 不超过 15 秒。</p><p>本机分析并保存无声副本，源文件保持不变。</p>${foot("开始分析")}`,
  );
  function choose(f) {
    if (f) file = f;
    $("uploadName").textContent = file?.name || "点击选择或拖入视频";
    $("ok").disabled = !file || file.size > 500 * 1024 * 1024;
    $("formError").textContent = file && $("ok").disabled ? "文件过大，请剪辑后再试。" : "";
  }
  firstReview.bindOptions();
  if (comparing) $("targetSlot").value = target;
  choose(file);
  $("file").onchange = (e) => choose(e.target.files[0]);
  $("ok").onclick = async () => {
    if (comparing) target = +$("targetSlot").value;
    const data = new FormData();
    data.append("file", file);
    data.append("stage", $("stageInput").value);
    if ($("reviewEngine")) data.append("reviewOptions", JSON.stringify(firstReview.options()));
    modal(
      "正在本机分析",
      `<div class="wrapall">${esc(file.name)}</div><div class="load"><b id="jobProgress" style="width:1%"></b></div><p id="jobText">正在读取视频…</p>`,
      true,
    );
    try {
      const { id } = await api("/api/runs", "POST", data);
      let overviewFailed = false;
      for (;;) {
        await new Promise((r) => setTimeout(r, 550));
        const job = await api("/api/jobs/" + id);
        if (job.state === "done") {
          overviewFailed = !!job.overviewFailed;
          break;
        }
        if (job.state === "error") throw Error(job.label);
        $("jobText").textContent = job.label;
        $("jobProgress").style.width = job.progress + "%";
      }
      busy = false;
      dialog.close();
      if (comparing) await window.compareView.replace(target, id);
      else {
        await load(id);
        if (d?.id === id && firstReview.applicable()) tab("coach");
      }
      toast(
        overviewFailed
          ? "动捕已保存。总评未能启动，请在 AI 教练里点生成分析。"
          : "动捕已完成，已保存到本机训练记录",
      );
    } catch (e) {
      modal("未完成分析", `<p>${esc(e.message)}</p>${foot("重新选择")}`);
      $("ok").onclick = () => importDialog(null, target);
    }
  };
}
$("import").onclick = () => importDialog();
document.ondragover = (e) => {
  if (e.dataTransfer.types.includes("Files")) {
    e.preventDefault();
    if (!busy && !dialog.open) $("drop").hidden = false;
  }
};
document.ondragleave = (e) => {
  if (!e.relatedTarget) $("drop").hidden = true;
};
document.ondrop = (e) => {
  e.preventDefault();
  $("drop").hidden = true;
  if (e.dataTransfer.files[0] && !busy) importDialog(e.dataTransfer.files[0]);
};
const resetNote = () =>
  d.messages.length ? "<p>保存改动会清空基于旧数据的教练问答，请先导出需要保留的内容。</p>" : "";
async function edit(change) {
  const current = d;
  try {
    if (asking) throw Error("教练还在生成答复，请稍后再修改记录。");
    const payload = {
      revision: d.revision,
      events: d.autoEvents ? null : d.events,
      timing: d.timing,
      sampleFps: d.sampleFps,
      stage: d.stage,
      ...change,
      messageRevision: d.messages.at(-1)?.uid || "",
    };
    if (!payload.timing) payload.sampleFps = d.fps;
    if (
      payload.stage === d.stage &&
      payload.timing === d.timing &&
      payload.sampleFps === d.sampleFps &&
      JSON.stringify(payload.events) === JSON.stringify(d.autoEvents ? null : d.events)
    ) {
      dialog.close();
      return;
    }
    const path = root();
    const fresh = await api(path);
    if (current !== d) return;
    if (JSON.stringify(fresh.messages) !== JSON.stringify(d.messages))
      throw Error("有新教练答复，请刷新后查看或导出，再修改记录。");
    const next = await api(path, "PUT", payload);
    if (current !== d) return;
    d = next;
    dialog.close();
    firstReview.attach(d);
    fill();
    toast("已重新计算并保存");
  } catch (e) {
    showError(e);
  }
}
$("stage").onclick = () => {
  modal(
    "标注技术阶段",
    stages(d.stage) +
      "<p>阶段由你选择，用于训练记录和教练提问。足部事件检测主要适合途中跑，其他阶段请逐帧核对。</p>" +
      resetNote() +
      foot("保存"),
  );
  $("ok").onclick = () => {
    if (d.stage === $("stageInput").value) dialog.close();
    else edit({ stage: $("stageInput").value });
  };
};
$("clock").onclick = () => {
  if (d.demo) {
    guide("timing");
    return;
  }
  modal(
    "设置真实采样帧率",
    `<p>文件按 ${pretty(d.fps)} fps 播放。只有每一帧都对应等间隔的真实运动时刻时才能计时。慢放文件保留全部原始帧时，请填写拍摄帧率。</p>
 <label class="field">采样帧率 (fps)<input id="rate" type="number" min="1" max="1000" step="any" value="${d.sampleFps}"></label>
 <label><input id="confirmed" type="checkbox" ${d.timing ? "checked" : ""}> 我确认此片段未丢帧、补帧或局部变速，采样率正确</label>
 <p style="margin-top:12px">取消勾选可关闭计时。步频需要连续交替触地，精细时长还要求至少 100 fps 及两段有效区间。</p>${resetNote()}${foot("应用")}`,
  );
  $("ok").onclick = () => {
    const timing = $("confirmed").checked,
      sampleFps = timing ? +$("rate").value : d.fps;
    if (sampleFps < 1 || sampleFps > 1000) {
      $("formError").textContent = "请填写有效的采样帧率。";
      return;
    }
    edit({ timing, sampleFps });
  };
};
function correct(index = -1) {
  const e = d.events[index] || { frame, side: "left", type: "contact" };
  modal(
    "校正步态事件",
    `<p>${d.autoEvents ? "当前为自动候选。" : "当前为人工标记。"}先点下方帧号回看鞋底接触或离地的位置，再将当前帧加入列表。</p>
 <div class="split"><label class="field">视频帧号<input id="fno" type="number" min="1" max="${d.frameCount}" value="${e.frame + 1}"></label>
 <label class="field">侧别<select id="footSide"><option value="left">左脚</option><option value="right">右脚</option></select></label>
 <label class="field">事件<select id="evType"><option value="contact">触地</option><option value="off">离地</option></select></label></div>
 <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px"><button class="btn small primary" id="evSave">${index < 0 ? "添加事件" : "保存修改"}</button>${index >= 0 ? '<button class="link" id="cancelEv">取消修改</button>' : ""}<div class="spacer"></div><button class="link" id="resetEv">${icon("rotate-ccw")}恢复自动</button></div>
 ${resetNote()}<div class="scroll">${d.events.map((a, i) => `<div class="evrow"><b class="dot ${a.side}"></b>${ename(a)}<button class="link" data-go="${a.frame}">第 ${a.frame + 1} 帧</button><div class="spacer"></div><button data-alter="${i}" class="link">修改</button><button class="danger" aria-label="删除第 ${a.frame + 1} 帧标记" data-del="${i}">${icon("trash-2")}</button></div>`).join("")}</div>`,
  );
  $("footSide").value = e.side;
  $("evType").value = e.type;
  $("evSave").onclick = () => {
    const ev = { frame: +$("fno").value - 1, side: $("footSide").value, type: $("evType").value };
    if (!Number.isInteger(ev.frame) || ev.frame < 0 || ev.frame >= d.frameCount) {
      $("formError").textContent = "帧号超出视频范围。";
      return;
    }
    const events = d.events.filter((_, i) => i !== index);
    events.push(ev);
    edit({ events });
  };
  if (index >= 0) $("cancelEv").onclick = () => correct();
  $("resetEv").onclick = () => edit({ events: null });
  all("[data-alter]").forEach((b) => (b.onclick = () => correct(+b.dataset.alter)));
  all("[data-del]").forEach(
    (b) => (b.onclick = () => edit({ events: d.events.filter((_, i) => i !== +b.dataset.del) })),
  );
}
$("fix").onclick = () => correct();
const origins = new Map();
function originBanner() {
  const id = guidance.isCopy(d),
    node = $("originAlert");
  node.hidden = !id;
  if (!id) return;
  const draw = () => {
    if (guidance.isCopy(d) === id)
      node.innerHTML =
        "这可能是带有骨架的导出片，重复识别会影响读数。" +
        (origins.get(id) ? `<a href="/?run=${id}&coach=1">回到原片</a>` : "请优先看原片。");
  };
  draw();
  if (!origins.has(id)) {
    origins.set(id, false);
    api("/api/runs")
      .then((list) => {
        origins.set(
          id,
          list.some((x) => x.id === id),
        );
        draw();
      })
      .catch(() => {});
  }
}
function chat() {
  if (!d) return;
  const c = $("chat"),
    seg = segmentTool.read(d);
  originBanner();
  $("coachTools").innerHTML =
    `${firstReview.controls()}<button data-prompt="我的步频是多少？">${d.timing && d.summary.cadence ? d.summary.cadence + " 步/分" : "看步频"}</button>${d.demo ? "" : `<button class="calibrate" id="calibrate">${seg ? seg.mps.toFixed(2) + " m/s · 重新标定" : "标定速度"}</button>`}`;
  if ($("calibrate")) $("calibrate").onclick = () => segmentTool.open(() => chat());
  const rows =
    d.messages.map((m, i) => guidance.localRows(d, i) + reports.history(m, i)).join("") +
    guidance.localRows(d, d.messages.length);
  c.innerHTML =
    (rows || "<p>可以问具体动作。点帧号直接回放。</p>") +
    (asking
      ? `<p class="askWait">${esc(engines.pending())}</p>`
      : `<div class="qs">${["换腿时我需要把一条腿抬得更高吗？", "如何改善落脚位置？", "摆臂怎么练？", "如何改善支撑期屈膝？", "分析当前帧", "下一次怎么拍？"].map((q) => `<button data-prompt="${q}">${q}</button>`).join("")}</div>`);
  $("runCoach").disabled = $("enginePick").disabled = $("ask").querySelector("button").disabled = asking;
  firstReview.bind();
  const latest = c.querySelectorAll(".q");
  if (asking) c.scrollTop = c.scrollHeight;
  else if (latest.length) c.scrollTop = latest[latest.length - 1].offsetTop - c.offsetTop - 8;
}
async function ask(question) {
  if (asking || !d) return;
  const qs = question.trim(),
    current = d,
    base = root(),
    here = frame,
    engine = engines.payload(),
    input = $("question");
  if (/sk-[\w.-]{12,}/i.test(qs)) {
    input.value = "";
    toast("请在教练设置中填写密钥，勿粘贴到问题框。");
    return;
  }
  v.pause();
  firstReview.showThread();
  const local = guidance.localAnswer(qs, d);
  if (input.value.trim() === qs) input.value = "";
  if (local) {
    guidance.showLocal(d, qs, local);
    chat();
    return;
  }
  asking = true;
  chat();
  const same = () => current.id === d?.id && current.revision === d.revision;
  try {
    const req = await guidance.prepare(current, {
      ...engine,
      question: qs,
      frame: here,
      revision: current.revision,
    });
    const reason = req.local || req.preview?.local;
    if (reason) {
      if (same()) guidance.showLocal(d, qs, reason);
      return;
    }
    if (!same()) return;
    const msgs = await api(base + "/coach", "POST", req.body);
    if (same()) d.messages = msgs;
  } catch (e) {
    showError(e);
    if (same() && !input.value) input.value = qs;
  } finally {
    asking = false;
    chat();
  }
}
$("ask").onsubmit = (e) => {
  e.preventDefault();
  const val = $("question").value.trim();
  if (val) ask(val);
};
const tips = {
  angles: [
    "角度怎么算？",
    "膝、髋、肘内角由同侧三个点计算。膝关节伸直时接近 180°。躯干倾角取双髋中点到双肩中点与画面竖直方向的夹角，不区分前后。",
    "左、右按运动员身体标注。曲线使用平滑后的二维角度，置信度过低会留下空缺。双腿交叉、遮挡和镜像可能造成左右互换。",
    "有效帧占比表示能同时计算双膝与躯干角度的帧数占比，不能衡量识别准确率。",
  ],
  events: [
    "怎样复核步态事件？",
    "自动标记来自脚跟和脚趾的低位轨迹，只作为候选。单击事件定位后，用方向键前后逐帧核对。",
    "以鞋底首次可见接触跑道为触地，首次完全离开跑道为离地。点击「校正」添加、修改或删除标记。脚被挡住时可保留缺失。",
    "同侧触地到离地为支撑，相邻异侧的离地到触地为腾空。画面接触和测力台读数可能不一致。",
  ],
  timing: [
    "计时需要什么条件？",
    "内置视频为屏幕翻拍，画面中的彩色骨架已存在，30 fps 是文件播放帧率，无法还原运动员真实用时。",
    "请导入固定机位的单人侧面原片，推荐 120 或 240 fps。确认采样率后，步频至少需要三次交替触地。支撑与腾空时间要求至少 100 fps 和两段有效区间。",
    "自动检测和角度测量尚未经过独立精度验证，结果用于技术复核。",
  ],
};
function guide(which) {
  if (page === "compare" && !which) {
    window.compareView.guide();
    return;
  }
  if (tips[which]) {
    const [title, ...lines] = tips[which];
    modal(title, lines.map((x) => "<p>" + x + "</p>").join(""));
    return;
  }
  modal(
    "使用指南",
    `<h3>先看示例，再导入原片</h3><p>样片自带彩色线条。点「纯骨架」可单独查看本机模型的识别结果。「叠加」会同时保留原画中的线条。</p><p>选择单人、全身入镜的侧跑片段。空格播放或暂停，← → 逐帧移动，Shift 配合方向键移动 5 帧。点击曲线和步态事件可以定位视频。</p><p>在「AI 教练」生成报告或提问。核实帧号和数据后再采用建议。修改事件或时基会重算数据并清空原问答。</p>
 ${Object.entries(tips)
   .map(
     ([k, [t]]) =>
       `<button data-guide="${k}" class="tool">${icon("info")}<span>${t}</span>${icon("chevron-right")}</button>`,
   )
   .join("")}
 <div class="foot"><button class="btn" data-close data-load="demo">打开示例视频</button></div>`,
  );
}
$("guide").onclick = () => guide();
$("health").onclick = () => engines.settings();
function download(blob, ext) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "SprintAI-" + d.id + "." + ext;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function csv() {
  const rows = [
    [
      "帧号",
      "视频秒数",
      "运动秒数（已确认）",
      "左膝°",
      "右膝°",
      "左髋°",
      "右髋°",
      "左肘°",
      "右肘°",
      "躯干°",
      "事件",
    ],
  ];
  const ev = new Map();
  for (const e of d.events) ev.set(e.frame, [...(ev.get(e.frame) || []), ename(e)]);
  d.angles.forEach((a, i) =>
    rows.push([
      i + 1,
      (i / d.fps).toFixed(6),
      d.timing ? (i / d.sampleFps).toFixed(6) : "",
      a.leftKnee,
      a.rightKnee,
      a.leftHip,
      a.rightHip,
      a.leftElbow,
      a.rightElbow,
      a.trunk,
      ev.get(i)?.join(" / "),
    ]),
  );
  download(
    new Blob(["\ufeff" + rows.map((row) => row.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }),
    "csv",
  );
}
async function printReport() {
  if (firstReview.current()) return firstReview.print();
  const s = d.summary,
    c = document.createElement("canvas");
  c.width = d.width;
  c.height = d.height;
  const ctx = c.getContext("2d");
  if (mode !== "skeleton") ctx.drawImage(v, 0, 0, c.width, c.height);
  else {
    ctx.fillStyle = "#182336";
    ctx.fillRect(0, 0, c.width, c.height);
  }
  if (mode !== "original") drawSkeleton(frame, ctx);
  $("print").innerHTML =
    `<h1>SprintAI · ${d.stage}技术复核</h1><p>${esc(d.name)} ｜ ${d.frameCount} 帧 ｜ ${pretty(d.fps)} fps ｜ ${d.timing ? "已确认 " + pretty(d.sampleFps) + " fps 采样" : "未确认计时"} ｜ ${d.model}</p>
 <img alt="分析帧"><p>第 ${frame + 1} 帧，左膝 ${degrees(d.angles[frame].leftKnee)}，右膝 ${degrees(d.angles[frame].rightKnee)}，躯干倾角 ${degrees(d.angles[frame].trunk)}。</p>
 <h2>全片汇总</h2><p>双膝与躯干同时可用 ${s.quality}%。最小膝内角左 ${degrees(s.leftKnee)}、右 ${degrees(s.rightKnee)}，躯干倾角中位数 ${degrees(s.trunk)}。<br>步频 ${s.cadence ?? "—"} 步/分，支撑 ${s.contactMs ?? "—"} ms，腾空 ${s.flightMs ?? "—"} ms。</p>
 <p>${d.demo ? "本例为带骨架的屏幕翻拍，仅作演示。" : ""}${esc(d.warnings.join(" "))}单机位二维估计，遮挡可能使左右互换，空白项表示依据不足。</p>
 <h2>${d.autoEvents ? "候选" : "人工校正"}步态事件</h2><p>${d.events.map((e) => ename(e) + " · 第 " + (e.frame + 1) + " 帧").join("　") || "暂无事件"}</p>
 ${reportGraph(d, {}, { print: true })}`;
  const im = $("print").querySelector("img");
  im.src = c.toDataURL("image/jpeg", 0.9);
  await im.decode();
  window.print();
}
$("export").onclick = () => {
  const choices = [
    [
      "file-text",
      "打印分析报告 / 保存 PDF",
      firstReview.current()
        ? "本次总评、同帧对照图、角度曲线和参考资料，不含问答记录"
        : "包含当前画面、关节角度曲线及步态事件",
    ],
    ["file-spreadsheet", "逐帧数据 CSV", "每帧的双侧关节角度及事件标记"],
    ["file-json", "完整数据 JSON", "26 个关键点、置信分数、角度和标记，帧号从 0 起"],
    ["video", "骨架叠加视频 MP4", "按文件播放速度导出，无音轨。示例仍保留原有画线"],
    ["person-standing", "纯骨架视频 MP4", "仅保留本机识别的动作，隐藏原片和背景"],
  ];
  modal(
    "导出结果",
    choices
      .map(
        ([ic, label, desc], i) =>
          `<button class="tool" id="out${i}">${icon(ic)}<span>${label}<small>${desc}</small></span>${icon("download")}</button>`,
      )
      .join(""),
  );
  $("out0").onclick = () => {
    dialog.close();
    printReport().catch(showError);
  };
  $("out1").onclick = () => {
    csv();
    dialog.close();
  };
  $("out2").onclick = () => {
    download(new Blob([JSON.stringify(d)], { type: "application/json" }), "json");
    dialog.close();
  };
  $("out3").onclick = () => renderVideo(false);
  $("out4").onclick = () => renderVideo(true);
  async function renderVideo(plain) {
    modal("正在导出视频", "<p>本机正在逐帧绘制骨架，请稍候。</p>", true);
    try {
      const r = await fetch(root() + "/render?plain=" + plain);
      if (!r.ok) throw Error("视频生成失败，请检查磁盘剩余空间。");
      download(await r.blob(), plain ? "motion.mp4" : "mp4");
      dialog.close();
    } catch (e) {
      modal("导出失败", "<p>" + esc(e.message) + "</p>");
    } finally {
      busy = false;
    }
  }
};
document.addEventListener("DOMContentLoaded", async () => {
  await Promise.all([guidance.ready, engines.sync().catch(() => $("health").classList.add("off"))]);
  const params = new URLSearchParams(location.search);
  const startCompare = params.get("view") === "compare";
  const target = params.get("run");
  if (startCompare) await goPage("compare");
  else {
    layout();
    await load(/^(?:demo|[a-f0-9]{16})$/.test(target) ? target : localStorage.runId || "demo");
    if (d && params.get("coach") === "1") tab("coach");
    if (d && params.get("report") === "overview" && firstReview.applicable()) firstReview.full();
    else if (d && params.has("report")) reports.show(params.get("report"));
    if (params.get("library") === "1") library();
  }
  if (params.get("settings") === "1") {
    const cleaned = new URL(location.href);
    cleaned.searchParams.delete("settings");
    window.history.replaceState(null, "", cleaned.href);
    await engines.settings("openai");
  }
});
