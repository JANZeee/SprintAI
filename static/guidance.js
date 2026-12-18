"use strict";
const guidance = (() => {
  let rules,
    notes = {};
  const ready = Promise.all([api("/static/intent.json"), api("/static/coach_notes.json")])
    .then(([r, n]) => {
      rules = r;
      notes = n;
    })
    .catch(() => {});
  const topicNames = {
    hips: "换腿",
    hipContact: "落地时换腿",
    knees: "支撑期屈膝",
    foot: "落脚位置",
    trunk: "躯干姿势",
    elbows: "摆臂",
    timing: "步频和支撑",
    splitSpeed: "分段均速",
    stride: "步幅",
  };
  const general = "综合分析这趟跑，动作和脚步有什么值得回看的？";
  const name = (q) => coachBrief.title(q);
  const question = (m) => name(m.question);
  const isCopy = (run) => run.name?.match(/^SprintAI-([a-f0-9]{16})(?:\.motion)?(?: \(\d+\))?\.mp4$/i)?.[1];
  const chats = new WeakMap();
  function classify(text) {
    if (!text.trim()) return "report";
    const q = text.toLowerCase().replace(/[\s,，.。！？!?：:、~～…！·]+/g, "");
    if (!rules) return "other";
    const norm = q.replace(/^(?:ai教练|教练|老师)/, "") || q;
    for (const k of ["greeting", "thanks", "help", "follow"])
      if (new RegExp(rules[k], "u").test(norm)) return k;
    return new RegExp(rules.sport, "u").test(norm) ? "report" : "other";
  }
  function localAnswer(text, run) {
    const type = classify(text);
    if (!rules) return "问答规则加载失败，请刷新后再试。";
    if (type === "follow") {
      const prev = run.messages.findLast(
        (m) => m.kind === "plan" && topicNames[m.topic] && classify(question(m)) === "report",
      );
      if (prev && !isCopy(run)) {
        const content = parse(prev);
        const check = /练|改|怎么办|怎么做/.test(text)
          ? content.纠错尝试 || content.回看
          : content.回看 || content.复测;
        if (check && /讲人话|看不懂|简单|意思|简洁/.test(text)) {
          const hints = {
            hips: "脚刚离地时暂停，看另一条大腿摆到哪儿，再看上身有没有跟着动。不要只按角度高低改动作。",
            hipContact: "脚刚落地时，另一条腿可能还在往上摆。接着慢放，别把这一帧当作最高点。",
            knees: "脚落地后，看看膝盖自然弯下来时，髋部有没有突然下沉。",
            elbows: "看手臂前后摆动时有没有停住，再核对手腕的标记有没有跳走。",
            foot: "把视频停在鞋底刚碰地的瞬间，看脚踝在髋部前面多远。只看这个距离还不能判断刹车。",
            trunk: "找一条竖直的背景线，看看落地时肩和髋是不是一起移动。",
          };
          if (hints[prev.topic]) return hints[prev.topic];
        }
        if (check) return topicNames[prev.topic] + "这一项，可以这样核对。" + plain(check);
      }
    }
    if (type !== "report") return rules.answers[type];
    if (/疼|痛|康复|拉伤|受伤|治疗|诊断/.test(text))
      return "跑姿视频不能判断伤病。请先暂停引起疼痛的练习，向专业人员咨询。";
    if (
      /(?:步长|步幅)(?:多少|是多少|多长|几米|有多大|怎么算|怎么测|能看出来吗|能测吗)?[呀呢嘛吗？?。]*$/.test(
        text,
      )
    )
      return "这段视频没有逐步标定落脚位置，算不出可靠步幅。区间均速和全片步频也不能直接相除。";
    if (
      !/分析|如何|怎么练|改善|影响|动作|变化|结合|建议|快慢|提升|提高|不稳|太|偏|正常|合适|最快|最慢|最长|最短/.test(
        text,
      )
    ) {
      const time = /步频|步率|每秒几步|每分钟几步|(?:支撑|腾空|触地|接地)(?:的)?(?:时长|时间|多久)/.test(
        text,
      );
      const speed =
        /均速|跑多快|跑得多快|跑速|时速|每秒几米|速度/.test(text) &&
        !/手臂|摆|腿|肘|膝|关节|髋|角/.test(text);
      if (time || speed)
        return [time ? timing(run) : "", speed ? speedText(window.segmentTool.read(run)) : ""].join("");
    }
    return "";
  }
  function showLocal(run, q, answer) {
    const pending = chats.get(run) || [];
    pending.push({ question: q, answer, at: run.messages.length });
    chats.set(run, pending.slice(-12));
  }
  function localRows(run, i) {
    return (chats.get(run) || [])
      .filter((m) => m.at === i)
      .map((m) => bubble(m.question, m.answer))
      .join("");
  }
  const bubble = (q, text) =>
    `<div class="q">${esc(q)}</div><div class="byline">本机回复</div><div class="ans local-reply">${esc(text)}</div>`;
  function gaps(run) {
    const contacts = run.events.filter((e) => e.type === "contact"),
      series = [];
    for (let i = 1; i < contacts.length; i++) {
      const a = contacts[i - 1],
        b = contacts[i];
      if (a.side === b.side || b.frame <= a.frame) {
        series.length = 0;
        continue;
      }
      series.push(b.frame - a.frame);
      if (series.length === 6) break;
    }
    return series.length >= 2 && Math.max(...series) <= Math.min(...series) * 1.75 ? series : [];
  }
  function timing(run) {
    const s = run.summary;
    if (!run.timing || run.demo) return "还没确认真实采样帧率，暂时算不出每分钟多少步。请先核对拍摄帧率。";
    return (
      (s.cadence
        ? `平均步频 ${s.cadence} 步/分，约 ${(s.cadence / 60).toFixed(2)} 步/秒。`
        : "连续交替触地的样本不足，无法计算步频。") +
      (s.contactMs ? `支撑时间中位数 ${s.contactMs} 毫秒。` : "支撑时长数据不足。") +
      (s.flightMs ? `腾空时间中位数 ${s.flightMs} 毫秒。` : "腾空时长数据不足。")
    );
  }
  function speedText(s) {
    return s
      ? `第 ${s.start + 1} 至 ${s.end + 1} 帧，${s.distance} 米用时 ${s.seconds.toFixed(3)} 秒。区间均速 ${s.mps.toFixed(2)} 米/秒，约 ${s.kmh.toFixed(1)} 公里/小时。`
      : "没有区间距离和计时，暂时算不出跑速。请点「标定速度」设置两条标线间的距离和用时。";
  }
  function storedSplit(m, run) {
    if (m.split) return m.split;
    const meta = m.question?.split(coachBrief.mark)[1];
    const match = meta?.match(/区间(\d+)-(\d+)帧([\d.]+)米([\d.]+)秒均速([\d.]+)米每秒/);
    if (!match) return null;
    const [, a, b, meters, time, speed] = match.map(Number);
    if (!(a >= 1 && b > a && b <= run.frameCount && meters > 0 && time > 0 && speed > 0 && speed <= 20))
      return null;
    return { start: a - 1, end: b - 1, distance: meters, seconds: time, mps: speed, kmh: speed * 3.6 };
  }
  function parse(m) {
    return Object.fromEntries((m.answer || "").split("\n").map((line) => line.split("｜")));
  }
  const plain = (t) =>
    String(t || "")
      .replaceAll("先不用抬高哪条腿，", "先不用单独抬高一条腿。")
      .replaceAll("证据不足以判断", "目前看不出")
      .replaceAll("髋角受肩髋连线影响", "上身姿势也会改变髋角")
      .replaceAll("慢放离地帧", "脚刚离地时暂停，")
      .replaceAll("摆动腿大腿与地面关系", "另一条大腿的方向")
      .replaceAll("左右抬腿高度是否真有差异", "两边抬腿高度是否不同")
      .replaceAll("肩髋连线有无偏移", "上身有没有倾斜")
      .replaceAll("先核准各自的", "认准")
      .replaceAll("再追到大腿最高处", "再看到大腿抬得最高时")
      .replaceAll("两趟都按", "再拍一趟，两次都按")
      .replaceAll("先确认左右各重复几步再换边比", "多看几步再比较")
      .replaceAll("对侧脚", "另一只脚")
      .replaceAll("髋内角", "髋角")
      .replaceAll("肩髋连线", "肩膀到髋的连线")
      .replaceAll("支撑中点", "脚撑地到一半时")
      .replaceAll("摆动腿大腿", "向前摆的大腿")
      .replaceAll("动作时相", "动作阶段")
      .replaceAll("复拍", "再拍一次");
  // Use only frames chosen by the local evidence extractor. Minimise data
  // in the old text-only contract and keep the clean question in the UI.
  function overview(run, q, full, split) {
    const contacts = gaps(run);
    const s = run.summary;
    const time =
      run.timing && s.cadence
        ? `每分钟${s.cadence}步。` +
          (s.contactMs ? `支撑${s.contactMs}毫秒。` : "") +
          (s.flightMs ? `腾空${s.flightMs}毫秒。` : "")
        : `时间未核实，不能换算每分钟步数。${contacts.length ? "落脚间隔候选" + contacts.join("/") + "帧。" : ""}`;
    const speed = split
      ? `区间${split.start + 1}-${split.end + 1}帧${split.distance}米${split.seconds.toFixed(3)}秒均速${split.mps.toFixed(2)}米每秒。`
      : "无距离计时，不能猜跑速。";
    const prompt =
      name(q) +
      coachBrief.mark +
      "你是资深短跑教练。综合判断，只讲最有把握的一点和怎么回看，简短口语，证据不够先别改。" +
      time +
      speed;
    if (Array.from(prompt).length > 300) return q;
    let result = prompt;
    if (!full.training || run.demo) return result;
    const vals = [],
      groups = new Map();
    for (const k of ["hips", "knees", "elbows", "trunk"]) {
      const line = full.data.测量[k];
      if (!line) continue;
      const trace = coachBrief.sequence(run, { training: true, data: { 测量: { [k]: line } } });
      if (!trace) continue;
      const text = trace.split("，").slice(1).join("，");
      const label = { hips: "另腿髋", knees: "同侧膝", elbows: "同侧肘", trunk: "上身倾" }[k];
      for (const match of text.matchAll(/([左右]脚[0-9/]+帧) ([0-9./]+)°/g)) {
        const column = match[1];
        if (!groups.has(column)) groups.set(column, []);
        groups.get(column).push(
          label +
            match[2]
              .split("/")
              .map((n) => Math.round(Number(n)))
              .join("/"),
        );
      }
    }
    for (const [step, items] of groups) vals.push(step + " " + items.join(" ") + "。");
    if (vals.length) {
      result += "着地/中段/离地近似角度，按支撑脚分。";
      for (const row of vals) if (Array.from(result + row).length <= 300) result += row;
    }
    return Array.from(result).length <= 300 ? result : prompt;
  }
  async function prepare(run, body) {
    const url = "/api/runs/" + run.id + "/evidence";
    const check = (data) => api(url, "POST", data);
    const q = body.question;
    if (body.provider === "ollama") return { body };
    const fullMode = /综合分析/.test(q);
    const split =
      (fullMode || /跑速|速度|时速|均速|多快|每秒几米/.test(q)) && !run.demo ? segmentTool.read(run) : null;
    if (split) body = { ...body, split };
    const original = await check(body);
    if (original.local || original.briefVersion >= 2) return { body, preview: original };
    const full =
      body.provider === "llama" && original.training
        ? await check({ ...body, provider: "openai" })
        : original;
    const topic = Object.keys(original.data.测量)[0];
    if (!original.training && original.data.测量.overview && isCopy(run))
      return { local: "这段像是已经画过骨架的视频，脚步标记又不连续。请打开无画线的原片，先核对左右脚。" };
    for (const level of fullMode ? [2] : [2, 1, 0]) {
      const composed = fullMode
        ? overview(run, q, full, split)
        : coachBrief.compose(q, original, notes, run, full, level);
      if (composed === q) break;
      const highlight = original.sources.find((n) => notes[n.id] && composed.includes(notes[n.id].takeaway));
      try {
        const preview = await check({ ...body, question: composed });
        if (coachBrief.valid({ ...original, highlightId: highlight?.id }, preview, composed))
          return { body: { ...body, question: composed }, preview };
      } catch (e) {
        if (!level) throw e;
      }
    }
    return { body, preview: original };
  }
  return {
    ready,
    storedSplit,
    classify,
    topicNames,
    general,
    name,
    question,
    isCopy,
    localAnswer,
    showLocal,
    localRows,
    bubble,
    gaps,
    timing,
    speedText,
    parse,
    plain,
    overview,
    prepare,
    note: (n) => notes[n.id],
  };
})();
