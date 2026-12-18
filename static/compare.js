"use strict";
// A comparison is an independent view. No source data or saved annotations are modified.
window.compareView = (() => {
  const S = window.SprintAlign,
    host = $("compare"),
    L = ["A", "B"],
    colors = ["#ff6434", "#38a1ff"];
  const val = (n) => (n == null ? "—" : n.toFixed(1) + "°"),
    pct = (n) => Math.max(0, Math.min(1, n));
  const option = (value, text) => `<option value="${esc(value)}">${esc(text)}</option>`;
  const tag = (k) => `<b class="cp-tag slot${k}">${L[k]}</b>`;
  const button = (id, ic, label, title = label) =>
    `<button id="${id}" type="button" title="${title}" aria-label="${title}">${icon(ic)}${label ? `<span>${label}</span>` : ""}</button>`;
  const options = (id, name, rows) =>
    `<label class="cp-select"><select id="${id}" aria-label="${name}">${rows.map(([key, name]) => option(key, name)).join("")}</select>${icon("chevron-down")}</label>`;
  let rec = [],
    runs = [],
    videos = [],
    ids = [],
    requested = [],
    displayed = null,
    gen = 0,
    stat,
    tab = "split",
    follow = true,
    showBones = true,
    mirror = false,
    back = false;
  let align = "phase",
    timeline,
    anchors = [],
    tick = 0,
    points = [],
    side = "left",
    joint = "Knee",
    loop = true,
    rate = 0.25,
    play = false,
    raf,
    scheduled = 0,
    painted = -1,
    reading = false;
  let alpha = 0.78,
    zoom = 1,
    hand = false,
    hasPhase = false,
    geometry,
    locked = false,
    watch;
  const measure = ["Knee", "Hip", "Elbow", "trunk"];
  function slot(i) {
    return `<div class="cp-source">${tag(i)}
      <div class="cp-file"><select id="cpFile${i}" aria-label="选择视频 ${L[i]}"></select><span id="cpName${i}"></span>${icon("chevron-down")}</div>
      <small id="cpFps${i}"></small>
      <div class="cp-adjust">
       ${button("cpSub" + i, "chevron-left", "", "仅 " + L[i] + " 后退一帧")}
       <input id="cpFrame${i}" inputmode="numeric" aria-label="视频 ${L[i]} 帧号" title="输入帧号并回车，单独调整 ${L[i]}"><small id="cpTotal${i}"></small>
       ${button("cpAdd" + i, "chevron-right", "", "仅 " + L[i] + " 前进一帧")}
      </div>
     </div>`;
  }
  function build() {
    host.innerHTML = `<div id="cpPanel" class="card">
      <div class="cp-top">
        <div class="cp-seg"><button data-cp-view="split">${icon("columns-2")}分屏对比</button><button data-cp-view="mix">${icon("layers-2")}骨骼重叠</button></div>
        <div class="cp-tools">
        ${button("cpBones", "person-standing", "骨骼线")}${button("cpFollow", "scan", "跟随放大", "按身形缩放并跟随髋部")}
        ${button("cpBack", "image-down", "原片背景", "在 A 原片上叠加两套骨架")}
        <label class="cp-slider" id="cpOpacity">B 不透明度<input aria-label="B 骨架不透明度" type="range" id="cpAlpha" min="12" max="100" value="78"></label>
        ${button("cpFlip", "flip-horizontal-2", "镜像 B", "仅翻转 B 的画面和骨骼，不交换左右标签")}
        ${button("cpAlign", "sliders-horizontal", "对齐设置")}
        </div>
      </div>
      <div class="cp-slots">${slot(0)}${button("cpSwap", "arrow-right-left", "", "交换 A 和 B")}${slot(1)}</div>
      <div id="cpScreen" class="cp-screen">
        <canvas id="cpCanvas" aria-label="两段短跑视频的当前对比画面"></canvas>
        <span id="cpPending">正在准备同步画面…</span>
      </div>
      <div class="cp-bar">
        <div id="cpSeek" class="cp-seek"><div class="cp-track"><div id="cpPlayed"></div><div id="cpMarks"></div></div><input id="cpRange" type="range" min="0" max="100" aria-label="同步进度"></div>
        <div class="cp-transport">
        ${button("cpPlay", "play", "", "同步播放或暂停（空格）")}${button("cpPrev", "step-back", "", "同步后退（←）")}${button("cpNext", "step-forward", "", "同步前进（→）")}
        <span id="cpProgress"></span>
        <div class="spacer"></div>
        ${button("cpHome", "crosshair", "回到对齐点")}${button("cpLoop", "repeat-2", "", "循环播放")}
        ${options(
          "cpSpeed",
          "播放速度",
          [0.1, 0.25, 0.5, 1, 1.5, 2].map((s) => [s, s + "×"]),
        )}
        ${button("cpFull", "maximize", "", "全屏对比")}
      </div></div>
      <div class="cp-sync">
        ${options("cpMode", "同步模式", [
          ["phase", "步态同步"],
          ["time", "时间同步"],
          ["frame", "逐帧同步"],
        ])}
        <span id="cpStatus"></span>
        <div id="cpKnots"></div>
        ${button("cpReset", "rotate-ccw", "自动对齐", "重新选择同侧候选事件并恢复自动镜像")}
      </div>
      <div id="cpFine" hidden>
       <div class="cp-line"><strong>手动选择两段视频的对应帧</strong><span class="spacer"></span>${button("cpDone", "check", "完成")}</div>
       <p>分别拖动滑块，或选择同一侧的触地、离地事件。当前两帧立即成为新的对齐点，原记录不变。</p>
       <div class="cp-options">${[0, 1].map((k) => `<label>${tag(k)}<input id="cpScrub${k}" aria-label="调整 ${L[k]} 的对齐点" type="range" min="0"><select aria-label="${L[k]} 步态事件" id="cpEvent${k}"></select></label>`).join("")}</div>
       <div class="cp-line"><label>骨架 B 比例 <input id="cpZoom" type="range" min="70" max="135" value="100"><span id="cpZoomValue">100%</span></label><small>仅影响重叠显示，角度仍取自原片</small></div>
      </div>
      </div>
      <div class="cp-bottom">
      <section class="card cp-chart">
       <div class="cp-line"><h2>角度对比曲线</h2><div class="legend"><span><b class="dot left"></b>视频 A</span><span><b class="dot right"></b>视频 B</span></div><span class="spacer"></span>
       ${options(
         "cpJoint",
         "曲线关节",
         measure.map((k) => [k, joints[k] || "躯干倾角"]),
       )}</div>
       <div id="cpPlot"><svg id="cpSvg" role="img" aria-label="同步位置对应的关节角度"></svg></div>
       <small id="cpHint"></small>
      </section>
      <section class="card cp-metrics">
       <div class="cp-line"><h2>当前角度差</h2><div class="spacer"></div><div class="cp-seg"><button data-cp-side="left">左侧</button><button data-cp-side="right">右侧</button></div></div>
       <div class="cp-values"><small>部位</small><small>${tag(0)} 视频 A</small><small>${tag(1)} 视频 B</small><small>A − B</small></div>
       ${measure.map((k) => `<button class="cp-values" data-cp-joint="${k}"><span>${joints[k] || "躯干倾角"}</span><span id="cp0${k}"></span><span id="cp1${k}"></span><span id="cpD${k}"></span></button>`).join("")}
      </section></div>
      <div class="cp-notes"><span>${icon("info")}<span id="cpNote"></span></span></div>`;
    $("cpSpeed").value = String(rate);
    [0, 1].forEach((k) => {
      $("cpFile" + k).onchange = (e) => (e.target.value === "+" ? pick(k) : replace(k, e.target.value));
      $("cpAdd" + k).onclick = () => manual(k, points[k] + 1);
      $("cpSub" + k).onclick = () => manual(k, points[k] - 1);
      const n = $("cpFrame" + k);
      n.onfocus = () => {
        stop();
        n.select();
      };
      n.onchange = () => {
        if (/^\d+$/.test(n.value)) manual(k, +n.value - 1);
        n.value = points[k] + 1;
      };
      n.onkeydown = (e) => {
        if (e.key === "Enter") n.blur();
      };
      $("cpScrub" + k).oninput = (e) => manual(k, +e.target.value);
      $("cpEvent" + k).onchange = (e) => {
        if (e.target.value !== "") manual(k, +e.target.value);
      };
    });
    all("[data-cp-view]").forEach(
      (b) =>
        (b.onclick = () => {
          tab = b.dataset.cpView;
          responsive();
          render();
        }),
    );
    all("[data-cp-side]").forEach(
      (b) =>
        (b.onclick = () => {
          side = b.dataset.cpSide;
          chart();
          refresh();
        }),
    );
    all("[data-cp-joint]").forEach(
      (b) =>
        (b.onclick = () => {
          joint = b.dataset.cpJoint;
          chart();
          refresh();
        }),
    );
    $("cpJoint").onchange = (e) => {
      joint = e.target.value;
      chart();
      refresh();
    };
    $("cpAlpha").oninput = (e) => {
      alpha = e.target.value / 100;
      render();
    };
    $("cpZoom").oninput = (e) => {
      zoom = e.target.value / 100;
      factors();
      render();
    };
    $("cpFlip").onclick = () => {
      mirror = !mirror;
      factors();
      render();
    };
    $("cpFollow").onclick = () => {
      follow = !follow;
      factors();
      render();
    };
    $("cpBack").onclick = () => {
      back = !back;
      factors();
      render();
    };
    $("cpBones").onclick = () => {
      showBones = !showBones;
      factors();
      render();
    };
    $("cpPlay").onclick = toggle;
    $("cpPrev").onclick = () => seek(tick - 1);
    $("cpNext").onclick = () => seek(tick + 1);
    $("cpCanvas").onclick = toggle;
    $("cpSpeed").onchange = (e) => {
      const again = play;
      stop();
      rate = +e.target.value;
      if (again) toggle();
    };
    $("cpMode").onchange = (e) => {
      stop();
      align = e.target.value;
      rebuild();
    };
    $("cpRange").oninput = (e) => seek(+e.target.value);
    $("cpHome").onclick = () => seek(0);
    $("cpLoop").onclick = () => {
      loop = !loop;
      factors();
    };
    $("cpSwap").onclick = () => select(ids[1], ids[0], true);
    $("cpReset").onclick = () => automatic();
    $("cpAlign").onclick = () => {
      stop();
      $("cpFine").hidden = !$("cpFine").hidden;
      factors();
    };
    $("cpDone").onclick = () => {
      $("cpFine").hidden = true;
      factors();
    };
    $("cpPlot").onpointerdown = (e) => {
      const bounds = $("cpPlot").getBoundingClientRect();
      seek(
        timeline.min +
          Math.round(
            pct((e.clientX - bounds.left - 42) / (bounds.width - 62)) * (timeline.max - timeline.min),
          ),
      );
    };
    $("cpPlot").onpointermove = (e) => {
      if (e.buttons === 1) $("cpPlot").onpointerdown(e);
    };
    $("cpFull").onclick = async () => {
      const root = $("cpPanel");
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (root.requestFullscreen && !root.classList.contains("cp-fs")) {
        try {
          await root.requestFullscreen();
          return;
        } catch {}
      }
      root.classList.toggle("cp-fs");
    };
    $("cpCoach").onclick = () => {
      stop();
      coachPair();
    };
    watch?.disconnect();
    watch = new ResizeObserver(() => {
      if (page === "compare" && timeline) {
        chart();
        render();
      }
    });
    watch.observe($("cpPlot"));
    watch.observe($("cpScreen"));
  }
  function factors() {
    const flags = {
      cpFlip: mirror,
      cpLoop: loop,
      cpAlign: !$("cpFine").hidden,
      cpFollow: follow,
      cpBones: showBones,
      cpBack: back,
    };
    for (const [id, flag] of Object.entries(flags)) $(id).setAttribute("aria-pressed", String(flag));
    $("cpZoomValue").textContent = Math.round(zoom * 100) + "%";
    $("cpZoom").value = zoom * 100;
    $("cpAlpha").value = alpha * 100;
    $("cpFollow").hidden = $("cpBones").hidden = tab === "mix";
    $("cpBack").hidden = $("cpOpacity").hidden = tab !== "mix";
    all("[data-cp-view]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cpView === tab));
  }
  function responsive() {
    $("cpPanel").classList.toggle("cp-mix", tab === "mix");
    factors();
  }
  function pick(k) {
    $("cpFile" + k).value = ids[k];
    importDialog(null, k);
  }
  async function open(chosen) {
    const check = ++gen;
    stop();
    locked = true;
    host.setAttribute("aria-busy", "true");
    $("cpCoach").disabled = $("compareShot").disabled = true;
    $("meta").textContent = "正在读取本机训练记录…";
    try {
      if (!S) throw Error("对齐模块未加载，请刷新。");
      const records = await api("/api/runs");
      if (page !== "compare" || check !== gen) return;
      rec = records;
      const valid = (id) => rec.some((r) => r.id === id);
      const a = [chosen, d?.id, ids[0], localStorage.runId, rec[0]?.id].find(valid);
      const first = a;
      if (!first) throw Error("请先导入视频。");
      const b =
        [ids[1], localStorage.compareB, rec.find((r) => r.id !== first)?.id].find(
          (x) => x !== first && valid(x),
        ) || first;
      if (!$("cpPanel")) build();
      await select(first, b);
    } catch (e) {
      if (check === gen && page === "compare") fail(e);
    }
  }
  function fail(e) {
    stop();
    watch?.disconnect();
    timeline = null;
    locked = false;
    host.removeAttribute("aria-busy");
    $("cpCoach").disabled = $("compareShot").disabled = true;
    $("meta").textContent = "暂时无法打开对比";
    host.innerHTML =
      '<div class="card cp-empty"><p>' +
      esc(e.message) +
      '</p><button class="btn" id="cpRetry">重新加载</button></div>';
    $("cpRetry").onclick = () => open();
  }
  async function replace(k, id) {
    if (page !== "compare") return;
    if (!$("cpPanel")) return open(id);
    // Build from the latest selection, even when the other slot is still loading.
    const pair = requested.slice();
    pair[k] = id;
    requested = pair;
    if (pair.some((value) => !rec.some((r) => r.id === value))) {
      // Only a newly imported record needs a refreshed list.
      const check = ++gen;
      stop();
      locked = true;
      host.setAttribute("aria-busy", "true");
      $("cpCoach").disabled = $("compareShot").disabled = true;
      try {
        const records = await api("/api/runs");
        if (check !== gen || page !== "compare") return;
        rec = records;
      } catch (e) {
        if (check === gen && page === "compare") fail(e);
        return;
      }
    }
    await select(...pair);
  }
  function makeVideo(id) {
    const el = document.createElement("video");
    el.preload = "auto";
    el.muted = true;
    el.playsInline = true;
    el.src = "/api/runs/" + id + "/video";
    return el;
  }
  async function select(a, b, swap = false) {
    stop();
    requested = [a, b];
    const check = ++gen;
    locked = true;
    host.setAttribute("aria-busy", "true");
    $("cpCoach").disabled = $("compareShot").disabled = true;
    try {
      const result = await Promise.all([a, b].map((id) => api("/api/runs/" + id)));
      if (check !== gen || page !== "compare") return;
      ids = [a, b];
      runs = result;
      localStorage.compareB = b;
      videos.forEach((x) => {
        x.removeAttribute("src");
        x.load();
      });
      videos = ids.map(makeVideo);
      reading = false;
      displayed = null;
      painted = -1;
      $("cpPending").textContent = "正在准备同步画面…";
      $("cpPending").hidden = false;
      [0, 1].forEach((k) => {
        const r = runs[k],
          file = $("cpFile" + k);
        file.innerHTML =
          option("+", "＋ 导入新视频…") +
          rec
            .map((item) =>
              option(
                item.id,
                item.name +
                  " · " +
                  (item.id === "demo" ? "示例" : new Date(item.created * 1000).toLocaleString("zh-CN")),
              ),
            )
            .join("");
        file.value = r.id;
        $("cpName" + k).textContent = r.name;
        file.title = r.name + " · " + r.stage;
        $("cpTotal" + k).textContent = "/ " + r.frameCount;
        $("cpFps" + k).textContent = pretty(r.fps) + " fps";
        $("cpScrub" + k).max = r.frameCount - 1;
        $("cpEvent" + k).innerHTML =
          option("", "选择事件") +
          r.events.map((e) => option(e.frame, ename(e) + " · " + (e.frame + 1))).join("");
      });
      $("cpNote").textContent = [
        a === b ? "同一视频的帧间对比，可切换任一视频。" : "",
        runs.some((r) => r.demo) ? "示例已带原始画线，翻拍仅供演示。" : "",
        runs[0].stage !== runs[1].stage ? "两段技术阶段不同，请谨慎解读。" : "",
        runs.some((r) => r.summary.quality < 50)
          ? "部分片段有效帧较少，请核对跟踪对象。"
          : "请核对人物与左右侧。",
        "镜像只改变画面朝向，曲线缺口表示该帧缺测。",
      ].join("");
      locked = false;
      host.removeAttribute("aria-busy");
      if (swap && anchors.length) {
        const prev = tick;
        anchors.reverse();
        zoom = 1;
        rebuild(prev);
      } else automatic(false);
    } catch (e) {
      if (check === gen && page === "compare") fail(e);
    }
  }
  function automatic(notify = true) {
    stop();
    hand = false;
    zoom = 1;
    alpha = 0.78;
    stat = S.pair(...runs);
    anchors = [stat.a, stat.b];
    const dirs = runs.map((r, k) => S.direction(r, anchors[k]));
    mirror = dirs[0] * dirs[1] === -1;
    align = "phase";
    side = runs[0].events.find((e) => e.frame === anchors[0])?.side || "left";
    rebuild();
    if (notify) toast(stat.matched ? "已重新匹配同侧步态事件" : "未找到同侧事件，请手动指定对齐点");
  }
  function manual(k, n) {
    stop();
    hand = true;
    anchors = points.slice();
    anchors[k] = Math.max(0, Math.min(runs[k].frameCount - 1, Math.round(n)));
    rebuild();
  }
  function rebuild(at = 0) {
    const ph = S.timeline(...runs, ...anchors, "phase");
    hasPhase = Boolean(ph);
    if (!ph && align === "phase") align = "time";
    timeline = align === "phase" ? ph : S.timeline(...runs, ...anchors, align);
    const t = timeline;
    $("cpMode").value = align;
    $("cpMode").options[0].disabled = !ph;
    $("cpRange").min = t.min;
    $("cpRange").max = t.max;
    const same = anchors.map((f, k) => runs[k].events.find((e) => e.frame === f)).map((e) => e && ename(e));
    const label = same[0] && same[0] === same[1] ? same[0] : hand ? "手动对齐" : "独立选帧";
    const basis =
      align === "phase"
        ? "按触地、离地分段同步"
        : align === "time"
          ? runs.every((r) => r.timing)
            ? "按采样时间同步"
            : "按播放时间同步"
          : "按相同帧数推进";
    $("meta").innerHTML =
      icon("link-2") +
      `${esc(basis)}<b></b>${esc(label)}<b></b>A ${anchors[0] + 1} 帧 &nbsp; / &nbsp; B ${anchors[1] + 1} 帧`;
    $("cpHint").textContent =
      align === "phase"
        ? "横轴为匹配片段的相对进度，不代表真实用时。点击曲线定位。"
        : "仅播放两段视频的公共区间。点击曲线定位，手动微调可修改对齐点。";
    const markers = t.knots || [];
    $("cpMarks").innerHTML = markers
      .map((m) => `<b style="left:${(100 * (m.t - t.min)) / Math.max(1, t.max - t.min)}%"></b>`)
      .join("");
    $("cpKnots").innerHTML =
      markers.length > 1
        ? markers
            .map(
              (m) =>
                `<button data-tick="${m.t}" title="A 第 ${m.a + 1} 帧 · B 第 ${m.b + 1} 帧">${esc(m.label)}</button>`,
            )
            .join("")
        : "";
    all("#cpKnots button").forEach((b) => (b.onclick = () => seek(+b.dataset.tick)));
    $("cpStatus").textContent =
      markers.length > 1 ? "同步标记" : !hasPhase ? "没有足够的对应事件，可手动调整" : "当前两帧为同步起点";
    $("cpPlay").disabled = t.min === t.max;
    responsive();
    chart();
    seek(at);
  }
  function seek(n, fromClock = false) {
    if (!timeline || locked) return;
    if (!fromClock) stop();
    tick = Math.max(timeline.min, Math.min(timeline.max, Math.round(n)));
    points = timeline.at(tick);
    $("cpRange").value = tick;
    const frac = (tick - timeline.min) / Math.max(1, timeline.max - timeline.min);
    $("cpPlayed").style.width = frac * 100 + "%";
    $("cpProgress").textContent = `${Math.round(frac * 100)}%`;
    $("cpPrev").disabled = tick <= timeline.min;
    $("cpNext").disabled = tick >= timeline.max;
    all("#cpKnots button").forEach((b) => b.classList.toggle("here", +b.dataset.tick === tick));
    points.forEach((n, k) => {
      $("cpFrame" + k).value = n + 1;
      $("cpScrub" + k).value = n;
      $("cpEvent" + k).value = runs[k].events.some((e) => e.frame === n) ? String(n) : "";
      $("cpSub" + k).disabled = n === 0;
      $("cpAdd" + k).disabled = n === runs[k].frameCount - 1;
    });
    render();
  }
  function stop() {
    play = false;
    cancelAnimationFrame(raf);
    if ($("cpPlay")) {
      $("cpPlay").innerHTML = icon("play");
      $("cpPlay").ariaLabel = "同步播放（空格）";
    }
  }
  function toggle() {
    if (play) {
      stop();
      return;
    }
    if (locked || !timeline || timeline.max === timeline.min) return;
    if (tick === timeline.max) seek(timeline.min);
    play = true;
    $("cpPlay").innerHTML = icon("pause");
    $("cpPlay").ariaLabel = "暂停对比";
    let start = tick,
      begin = performance.now();
    function step(now) {
      if (!play || page !== "compare") {
        stop();
        return;
      }
      const n = start + Math.floor(((now - begin) * timeline.hz * rate) / 1000);
      if (n > timeline.max) {
        if (!loop) {
          seek(timeline.max);
          return;
        }
        start = timeline.min;
        begin = now;
        seek(start, true);
      } else if (n !== tick && n >= start) seek(n, true);
      raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);
  }
  document.addEventListener("keydown", (e) => {
    if (
      page !== "compare" ||
      dialog.open ||
      locked ||
      !timeline ||
      (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target !== $("cpRange"))
    )
      return;
    if (e.key === "Escape") $("cpPanel")?.classList.remove("cp-fs");
    if (!["ArrowLeft", "ArrowRight", " "].includes(e.key)) return;
    e.preventDefault();
    if (e.key === " ") toggle();
    else seek(tick + (e.shiftKey ? 5 : 1) * (e.key === "ArrowLeft" ? -1 : 1));
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  function waitFor(vid, event, action) {
    return new Promise((yes, no) => {
      const timer = setTimeout(fail, 12000);
      function done() {
        remove();
        yes();
      }
      function fail() {
        remove();
        no(new Error("视频解码失败，请重新打开记录或换用其他片段。"));
      }
      function remove() {
        clearTimeout(timer);
        vid.removeEventListener(event, done);
        vid.removeEventListener("error", fail);
        vid.removeEventListener("emptied", fail);
      }
      vid.addEventListener(event, done);
      vid.addEventListener("error", fail);
      vid.addEventListener("emptied", fail);
      if (vid.error) fail();
      else if (action) action();
    });
  }
  async function decode(vid, k, n) {
    if (vid.readyState < 1) await waitFor(vid, "loadedmetadata");
    const time = (n + 0.2) / runs[k].fps;
    if (vid.readyState < 2 || Math.abs(vid.currentTime - time) > 0.02 / runs[k].fps)
      await waitFor(vid, "seeked", () => {
        vid.currentTime = time;
      });
  }
  // Both decoders are paused. Only commit a matched pair after both seeks complete.
  async function render() {
    if (page !== "compare" || locked || !timeline || !points.length) return;
    scheduled++;
    $("cpCoach").disabled = $("compareShot").disabled = true;
    if (reading) return;
    reading = true;
    const token = gen;
    try {
      while (painted !== scheduled && token === gen && page === "compare") {
        const seq = scheduled,
          target = points.slice(),
          targetTick = tick,
          needed = tab === "split" ? 2 : back ? 1 : 0;
        if (needed) await Promise.all(videos.slice(0, needed).map((vid, k) => decode(vid, k, target[k])));
        if (token !== gen || page !== "compare") return;
        if (seq !== scheduled && (!play || needed !== (tab === "split" ? 2 : back ? 1 : 0))) continue;
        paint(target);
        // The transport can advance faster than either decoder. Keep the readings
        // and chart cursor on the pair actually drawn, not the next requested pair.
        displayed = { points: target, tick: targetTick };
        refresh();
        painted = seq;
        $("cpPending").hidden = true;
      }
      if (token === gen) $("cpCoach").disabled = $("compareShot").disabled = false;
    } catch (e) {
      if (token === gen) {
        stop();
        $("cpPending").hidden = false;
        $("cpPending").textContent = e.message;
      }
    } finally {
      if (token === gen) reading = false;
    }
  }
  function paint(ns) {
    const out = $("cpCanvas"),
      width = out.clientWidth,
      height = out.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(2, Math.max(1.4, window.devicePixelRatio));
    out.width = Math.round(width * ratio);
    out.height = Math.round(height * ratio);
    const ctx = out.getContext("2d");
    ctx.scale(out.width / width, out.height / height);
    const mix = tab === "mix",
      w = mix ? width : width / 2,
      h = height;
    ctx.fillStyle = "#111b29";
    ctx.fillRect(0, 0, width, h);
    function marker(x, y, text, fill = "#ffffff", center = false) {
      ctx.save();
      ctx.font = `500 ${w < 310 ? 10 : 12}px -apple-system, "PingFang SC", sans-serif`;
      const size = ctx.measureText(text).width + 18;
      if (center) x -= size / 2;
      ctx.fillStyle = "rgba(10,17,29,.75)";
      ctx.beginPath();
      ctx.roundRect(x, y, size, 24, 6);
      ctx.fill();
      ctx.fillStyle = fill;
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + 9, y + 12);
      ctx.restore();
    }
    if (mix && !back) {
      ctx.strokeStyle = "#ffffff0d";
      ctx.lineWidth = 1;
      const gap = Math.max(24, h / 10);
      for (let x = (w / 2) % gap; x < w; x += gap) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = (h * 0.47) % gap; y < h; y += gap) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.strokeStyle = "#acbac553";
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.moveTo(0, h * 0.47);
      ctx.lineTo(w, h * 0.47);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const k of [0, 1]) {
      const r = runs[k],
        n = ns[k],
        p = r.frames[n],
        tr = S.transform(r, n);
      const centered = tr && (mix || follow);
      const scale = centered
        ? (Math.min(h * 0.8, w * 1.02) / tr.scale) * (mix && k ? zoom : 1)
        : Math.min(w / r.width, h / r.height);
      const sx = mirror && k ? -scale : scale;
      const x0 = w * 0.5 - (centered ? tr.x : r.width / 2) * sx;
      const y0 = (centered ? h * 0.47 : h * 0.5) - (centered ? tr.y : r.height / 2) * scale;
      ctx.save();
      ctx.translate(mix ? 0 : w * k, 0);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      if (!mix || (back && k === 0)) {
        ctx.save();
        ctx.translate(x0, y0);
        ctx.scale(sx, scale);
        ctx.drawImage(videos[k], 0, 0, r.width, r.height);
        ctx.restore();
        if (mix) {
          ctx.fillStyle = "rgba(12,19,32,.37)";
          ctx.fillRect(0, 0, w, h);
        }
      }
      if ((mix && tr) || (!mix && showBones)) {
        ctx.save();
        ctx.globalAlpha = mix && k ? alpha : 1;
        const sw = Math.max(1.65, Math.min(6, h / (mix ? 84 : 109)));
        const x = (i) => x0 + p[i][0] * sx,
          y = (i) => y0 + p[i][1] * scale;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        for (const group of links) {
          ctx.beginPath();
          for (const [a, b] of group)
            if (p[a][2] >= 0.3 && p[b][2] >= 0.3) {
              ctx.moveTo(x(a), y(a));
              ctx.lineTo(x(b), y(b));
            }
          ctx.lineWidth = sw + 1.8;
          ctx.strokeStyle = "#101722ad";
          ctx.stroke();
          ctx.lineWidth = sw;
          ctx.strokeStyle = colors[k];
          ctx.stroke();
        }
        for (let j = 5; j < 17; j++) {
          if (p[j][2] < 0.3) continue;
          ctx.beginPath();
          ctx.arc(x(j), y(j), sw * 1.2, 0, Math.PI * 2);
          ctx.fillStyle = colors[k];
          ctx.fill();
          ctx.lineWidth = 1.35;
          ctx.strokeStyle = "#fff";
          ctx.stroke();
        }
        ctx.restore();
      }
      const isEvent = r.events.find((e) => e.frame === n);
      const badge = `${L[k]}  ·  ${n + 1} 帧${isEvent ? "   " + ename(isEvent) : ""}`;
      const offset = mix && k ? w / 2 + 10 : 10;
      marker(offset, 11, badge, k ? "#89cbff" : "#ff9975");
      if (!tr && (mix || follow || showBones))
        marker(mix ? (k ? 0.75 : 0.25) * w : w / 2, h - 36, L[k] + " · 缺少稳定关键点", "#fff", true);
      ctx.restore();
    }
    if (!mix) {
      ctx.fillStyle = "#101720";
      ctx.fillRect(width / 2 - 1, 0, 2, h);
    } else if (h > 210) marker(w / 2, h - 34, "髋部对齐   /   身形归一化", "#d4dce7", true);
  }
  function degreesAt(k, n, j) {
    return runs[k].angles[n][j === "trunk" ? "trunk" : side + j];
  }
  function refresh() {
    if (!displayed) return;
    const { points, tick } = displayed;
    for (const j of measure) {
      const [a, b] = points.map((n, k) => degreesAt(k, n, j));
      $("cp0" + j).textContent = val(a);
      $("cp1" + j).textContent = val(b);
      const diff = $("cpD" + j),
        delta = Math.round((a - b) * 10) / 10;
      diff.textContent = a == null || b == null ? "—" : (delta > 0 ? "+" : "") + val(delta);
    }
    if (!geometry || !$("cpCursor")) return;
    const { x, y, b } = geometry;
    $("cpCursor").innerHTML =
      `<path d="M${x(tick)} 3 V${b}" stroke="#5d6672" stroke-dasharray="3 3"/>` +
      points
        .map((n, k) => {
          const a = degreesAt(k, n, joint);
          return a == null
            ? ""
            : `<circle cx="${x(tick)}" cy="${y(a)}" r="4.6" fill="${colors[k]}" stroke="#fff" stroke-width="2"/>`;
        })
        .join("");
  }
  function chart() {
    if (!timeline || page !== "compare") return;
    $("cpJoint").value = joint;
    all("[data-cp-side]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cpSide === side));
    all("[data-cp-joint]").forEach((b) => b.classList.toggle("cp-focus", b.dataset.cpJoint === joint));
    const c = $("cpSvg"),
      w = c.clientWidth,
      h = c.clientHeight;
    if (w < 50 || h < 30) return;
    const b = h - 25,
      t = timeline,
      span = Math.max(1, t.max - t.min);
    const x = (n) => 42 + ((w - 62) * (n - t.min)) / span,
      y = (v) => b - ((b - 10) * v) / 180;
    geometry = { x, y, b };
    let lines = "";
    for (const a of [0, 45, 90, 135, 180])
      lines += `<text x="0" y="${y(a) + 4}">${a}°</text><path stroke="#e1e5ec" stroke-dasharray="4 4" d="M42 ${y(a)}H${w - 20}"/>`;
    for (const v of [0, 25, 50, 75, 100])
      lines += `<text text-anchor="middle" x="${42 + ((w - 62) * v) / 100}" y="${h - 3}">${v}%</text>`;
    for (const k of [0, 1]) {
      let path = "",
        ok = false;
      // Sample once at each new source frame to avoid duplicated steps at different frame rates.
      let prior = -1;
      for (let i = t.min; i <= t.max; i++) {
        const n = t.at(i)[k];
        if (n === prior && i < t.max) continue;
        prior = n;
        const v = degreesAt(k, n, joint);
        if (v == null) {
          ok = false;
          continue;
        }
        path += (ok ? "L" : "M") + x(i).toFixed(2) + " " + y(v).toFixed(2);
        ok = true;
      }
      lines += `<path d="${path}" fill="none" stroke="${colors[k]}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    c.innerHTML = lines + '<g id="cpCursor"></g>';
    if (points.length && points.every((n, k) => n < runs[k].frameCount)) refresh();
  }
  function guide() {
    modal(
      "动作对比指南",
      `<h3>先对齐，再看差异</h3><p>点 A、B 文件名可选记录或导入新视频。允许选择同一段视频比较不同步次。A 用橙色，B 用蓝色，颜色代表视频。</p>
      <h3>三种同步方式</h3><p>步态同步按同侧触地、离地候选分段对齐，只显示可匹配的片段。事件不足时，时间同步按视频播放时间推进，两边都已确认时基时才使用实测采样率。逐帧同步让两边各走一帧。</p>
      <p>在文件名旁输入帧号、点前后箭头，或打开「对齐设置」拖动两条滑块。修改只在当前对比生效。空格播放或暂停，← → 同步移动，Shift 加方向键走五格。</p>
      <h3>骨骼重叠</h3><p>将两人的髋部放在同一点，按躯干与腿长估计身形缩放。相反跑向时自动镜像 B，左右关节仍按运动员身体标记。可显示 A 原片背景、调 B 的可见度与比例。请核对遮挡、人物切换和事件误判。</p>
      <p>角度差为 A 减 B，仅代表当前二维画面。步态同步会改变播放节奏，请勿据此比较真实速度。</p>`,
    );
  }
  $("compareShot").onclick = () => {
    stop();
    if (locked || reading || !runs.length) return;
    const rows = [
      [
        "帧号 A",
        "帧号 B",
        ...["left", "right"].flatMap((s) =>
          ["Knee", "Hip", "Elbow"].flatMap((j) => [
            sName(s) + joints[j] + " A",
            sName(s) + joints[j] + " B",
            sName(s) + joints[j] + " 差 A-B",
          ]),
        ),
        "躯干 A",
        "躯干 B",
        "躯干差 A-B",
      ],
    ];
    for (let i = timeline.min; i <= timeline.max; i++) {
      const pair = timeline.at(i),
        row = pair.map((n) => n + 1);
      for (const k of ["leftKnee", "leftHip", "leftElbow", "rightKnee", "rightHip", "rightElbow", "trunk"]) {
        const [a, b] = pair.map((n, k2) => runs[k2].angles[n][k]);
        row.push(a, b, a == null || b == null ? "" : (a - b).toFixed(1));
      }
      rows.push(row);
    }
    modal(
      "导出对比",
      `<p>${esc(runs[0].name)} · 第 ${points[0] + 1} 帧<br>${esc(runs[1].name)} · 第 ${points[1] + 1} 帧</p>
       <button class="tool" id="cpSaveShot">${icon("image-down")}<span>当前对比图 PNG<small>保留当前视图、帧号和关节角度差</small></span>${icon("download")}</button>
       <button class="tool" id="cpSaveCsv">${icon("file-spreadsheet")}<span>同步数据 CSV<small>导出公共片段的对应帧号与双侧角度，单位为度</small></span>${icon("download")}</button>`,
    );
    function save(blob, ext) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `SprintAI-${align}-A${points[0] + 1}-B${points[1] + 1}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      dialog.close();
    }
    $("cpSaveCsv").onclick = () =>
      save(
        new Blob(["\ufeff" + rows.map((r) => r.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }),
        "csv",
      );
    $("cpSaveShot").onclick = () => {
      const c = document.createElement("canvas"),
        src = $("cpCanvas"),
        w = (c.width = 1800),
        h = Math.round((w * src.height) / src.width);
      c.height = 240 + h;
      const g = c.getContext("2d");
      g.fillStyle = "#121d2a";
      g.fillRect(0, 0, w, c.height);
      g.drawImage(src, 0, 76, w, h);
      g.font = "600 26px sans-serif";
      [0, 1].forEach((k) => {
        g.fillStyle = colors[k];
        g.fillText(`${L[k]}  ${runs[k].name} · 第 ${points[k] + 1} 帧`, 30 + (k * w) / 2, 48, w / 2 - 50);
      });
      g.fillStyle = "#fff";
      g.font = "26px sans-serif";
      measure.forEach((j, i) => {
        const txt = `${j === "trunk" ? "躯干倾角" : sName(side) + joints[j]}  ${$("cp0" + j).textContent} / ${$("cp1" + j).textContent}  (${$("cpD" + j).textContent})`;
        g.fillText(txt, 30 + (i * w) / 4, h + 144, w / 4 - 50);
      });
      g.fillStyle = "#b6c6d9";
      g.font = "22px sans-serif";
      g.fillText(
        `SprintAI   ·   ${$("cpMode").selectedOptions[0].text}   ·   A / B（A − B）    ${mirror ? "已镜像 B" : ""}    ${tab === "mix" ? "髋部对齐 · B 比例 " + Math.round(100 * zoom) + "%" : ""}   ·   二维估计，请结合原片核对`,
        30,
        h + 204,
      );
      c.toBlob((b) => save(b, "png"));
    };
  };
  function coachPair() {
    if (locked || reading || !displayed) return;
    window.coachCompare?.(runs, displayed.points.slice(), side, joint, align);
  }
  return { open, replace, stop, guide };
})();
