/* Pairing works in zero-based frame indices. No original observation is modified. */
(function (global) {
  "use strict";
  const cache = new WeakMap();
  const clip = (x, a, b) => Math.max(a, Math.min(x, b));
  const length = (run) => run.frameCount ?? run.frames?.length ?? 0;
  const frameNo = (run, n) => clip(Math.round(n), 0, length(run) - 1);
  const point = (p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) && p[2] >= 0.3;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const median = (xs) => {
    if (!xs.length) return 0;
    xs.sort((a, b) => a - b);
    return (xs[(xs.length - 1) >> 1] + xs[xs.length >> 1]) / 2;
  };

  function inspect(f) {
    const l = f[11],
      r = f[12];
    const hip = point(l) && point(r) ? [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2] : point(f[19]) ? f[19] : null;
    const spans = [],
      torsos = [];
    for (const i of [0, 1]) {
      const s = f[5 + i],
        h = f[11 + i],
        k = f[13 + i],
        a = f[15 + i];
      if (!point(s) || !point(h)) continue;
      const torso = distance(s, h);
      if (torso < 3) continue;
      torsos.push(torso);
      if (!point(k) || !point(a)) continue;
      const thigh = distance(h, k),
        shank = distance(k, a);
      if (Math.min(thigh, shank) < 0.32 * torso || Math.max(thigh, shank) > 1.65 * torso) continue;
      spans.push((torso + thigh + shank) / 0.8);
    }
    const size = median(spans),
      torso = median(torsos) / 0.31;
    let pixels = 0,
      n = 0;
    // The face can turn and the swinging foot can be vertical. Combine their votes.
    for (const [a, b] of [
      [0, 3],
      [0, 4],
      [20, 24],
      [21, 25],
    ]) {
      if (!point(f[a]) || !point(f[b])) continue;
      const dx = f[a][0] - f[b][0];
      if (Math.abs(dx) < Math.max(1, 0.018 * (size || torso))) continue;
      pixels += Math.sign(dx);
      n++;
    }
    const body = f.slice(5, 17);
    const coverage = body.filter(point).length / 12;
    const footCoverage = f.slice(20, 26).filter(point).length / 6;
    const confidence = body.reduce((sum, p) => sum + (point(p) ? clip(p[2], 0, 1) : 0), 0) / 12;
    return {
      hip,
      size,
      torso,
      vote: n ? pixels / n : 0,
      quality: 0.45 * confidence + 0.35 * coverage + 0.2 * footCoverage,
    };
  }

  // Use a short moving window: a full-video median breaks on subjects moving toward the camera.
  function analyze(run) {
    const saved = cache.get(run);
    if (saved && saved.frames === run.frames) return saved;
    const rows = Array.from({ length: length(run) }, (_, i) => inspect(run.frames?.[i] || []));
    let segment = 0,
      last = -1;
    rows.forEach((row, i) => {
      if (row.hip) {
        if (last >= 0) {
          const prev = rows[last];
          const ref = Math.max(row.size || row.torso, prev.size || prev.torso);
          if (i - last > 6 || (ref > 0 && distance(row.hip, prev.hip) > ref * 0.48)) segment++;
        }
        last = i;
      }
      row.segment = segment;
    });
    const entry = { frames: run.frames, rows };
    cache.set(run, entry);
    return entry;
  }

  function near(run, n) {
    const { rows } = analyze(run);
    return rows.slice(Math.max(0, n - 6), n + 7).filter((x) => x.segment === rows[n]?.segment);
  }

  function transform(run, frameIndex) {
    const row = analyze(run).rows[frameIndex];
    if (!row?.hip) return null;
    const local = near(run, frameIndex);
    const scale =
      median(local.map((x) => x.size).filter(Boolean)) || median(local.map((x) => x.torso).filter(Boolean));
    if (!Number.isFinite(scale) || scale <= 0) return null;
    return { x: row.hip[0], y: row.hip[1], scale };
  }

  function direction(run, frameIndex) {
    const neighborhood = near(run, frameIndex);
    const score = neighborhood.reduce((sum, x) => sum + x.vote, 0);
    return Math.abs(score) > neighborhood.length * 0.25 ? Math.sign(score) : 0;
  }

  const key = (e) => e && e.side + e.type;
  const label = (e) => (e.side === "left" ? "左" : "右") + "脚" + (e.type === "contact" ? "触地" : "离地");
  function markers(run) {
    return (run.events || [])
      .filter(
        (e) =>
          Number.isInteger(e.frame) &&
          e.frame >= 0 &&
          e.frame < length(run) &&
          ["left", "right"].includes(e.side) &&
          ["contact", "off"].includes(e.type),
      )
      .sort((a, b) => a.frame - b.frame);
  }

  function quality(run, n) {
    const { rows } = analyze(run);
    const r = rows[n];
    if (!r?.hip || !(r.torso || r.size)) return -1;
    const edge = Math.abs(n - (rows.length - 1) / 2) / rows.length;
    const x = run.width ? Math.abs(r.hip[0] / run.width - 0.5) : 0;
    const y = run.height ? Math.abs(r.hip[1] / run.height - 0.5) : 0;
    const stability = near(run, n).filter((s) => s.quality > 0.4).length / Math.min(13, rows.length);
    return r.quality - 0.2 * edge - 0.35 * x - 0.25 * y + 0.2 * stability;
  }
  function bestFrame(run, avoid = -Infinity) {
    let best = frameNo(run, run.start ?? Math.floor(length(run) / 2)),
      score = -1;
    for (let i = 0; i < length(run); i++) {
      if (Math.abs(i - avoid) < Math.max(1, length(run) / 6)) continue;
      const q = quality(run, i);
      if (q > score) {
        best = i;
        score = q;
      }
    }
    return best;
  }

  function ranked(run) {
    const e = markers(run);
    const { rows } = analyze(run);
    const contacts = e.filter((x) => x.type === "contact").length;
    let contactIndex = 0;
    return e
      .map((m, k) => {
        const q = quality(run, m.frame);
        const frac = m.type === "contact" ? (contactIndex++ + 0.5) / contacts : (k + 0.5) / e.length;
        const centered = 1 - Math.abs(frac - 0.5) * 2;
        const cut = rows[m.frame]?.segment;
        const surrounded = [k - 1, k + 1].filter((i) => e[i] && rows[e[i].frame]?.segment === cut).length;
        return { event: m, score: q + centered * 0.25 + surrounded * 0.1, valid: q > 0 || !run.frames };
      })
      .filter((x) => x.valid);
  }
  function pair(a, b) {
    const A = ranked(a),
      B = ranked(b),
      same = a === b || (a.id && a.id === b.id);
    let best = null,
      score = -Infinity;
    for (const u of A)
      for (const v of B) {
        if (key(u.event) !== key(v.event)) continue;
        const i = u.event.frame,
          j = v.event.frame;
        if (same && i >= j) continue;
        const q = u.score + v.score + (u.event.type === "contact" ? 1 : 0);
        if (q > score) {
          best = { a: i, b: j, label: label(u.event), matched: true };
          score = q;
        }
      }
    if (best) return best;
    const first = bestFrame(a);
    return { a: first, b: bestFrame(b, same ? first : undefined), label: "独立选帧", matched: false };
  }

  // Stay inside a continuous athlete track. Never interpolate across an observed subject jump.
  function localMarkers(run, i) {
    const { rows } = analyze(run);
    return markers(run).filter((e) => rows[i]?.segment === rows[e.frame]?.segment);
  }

  function phase(a, b, i, j, fa, fb) {
    const A = localMarkers(a, i),
      B = localMarkers(b, j);
    if (!A.length || !B.length) return null;
    const atA = A.find((e) => e.frame === i),
      atB = B.find((e) => e.frame === j);
    if (atA && atB && key(atA) !== key(atB)) return null;
    const matched = Boolean(atA && atB);
    const knots = [{ a: i, b: j, t: 0, label: matched ? label(atA) : "手动对齐" }];
    for (const sign of [-1, 1]) {
      const earlier = (events, n) =>
        events.filter((e) => (e.frame - n) * sign > 0).sort((p, q) => sign * (p.frame - q.frame));
      const aa = earlier(A, i),
        bb = earlier(B, j);
      let p = 0,
        q = 0,
        prev = knots[0];
      while (p < aa.length && q < bb.length) {
        const u = aa[p],
          v = bb[q];
        if (key(u) !== key(v)) {
          // Accept an unmatched toe-off or a hand-adjusted exact anchor. Do not skip an entire step.
          if (prev.t === 0 && !matched && key(u) === key(atB)) {
            p++;
            continue;
          }
          if (prev.t === 0 && !matched && key(v) === key(atA)) {
            q++;
            continue;
          }
          if (u.type === "off" && v.type === "contact") {
            p++;
            continue;
          }
          if (v.type === "off" && u.type === "contact") {
            q++;
            continue;
          }
          break;
        }
        const da = Math.abs(u.frame - prev.a),
          db = Math.abs(v.frame - prev.b);
        if (!da || !db) break;
        const node = { t: prev.t + sign * Math.max(da, db), a: u.frame, b: v.frame, label: label(u) };
        knots.push(node);
        prev = node;
        p++;
        q++;
      }
    }
    if (knots.length < (matched ? 2 : 3)) return null;
    knots.sort((u, v) => u.t - v.t);
    const first = knots[0],
      last = knots.at(-1),
      min = first.t,
      max = last.t;
    const seconds = Math.max((last.a - first.a) / fa, (last.b - first.b) / fb);
    const hz = (max - min) / seconds;
    function at(t) {
      t = clip(t, min, max);
      let l = 0,
        r = knots.length - 1;
      while (r - l > 1) {
        const m = (l + r) >> 1;
        if (t < knots[m].t) r = m;
        else l = m;
      }
      const x = knots[l],
        y = knots[r],
        f = (t - x.t) / (y.t - x.t);
      return [Math.round(x.a + f * (y.a - x.a)), Math.round(x.b + f * (y.b - x.b))];
    }
    return { min, max, at, hz, knots };
  }

  function timeline(a, b, i, j, mode = "time") {
    if (!length(a) || !length(b)) return null;
    i = frameNo(a, i);
    j = frameNo(b, j);
    const actual = a.timing && b.timing && a.sampleFps > 0 && b.sampleFps > 0;
    const fa = actual ? a.sampleFps : a.fps,
      fb = actual ? b.sampleFps : b.fps;
    if (!(fa > 0 && fb > 0 && Number.isFinite(fa) && Number.isFinite(fb))) return null;
    if (mode === "phase") return phase(a, b, i, j, fa, fb);
    const hz = mode === "frame" ? Math.min(fa, fb) : Math.max(fa, fb);
    const da = mode === "frame" ? 1 : fa / hz,
      db = mode === "frame" ? 1 : fb / hz;
    const min = Math.ceil(-Math.min(i / da, j / db) - 1e-8) || 0;
    const max = Math.floor(Math.min((length(a) - 1 - i) / da, (length(b) - 1 - j) / db) + 1e-8);
    const at = (t) => [frameNo(a, i + da * clip(t, min, max)), frameNo(b, j + db * clip(t, min, max))];
    return { min, max, hz, at, knots: [{ a: i, b: j, t: 0, label: "对齐点" }] };
  }

  const api = { transform, direction, pair, timeline };
  if (typeof module === "object" && module.exports) module.exports = api;
  else global.SprintAlign = api;
})(globalThis);
