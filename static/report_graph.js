// Render from the same local angle samples and zero-based frames as the report.
// Only fixed labels and checked numbers are inserted into the markup.
(() => {
  const joints = {
    Hip: { name: "髋", chain: [5, 11, 13], hint: "看肩、髋、膝。角度越小，大腿与躯干越靠近。" },
    Knee: { name: "膝", chain: [11, 13, 15], hint: "看髋、膝、踝。膝角越小，膝盖弯得越多。" },
    Elbow: { name: "肘", chain: [5, 7, 9], hint: "看肩、肘、腕。肘角越小，手臂弯得越多。" },
    trunk: { name: "躯干倾", hint: "看肩髋连线偏离画面竖直线的角度，不区分前倾或后仰。" },
  };
  const topics = new Map([
    ["hips", "Hip"],
    ["hipContact", "Hip"],
    ["knees", "Knee"],
    ["elbows", "Elbow"],
    ["trunk", "trunk"],
  ]);
  const sides = ["left", "right"];
  const cn = ["左", "右", ""];
  const degree = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}°` : "缺测");
  const value = (row, joint, side) => {
    const v = row?.[joint === "trunk" ? joint : sides[side] + joint];
    return Number.isFinite(v) && v >= 0 && v <= 180 ? v : null;
  };
  const validPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[2] >= 0.3;
  const fixed = (n) => +n.toFixed(2);

  // Show the recorded projected skeleton. The arc follows those points, while
  // the number alongside is the smoothed sample used for the line and report.
  function pose(frame, joint, side) {
    if (!Array.isArray(frame)) return "";
    const coords = frame.slice(0, 26).map((p) => (validPoint(p) ? p : null));
    const pts = coords.filter(Boolean);
    if (!pts.length) return "";
    const axis = (k) => pts.map((p) => p[k]);
    const xs = axis(0),
      ys = axis(1);
    const scale = Math.min(
      86 / (Math.max(...xs) - Math.min(...xs)),
      94 / (Math.max(...ys) - Math.min(...ys)),
    );
    if (!Number.isFinite(scale)) return "";
    const ox = 50 - ((Math.max(...xs) + Math.min(...xs)) / 2) * scale;
    const oy = 54 - ((Math.max(...ys) + Math.min(...ys)) / 2) * scale;
    const xy = coords.map((p) => p && [fixed(ox + p[0] * scale), fixed(oy + p[1] * scale)]);
    const mid = (i) => xy[i] && xy[i + 1] && xy[i].map((a, k) => (a + xy[i + 1][k]) / 2);
    let a, b, c;
    if (joint === "trunk") {
      a = mid(5);
      b = mid(11);
      if (b) c = [b[0], 4];
    } else [a, b, c] = joints[joint].chain.map((i) => xy[i + side]);
    if (!a || !b || !c) return "";
    const delta = (p) => [p[0] - b[0], p[1] - b[1]];
    const len = (p) => Math.hypot(...delta(p));
    const r = Math.min(15, len(a) * 0.75, len(c) * 0.75);
    if (r < 1) return "";
    const tip = (p) => delta(p).map((d, k) => fixed(b[k] + (r * d) / len(p)));
    const [ax, ay] = delta(a),
      [cx, cy] = delta(c);
    const sweep = ax * cy - ay * cx > 0 ? 1 : 0;
    const links = [
      [5, 6],
      [5, 11],
      [6, 12],
      [11, 12],
      [5, 0],
      [6, 0],
    ];
    for (const k of [0, 1]) {
      for (const [i, j] of [
        [5, 7],
        [7, 9],
        [11, 13],
        [13, 15],
        [15, 24],
        [15, 20],
        [24, 20],
      ])
        links.push([i + k, j + k]);
    }
    const bones = links
      .filter(([i, j]) => xy[i] && xy[j])
      .map(([i, j]) => `M${xy[i]}L${xy[j]}`)
      .join("");
    const dot = (p, size) => `<circle cx="${p[0]}" cy="${p[1]}" r="${size}"/>`;
    return `<svg class="rg-pose" viewBox="0 0 100 108" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="${bones}" stroke="#a2adbd" stroke-width="2.6"/>
      <g fill="#a2adbd">${xy
        .slice(5, 17)
        .filter(Boolean)
        .map((p) => dot(p, 1.9))
        .join("")}${xy[0] ? dot(xy[0], 4.8) : ""}</g>
      <path d="M${b}L${tip(a)}A${r},${r} 0 0,${sweep} ${tip(c)}Z" fill="currentColor" fill-opacity=".16"/>
      <path d="M${tip(a)}A${r},${r} 0 0,${sweep} ${tip(c)}" stroke="currentColor" stroke-width="1.7"/>
      <path d="M${a}L${b}${joint === "trunk" ? "" : "L" + c}" stroke="currentColor" stroke-width="3.1"/>
      ${joint === "trunk" ? `<path d="M${b}L${c}" stroke="currentColor" stroke-dasharray="3 3" stroke-width="1.4"/>` : ""}
      <g stroke="currentColor" fill="#fff" stroke-width="2">${dot(b, 3)}</g>
    </svg>`;
  }

  // Match evidence.py. Hip readings refer to the swing leg. Knee and elbow
  // changes are pairs within one support on the same side.
  function readings(run, message, joint) {
    const { angles } = run;
    const refs = message.primaryFrames?.length ? message.primaryFrames : message.frames;
    if (!Array.isArray(refs)) return [];
    const events = Array.isArray(run.events) ? run.events : [];
    const topic = message.topic;
    const paired = ["knees", "elbows", "timing"].includes(topic);
    const rows = [];
    for (let i = 0; i < refs.length && rows.length < 2; i += paired ? 2 : 1) {
      const f = refs[i];
      if (!Number.isInteger(f) || f < 0 || f >= angles.length) continue;
      const event = events.find(
        (e) => e?.frame === f && sides.includes(e.side) && e.type === (topic === "hips" ? "off" : "contact"),
      );
      if (!event) continue;
      const leg = sides.indexOf(event.side);
      const side =
        joint === "trunk" ? 2 : joint === "Hip" && ["hips", "hipContact"].includes(topic) ? 1 - leg : leg;
      const action = cn[leg] + "脚" + (event.type === "off" ? "离地" : "触地");
      const from = value(angles[f], joint, side);
      if (from === null) continue;
      const end = refs[i + 1];
      const to = paired && Number.isInteger(end) && end > f ? value(angles[end], joint, side) : null;
      const pair = to !== null;
      rows.push({
        side,
        action: pair ? action + (topic === "knees" ? "至支撑中点" : "至离地") : action,
        samples: pair
          ? [
              [f, from],
              [end, to],
            ]
          : [[f, from]],
      });
    }
    return rows;
  }

  function card(run, joint, { side, action, samples }, print) {
    const [frame] = samples.at(-1);
    const diagram = pose(run.frames?.[frame], joint, side);
    const name = cn[side] + joints[joint].name + "角";
    const frames = samples
      .map(([f]) =>
        print
          ? `${f + 1}`
          : `<button type="button" data-go="${f}" aria-label="回看第 ${f + 1} 帧">${f + 1}</button>`,
      )
      .join(" → ");
    return `<div class="rg-card rg-s${side}">
        ${diagram}
        <div><div class="rg-action">${action}</div>
        <div class="rg-reading">${name} <strong>${samples.map(([, v]) => degree(v)).join(" → ")}</strong></div>
        <div class="rg-frames">第 ${frames} 帧${diagram && samples.length > 1 ? " · 末帧图" : ""}</div>
        </div></div>`;
  }

  function plot(angles, joint, rows, print, compact) {
    const series = joint === "trunk" ? [2] : [0, 1];
    const data = series.map((side) => angles.map((row) => value(row, joint, side)));
    const count = angles.length;
    const ceiling =
      joint === "trunk" ? data[0].reduce((max, v) => Math.max(max, Math.ceil(v / 30) * 30), 30) : 180;
    const x = (i) => (count > 1 ? fixed((100 * i) / (count - 1)) : 50);
    const y = (v) => fixed(100 - (100 * v) / ceiling);
    const axis = [0, 1, 2, 3]
      .map((t) => `<span class="rg-tick" style="top:${y((t * ceiling) / 3)}%">${(t * ceiling) / 3}°</span>`)
      .join("");
    const intervals = Math.min(count - 1, compact ? 2 : 4);
    const ticks = Array.from({ length: intervals + 1 }, (_, i) =>
      Math.round((i * (count - 1)) / (intervals || 1)),
    );
    const labels = ticks.map((i) => `<span class="rg-frame" style="left:${x(i)}%">${i + 1}</span>`).join("");
    const curves = data
      .map((vs, index) => {
        let path = "";
        // Each gap starts a new subpath. A zero-length round cap shows an isolated valid sample.
        vs.forEach((v, i) => {
          if (v === null) return;
          const p = `${x(i)},${y(v)}`;
          path += (vs[i - 1] == null ? "M" : "L") + p;
          if (vs[i - 1] == null && vs[i + 1] == null) path += "L" + p;
        });
        return path
          ? `<path class="rg-s${series[index]}" d="${path}" vector-effect="non-scaling-stroke" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
          : "";
      })
      .join("");
    const dots = rows
      .map(({ side, samples }) =>
        samples
          .map(
            ([f, v]) =>
              `<i class="rg-dot rg-s${side}" style="left:${x(f)}%;top:${y(v)}%" title="第 ${f + 1} 帧 · ${cn[side]}${joints[joint].name}角 ${degree(v)}"></i>`,
          )
          .join(""),
      )
      .join("");
    const first = rows[0]?.samples[0][0] ?? 0;
    const hit = print
      ? ""
      : `<button type="button" class="rg-hit" data-go="${first}" data-readings='${JSON.stringify(data)}' aria-label="回看第 ${first + 1} 帧，方向键选帧，回车定位"><span></span></button>`;
    return `<div class="rg-plot">
        ${axis}${labels}<span class="rg-unit">帧</span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${curves}</svg>
        ${dots}${hit}
      </div>`;
  }

  function panel(run, message, joint, selected, print, compact) {
    const rows = readings(run, message, joint);
    const examples = compact ? "" : rows.map((row) => card(run, joint, row, print)).join("");
    const legend = (joint === "trunk" ? [2] : [0, 1])
      .map((side) => `<span class="rg-s${side}">${cn[side]}${joints[joint].name}角</span>`)
      .join("");
    const auxiliary = topics.get(message.topic) !== joint;
    const caption = auxiliary
      ? message.topic === "foot"
        ? "辅助看触地姿势，图中未测足角。"
        : message.topic === "timing"
          ? "辅助看支撑时的姿势，横轴是帧号。"
          : ""
      : "";
    const note = joint === "trunk" ? "" : "比较左右时，请选同一动作阶段。";
    return `<div class="rg-panel" data-joint="${joint}" ${selected ? "" : "hidden"}>
      <div class="rg-legend">${legend}${rows.length ? "<small>● 报告帧</small>" : ""}</div>
      ${plot(run.angles, joint, rows, print, compact)}
      ${examples ? `<div class="rg-cards">${examples}</div>` : ""}
      <div class="rg-note">${compact ? caption || note || joints[joint].hint : caption + joints[joint].hint + note}</div>
    </div>`;
  }

  window.reportGraph = (run, message = {}, { print = false, compact = false } = {}) => {
    if (!Array.isArray(run?.angles) || !run.angles.length) return "";
    message ??= {};
    const available = Object.keys(joints).filter((key) =>
      run.angles.some((row) => [0, 1].some((side) => value(row, key, side) !== null)),
    );
    if (!available.length) return "";
    const requested = topics.get(message.topic) || "Knee";
    const selected = available.includes(requested) ? requested : available[0];
    const choices = print || compact ? [selected] : available;
    const choose =
      choices.length < 2
        ? ""
        : `<select aria-label="切换角度曲线">${choices.map((k) => `<option value="${k}" ${k === selected ? "selected" : ""}>${joints[k].name}角</option>`).join("")}</select>`;
    const panels = choices.map((key) => panel(run, message, key, key === selected, print, compact)).join("");
    const title = topics.get(message.topic) === selected ? "动作角度" : "角度参考";
    const help = compact ? "点曲线回看" : `二维平滑值 · 缺测处断线${print ? "" : " · 点曲线回看"}`;
    return `<section class="report-graph${compact ? " rg-compact" : ""}" aria-label="${title}">
        <div class="rg-head"><strong>${title}</strong><span>${help}</span>${choose}</div>
        ${panels}
      </section>`;
  };

  if (typeof document === "undefined") return;
  document.addEventListener("change", (e) => {
    const graph = e.target.closest?.(".report-graph");
    if (!graph || !e.target.matches("select")) return;
    graph.querySelectorAll(".rg-panel").forEach((p) => (p.hidden = p.dataset.joint !== e.target.value));
  });

  // Let app.js handle navigation via data-go, including taps and keyboard clicks.
  const readingsCache = new WeakMap();
  function cursor(button, index) {
    if (!readingsCache.has(button)) readingsCache.set(button, JSON.parse(button.dataset.readings));
    const data = readingsCache.get(button);
    const last = data[0].length - 1;
    const f = Math.max(0, Math.min(last, Math.round(index(last))));
    button.dataset.go = f;
    const pos = last ? (100 * f) / last : 50;
    button.style.setProperty("--rg-cursor", pos + "%");
    const detail = data.map((list, i) => (data.length === 2 ? cn[i] : "") + degree(list[f])).join(" · ");
    const text = `第 ${f + 1} 帧　${detail}`;
    button.firstElementChild.textContent = text;
    button.setAttribute("aria-label", text + "，方向键选帧，回车定位");
  }
  for (const type of ["pointermove", "click"])
    document.addEventListener(
      type,
      (e) => {
        const button = e.target.closest?.(".rg-hit");
        if (!button || (type === "click" && e.detail === 0)) return;
        const rect = button.getBoundingClientRect();
        cursor(button, (last) => (last * (e.clientX - rect.left)) / rect.width);
      },
      true,
    );
  document.addEventListener("focusin", (e) => {
    if (e.target.matches?.(".rg-hit")) cursor(e.target, () => +e.target.dataset.go);
  });
  document.addEventListener(
    "keydown",
    (e) => {
      if (!e.target.matches?.(".rg-hit") || !["ArrowLeft", "ArrowRight", "Home", "End", " "].includes(e.key))
        return;
      e.stopPropagation();
      if (e.key === " ") return;
      e.preventDefault();
      cursor(e.target, (last) =>
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? last
            : +e.target.dataset.go + (e.key === "ArrowLeft" ? -1 : 1),
      );
    },
    true,
  );
})();
