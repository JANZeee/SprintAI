"use strict";
// Deployed sessions may still have the original text contract. Do the same
// local evidence check before generation without ever requesting a second completion.
const coachBrief = (() => {
  const mark = "【短答】",
    defaultQ = "这趟跑我最该先看哪里？";
  const title = (q) => String(q || "").split(mark)[0] || defaultQ;
  const ranks = (question, sources, notes, topic) => {
    const terms =
      question.match(
        /离地|换腿|抬腿|抬高|落地|落脚|摆臂|肘|躯干|前倾|屈膝|步频|左右|一边|一条腿|训练量|节奏/g,
      ) || [];
    const hip = ["hips", "hipContact"].includes(topic);
    const score = (n) => {
      let s = 0;
      const text = notes[n.id]?.takeaway || "";
      if (!text) return -100;
      for (const t of terms) if ((n.title + text).includes(t)) s += 2;
      if (/左右|两侧|抬高|一条腿|一边|高低|单侧|抬得/.test(question) && /对称|左右差/.test(text)) s += 10;
      if (hip && /大腿朝向|角度|髋角|髋关节/.test(text)) s += 3;
      if (!/练习|怎么练|训练/.test(question) && /练习|跳步/.test(n.title)) s -= 6;
      return s;
    };
    return [...sources].filter((n) => notes[n.id]).sort((a, b) => score(b) - score(a));
  };
  function sequence(run, packet) {
    if (!packet.training || !run || run.demo) return "";
    const measurements = packet.data.测量,
      topic = Object.keys(measurements)[0];
    const labels = {
      hips: "另一腿髋角",
      hipContact: "另一腿髋角",
      knees: "同侧膝角",
      elbows: "同侧肘角",
      trunk: "上身倾角",
    };
    if (!labels[topic]) return "";
    // The local preview includes the frames already accepted by the tracker.
    const refs = new Set([...measurements[topic].matchAll(/第(\d+)(?:→\d+)?帧/g)].map((m) => +m[1] - 1));
    const lines = [];
    for (let i = 0; i + 1 < run.events.length; i++) {
      const a = run.events[i],
        b = run.events[i + 1];
      if (
        a.type !== "contact" ||
        b.type !== "off" ||
        a.side !== b.side ||
        b.frame - a.frame < 3 ||
        !refs.has(topic === "hips" ? b.frame : a.frame)
      )
        continue;
      const other = a.side === "left" ? "right" : "left";
      const key = {
        hips: other + "Hip",
        hipContact: other + "Hip",
        knees: a.side + "Knee",
        elbows: a.side + "Elbow",
        trunk: "trunk",
      }[topic];
      const frames = [a.frame, Math.floor((a.frame + b.frame) / 2), b.frame];
      const angles = frames.map((f) => run.angles[f]?.[key]);
      if (!angles.every((x) => Number.isFinite(x) && x >= 0 && x <= 180)) continue;
      let continuous = true;
      for (let f = a.frame + 1; f <= b.frame; f++) {
        const v = run.angles[f]?.[key];
        if (!Number.isFinite(v) || Math.abs(v - run.angles[f - 1][key]) > 32) {
          continuous = false;
          break;
        }
      }
      if (continuous)
        lines.push(
          (a.side === "left" ? "左脚" : "右脚") +
            frames.map((f) => f + 1).join("/") +
            "帧 " +
            angles.map((x) => x.toFixed(1)).join("/") +
            "°",
        );
      if (lines.length === 2) break;
    }
    return lines.length ? "着地/支撑中段/离地的" + labels[topic] + "，" + lines.join("，") + "。" : "";
  }
  function compose(q, preview, notes, run, full = preview, level = 2) {
    const topic = Object.keys(preview.data.测量)[0];
    const first = title(q);
    const hand =
      "你是资深短跑教练。先看跑段和同一动作的连续几步，再看上身影响。只抓一件事，证据不够先不改。直接回答要不要改和原因，回看和复测说清看哪里。每栏一句口语，尽量二十五字内，别重复或报数。";
    const why = topic === "hips" ? "离地不等于抬腿最高点。别把夹角当腿高，不要求左右一样。" : "";
    const pick = ranks(q, preview.sources, notes, topic).find(
      (n) => !/[<>\n]|伤|疼|痛|诊断|处方/.test(notes[n.id].takeaway),
    );
    let result = first + mark + hand;
    if (Array.from(result).length > 300)
      result = first + mark + "像资深短跑教练，先回答，再说回看和复测方法。每栏一句短口语。";
    if (Array.from(result).length > 300) return q;
    for (const bit of [
      why,
      level >= 1 ? sequence(run, full) : "",
      level === 2 && pick ? "本地资料要点：" + notes[pick.id].takeaway : "",
    ]) {
      if (Array.from(result + bit).length <= 300) result += bit;
    }
    return result;
  }
  function valid(before, after, q) {
    const a = before.data.测量,
      b = after.data.测量;
    return (
      before.training === after.training &&
      Object.keys(a)[0] === Object.keys(b)[0] &&
      a[Object.keys(a)[0]] === b[Object.keys(b)[0]] &&
      (!q.includes("本地资料要点：") || after.sources.some((n) => n.id === before.highlightId))
    );
  }
  return { title, ranks, compose, valid, sequence, mark };
})();
if (typeof module === "object") module.exports = coachBrief;
