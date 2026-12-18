// Key frames come from the same local, constant-frame-rate file as the player.
(() => {
  const pending = new WeakMap();

  function selectFrames(run, message) {
    const valid = (f) => Number.isInteger(f) && f >= 0 && f < run.frames.length;
    const events = (run.events || []).filter((e) => valid(e.frame)).sort((a, b) => a.frame - b.frame);
    const refs = [...(message?.primaryFrames || []), ...(message?.frames || [])].filter(valid);
    // A representative at touchdown can belong to a different step from the
    // representative at toe-off. Pair the endpoints of the same support.
    const selected = new Set(refs.slice(0, 4));
    if (["hips", "hipContact"].includes(message?.topic) && message.primaryFrames?.length) {
      const paired = new Set();
      for (const f of message.primaryFrames.slice(0, 2)) {
        const i = events.findIndex((e) => e.frame === f);
        if (i < 0) continue;
        const e = events[i],
          other = events[i + (e.type === "off" ? -1 : 1)];
        if (other && other.side === e.side && other.type !== e.type && Math.abs(other.frame - f) >= 3) {
          paired.add(f);
          paired.add(other.frame);
        }
      }
      if (paired.size === 4) {
        selected.clear();
        paired.forEach((f) => selected.add(f));
      }
    }
    if (!selected.size) {
      const relevant = events.filter((e) => e.frame >= (run.start || 0));
      const candidates = relevant.length ? relevant : events;
      const start = Math.max(
        0,
        candidates.findIndex((e) => e.type === "contact"),
      );
      candidates.slice(start, start + 4).forEach((e) => selected.add(e.frame));
    }
    // Fill free slots with the opposite endpoint of that foot's support phase.
    for (const f of [...selected]) {
      if (selected.size === 4) break;
      const event = events.find((e) => e.frame === f);
      if (!event) continue;
      const sameFoot = events.filter((e) => e.side === event.side);
      const mate = sameFoot[sameFoot.indexOf(event) + (event.type === "off" ? -1 : 1)];
      if (mate && mate.type !== event.type) selected.add(mate.frame);
    }
    return [...selected]
      .sort((a, b) => a - b)
      .map((f) => {
        const e = events.find((e) => e.frame === f);
        const side = e?.side === "left" ? "左脚" : e?.side === "right" ? "右脚" : "";
        const label = e ? side + (e.type === "contact" ? "触地" : "离地") : "动作";
        return { f, label, side: e?.side };
      });
  }

  function bounds(run, f) {
    const pts = (run.frames[f] || []).filter(
      (p) => p && p[2] >= 0.22 && p[0] >= 0 && p[0] <= run.width && p[1] >= 0 && p[1] <= run.height,
    );
    // Keep the entire image if there is too little pose information to crop safely.
    if (pts.length < 8 || ![15, 16, 20, 21].some((i) => run.frames[f]?.[i]?.[2] >= 0.22)) return null;
    const x = pts.map((p) => p[0]),
      y = pts.map((p) => p[1]);
    const l = Math.min(...x),
      r = Math.max(...x),
      t = Math.min(...y),
      b = Math.max(...y);
    return { x: (l + r) / 2, y: (t + b) / 2, size: Math.max(b - t, r - l) * 1.28 };
  }

  function capture(video, run, box, size) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(512, Math.ceil(size));
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d");
    const edge = (center, limit) =>
      size > limit ? (limit - size) / 2 : Math.max(0, Math.min(limit - size, center - size / 2));
    const scale = canvas.width / size;
    const x = edge(box?.x ?? run.width / 2, run.width),
      y = edge(box?.y ?? run.height / 2, run.height);
    ctx.drawImage(video, -x * scale, -y * scale, run.width * scale, run.height * scale);
    return canvas;
  }

  function wait(video, type, signal, start) {
    return new Promise((resolve, reject) => {
      const clear = () => {
        video.removeEventListener(type, done);
        video.removeEventListener("error", fail);
        signal.removeEventListener("abort", fail);
      };
      const done = () => {
        clear();
        resolve();
      };
      const fail = () => {
        clear();
        reject(new Error("Frame unavailable"));
      };
      if (signal.aborted || video.error) return fail();
      video.addEventListener(type, done);
      video.addEventListener("error", fail);
      signal.addEventListener("abort", fail);
      try {
        start();
      } catch {
        fail();
      }
    });
  }

  window.renderFilmstrip = async (parent, run, message, { print = false } = {}) => {
    if (!parent) return;
    pending.get(parent)?.abort();
    parent.replaceChildren();
    parent.hidden = true;
    if (
      !run?.frames?.length ||
      !(run.fps > 0 && run.width > 0 && run.height > 0) ||
      !/^[\w-]+$/.test(run.id || "")
    )
      return;
    const controller = new AbortController();
    pending.set(parent, controller);
    const timer = setTimeout(() => controller.abort(), 6500);
    const video = document.createElement("video");
    video.muted = video.playsInline = true;
    video.preload = "auto";
    try {
      const frames = selectFrames(run, message);
      if (!frames.length) return;
      const boxes = frames.map(({ f }) => bounds(run, f));
      const size = Math.max(...boxes.map((b) => b?.size || Math.max(run.width, run.height)));
      const strip = document.createElement("section");
      strip.className = "filmstrip";
      const title = document.createElement("strong");
      title.textContent = "原片关键帧";
      const note = document.createElement("small");
      note.textContent = [
        run.autoEvents && frames.some((e) => e.side) ? "触地与离地为估计" : "",
        print ? "" : "点击回看",
      ]
        .filter(Boolean)
        .join(" · ");
      const grid = document.createElement("div");
      grid.className = "filmstrip-grid";
      grid.style.setProperty("--count", frames.length);
      strip.append(title, note, grid);
      await wait(video, "loadedmetadata", controller.signal, () => {
        video.src = "/api/runs/" + run.id + "/video";
      });
      for (const [i, { f, label, side }] of frames.entries()) {
        // Use playback fps, never the athlete's (possibly slow-motion) sampling rate.
        const time = (f + 0.18) / run.fps;
        if (!(time < video.duration)) return;
        await wait(video, "seeked", controller.signal, () => {
          video.currentTime = time;
        });
        if (video.readyState < 2 || video.seeking || Math.abs(video.currentTime - time) > 0.5 / run.fps)
          return;
        const card = document.createElement(print ? "div" : "button");
        if (!print) {
          card.type = "button";
          card.dataset.go = f;
          card.setAttribute("aria-label", "回看" + label + "，第" + (f + 1) + "帧");
        }
        const caption = document.createElement("span");
        if (side) caption.dataset.foot = side;
        caption.textContent = label;
        const index = document.createElement("span");
        index.textContent = "第 " + (f + 1) + " 帧";
        card.append(capture(video, run, boxes[i], size), caption, index);
        grid.append(card);
      }
      if (!controller.signal.aborted) {
        parent.append(strip);
        parent.hidden = false;
      }
    } catch {
      // A missing or undecodable video should not prevent the rest of the report from printing.
    } finally {
      clearTimeout(timer);
      if (pending.get(parent) === controller) pending.delete(parent);
      video.removeAttribute("src");
      video.load();
    }
  };
})();
