"use strict";
(() => {
  const drafts = new Map();
  const key = (run) =>
    run?.id && run.revision && !run.demo && run.id !== "demo"
      ? "sprintai:segment:v1:" + run.id + ":" + run.revision
      : null;
  const method = (run) => (run.timing === true ? "frames" : "manual");
  const validFrame = (run, n) => Number.isInteger(n) && n >= 0 && n < run.frameCount;
  const positive = (n, limit) => Number.isFinite(n) && n > 0 && n <= limit;

  // Recalculate on every read. The file's playback rate and cached speeds are never timing inputs.
  function measure(run, input) {
    const { start, end, distance, source } = input;
    if (source !== method(run)) throw Error("计时条件已变，请重新标定。");
    if (!validFrame(run, start) || !validFrame(run, end))
      throw Error("请填写 1 到 " + run.frameCount + " 之间的整数帧号。");
    if (end <= start) throw Error("终点帧要晚于起点帧。");
    if (!positive(distance, 400)) throw Error("请输入大于 0 且不超过 400 米的实际距离。");
    if (
      source === "frames" &&
      !(Number.isFinite(run.sampleFps) && run.sampleFps >= 1 && run.sampleFps <= 1000)
    )
      throw Error("采样率无效，请先检查真实采样帧率。");
    const seconds = source === "frames" ? (end - start) / run.sampleFps : input.seconds;
    if (!positive(seconds, 600)) throw Error("区间用时应大于 0 且不超过 600 秒。");
    const mps = distance / seconds;
    if (!positive(mps, 20)) throw Error("均速超出范围，请核对帧号、距离单位和用时（最高 20 米/秒）。");
    return { start, end, distance, seconds, mps, kmh: mps * 3.6, source };
  }

  function read(run) {
    try {
      const id = key(run);
      if (!id) return null;
      const stored = JSON.parse(localStorage.getItem(id));
      return stored ? measure(run, stored) : null;
    } catch {
      return null;
    }
  }

  function open(onSaved) {
    const run = d,
      id = key(run);
    if (run?.demo || run?.id === "demo") return toast("示例为屏幕翻拍，请导入自己的视频后标定区间速度。");
    if (!id || run.frameCount < 2) return toast("请先打开至少有两帧的分析视频。");
    const source = method(run);
    const saved = read(run);
    const current = frame;
    const draft = drafts.get(id);
    const initial =
      draft ||
      (saved && {
        start: saved.start + 1,
        end: saved.end + 1,
        distance: saved.distance,
        seconds: source === "manual" ? saved.seconds : "",
      }) ||
      {};
    function field(name, title, unit, max, step = "any") {
      return `<label class="field">${title}（${unit}）<input type="number" id="seg-${name}" required
        inputmode="${step === 1 ? "numeric" : "decimal"}" min="${step === 1 ? 1 : 0}" max="${max}" step="${step}" value="${esc(initial[name] ?? "")}"></label>`;
    }
    function endpoint(name, title) {
      return `<div>${field(name, title, "帧", run.frameCount, 1)}
        <button class="link" type="button" id="seg-set-${name}">把当前帧设为${title}</button></div>`;
    }
    modal(
      "标定区间速度",
      `<form id="segment-form" novalidate>
      <p>逐帧找到躯干经过两条标线的时刻，填写两线间的实际跑程。屏幕像素不能换算成距离。</p>
      <div class="seg-nav"><strong>当前第 ${current + 1} 帧 / 共 ${run.frameCount} 帧</strong>
      <button type="button" class="link" id="seg-back">回视频选帧</button></div>
      <div class="seg-row">${endpoint("start", "起点")}${endpoint("end", "终点")}</div>
      <div class="seg-row">${field("distance", "实际距离", "米", 400)}
        ${
          source === "manual"
            ? field("seconds", "同区间实测用时", "秒", 600)
            : `<div class="field">区间用时（秒）<output id="seg-time">—</output></div>`
        }</div>
      <p>${
        source === "manual"
          ? "尚未确认采样率。请用同一区间的实测成绩，不能用慢放视频的播放时长。"
          : "按已确认的 " + esc(run.sampleFps) + " fps 和两帧之差计算用时。"
      }</p>
      <output id="seg-result" aria-live="polite"></output>
      <p>这里只算区间均速，无法测出峰值。标定保存在本机浏览器，供下次提问使用，已有问答保留。</p>
      <div class="foot">
        ${saved ? '<button type="button" class="link" id="seg-clear">清除标定</button>' : ""}
        <button class="btn" type="button" id="seg-cancel">取消</button>
        <button class="btn primary" type="submit">${saved ? "更新标定" : "保存标定"}</button>
      </div>
    </form>`,
    );
    const manual = source === "manual";
    const form = $("segment-form");
    const names = ["start", "end", "distance", ...(manual ? ["seconds"] : [])];
    const values = () => Object.fromEntries(names.map((n) => [n, $("seg-" + n).value]));
    const error = (msg) => {
      $("formError").textContent = msg;
    };
    function preview(submit = false) {
      const v = values();
      const start = Number(v.start) - 1,
        end = Number(v.end) - 1;
      error("");
      if (!manual) {
        const seconds = (end - start) / run.sampleFps;
        $("seg-time").textContent =
          validFrame(run, start) && validFrame(run, end) && positive(seconds, 600) ? seconds.toFixed(3) : "—";
      }
      const result = $("seg-result");
      result.textContent = "区间均速　—";
      const missing = names.some((n) => !v[n]);
      if (missing && !submit) return;
      try {
        const data = measure(run, {
          start,
          end,
          distance: Number(v.distance),
          seconds: Number(v.seconds),
          source,
        });
        result.textContent =
          "区间均速　" + data.mps.toFixed(2) + " 米/秒　·　" + data.kmh.toFixed(2) + " 千米/时";
        return data;
      } catch (e) {
        error(e.message);
      }
    }
    // A different pair of lines needs a new independent time. Never reuse a time from the previous pair.
    function changed(name) {
      if (manual && ["start", "end"].includes(name)) $("seg-seconds").value = "";
      drafts.set(id, values());
      preview();
    }
    form.oninput = (e) => changed(e.target.id.slice(4));
    for (const name of ["start", "end"]) {
      $("seg-set-" + name).onclick = () => {
        const input = $("seg-" + name);
        if (input.value === String(current + 1)) return;
        input.value = current + 1;
        changed(name);
      };
    }
    $("seg-back").onclick = () => {
      drafts.set(id, values());
      dialog.close();
      toast("已暂存草稿。用 ← → 逐帧定位，再打开区间测速。");
    };
    $("seg-cancel").onclick = () => {
      drafts.delete(id);
      dialog.close();
    };

    function commit(data) {
      if (key(d) !== id) return error("视频或标注已变，请重新打开区间测速。");
      try {
        if (data) localStorage.setItem(id, JSON.stringify(data));
        else localStorage.removeItem(id);
      } catch {
        return error("无法写入本机浏览器存储，请检查存储权限和可用空间。");
      }
      drafts.delete(id);
      dialog.close();
      toast(data ? "已保存区间均速 " + data.mps.toFixed(2) + " 米/秒" : "已清除区间标定，原问答保留。");
      if (typeof onSaved === "function") onSaved(data);
      else chat();
    }
    if (saved) $("seg-clear").onclick = () => commit(null);
    form.onsubmit = (e) => {
      e.preventDefault();
      const data = preview(true);
      if (data) commit(data);
    };
    preview();
  }

  window.segmentTool = { open, read };
})();
