const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const get = (name) => fs.readFileSync(require.resolve("../static/" + name), "utf8");
const coachBrief = require("../static/brief.js");

const plan = (patch = {}) => ({
  kind: "plan",
  method: "openai",
  model: "GPT",
  topic: "foot",
  question: "我的落脚位置怎么样？" + coachBrief.mark + "内部指令",
  answer: [
    "本次重点｜旧标题",
    "教练解读｜你问的是：我的落脚位置怎么样？先别急着改。先别急着改！",
    "回看｜先别急着改。停在鞋底刚碰地时。",
    "动捕读数｜第 9 帧距离 3.2%。第 9 帧距离 3.2%。",
    "练习示例｜多做一次练习。",
    "依据｜旧答复尾注",
  ].join("\n"),
  inputs: { 测量: "内部数据" },
  frames: [8],
  sources: [{ id: "r1", title: "落脚研究", year: 2024, source: "https://example.org/", text: "引用长文" }],
  ...patch,
});

async function ui(messages, patch = {}) {
  const elements = {
    dialogBody: { querySelector: () => null },
    planSave: {},
    planPrint: {},
    print: { querySelector: () => null },
  };
  let html = "",
    blob,
    printed = false;
  const ctx = {
    d: { name: "race.mp4", stage: "途中跑", messages, angles: [], summary: {}, events: [], ...patch },
    document: { addEventListener() {} },
    window: {
      print: () => {
        printed = true;
      },
    },
    dialog: { close() {} },
    $: (id) => elements[id],
    modal: (_, content) => {
      html = content;
    },
    engines: { describe: (m) => (m.method === "llama" ? "Qwen4" : "规则") },
    esc: (s) => String(s).replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
    api: async (p) => JSON.parse(get(p.split("/").pop())),
    Blob,
    download: (b) => {
      blob = b;
    },
    coachBrief,
    icon: () => "",
    frameLinks: ({ frames }) => frames.map((f) => "F" + (f + 1)).join(" "),
    reportGraph: () => "图表",
    sources: ({ sources }) => sources.map((r) => r.title).join(" "),
  };
  vm.createContext(ctx);
  vm.runInContext(get("guidance.js") + ";this.ready=guidance.ready;", ctx);
  await ctx.ready;
  vm.runInContext(get("report.js") + ";this.reports=reports", ctx);
  return {
    reports: ctx.reports,
    open(mode = "latest") {
      ctx.reports.show(mode);
      return html;
    },
    async outputs(mode = "latest") {
      ctx.reports.show(mode);
      elements.planSave.onclick();
      await elements.planPrint.onclick({ currentTarget: elements.planPrint });
      assert.equal(printed, true);
      return [html, elements.print.innerHTML, await blob.text()];
    },
  };
}
const once = (s, text) => assert.equal(s.split(text).length - 1, 1, s);

test("screen, PDF and text show the same concise findings and no raw conversation", async () => {
  const m = plan(),
    t = await ui([m]);
  const [screen, pdf, text] = await t.outputs();
  for (const s of [screen, pdf, text]) {
    assert.match(s, /途中跑 · 落脚位置/);
    for (const word of ["先别急着改", "停在鞋底刚碰地时", "第 9 帧距离 3.2%", "落脚研究"]) once(s, word);
    assert.doesNotMatch(s, /我的落脚位置|内部|旧标题|旧答复|多做一次|完整答复|引用长文|【短答】/);
  }
  assert.match(screen, /film-target/);
  assert.match(pdf, /图表/);
  assert.match(text, /example\.org/);
  const chat = t.reports.history(m, 0);
  once(chat, "我的落脚位置怎么样");
  once(chat, "先别急着改");
  assert.match(chat, /data-reader="0"/);
  assert.match(chat, /F9/);
  assert.doesNotMatch(chat, /内部/);
});

test("comparison shares repeated findings, preserving separate suggestions and source", async () => {
  const a = plan();
  const b = plan({ method: "llama", answer: a.answer.replace("鞋底刚碰地", "鞋底刚离地") });
  const t = await ui([a, b]);
  assert.match(t.reports.history(b, 1), /data-pair/);
  for (const s of await t.outputs("compare")) {
    for (const word of ["先别急着改", "鞋底刚碰地", "鞋底刚离地", "落脚研究", "第 9 帧距离"]) once(s, word);
    assert.match(s, /Qwen4/);
    assert.match(s, /GPT/);
  }
  const same = await ui([a, plan({ method: "llama" })]);
  for (const s of await same.outputs("compare")) {
    once(s, "先别急着改");
    once(s, "鞋底刚碰地");
    assert.match(s, /GPT 和 Qwen4/);
  }
});

test("pairing keeps phase distinctions and refuses unrelated frames and splits", async () => {
  const a = plan({ topic: "hips", question: "换腿要注意什么？" });
  const b = { ...a, method: "llama", topic: "hipContact" };
  const pair = await ui([a, b]);
  const dual = pair.open("compare");
  assert.match(dual, /GPT · 离地/);
  assert.match(dual, /Qwen4 · 落地/);
  const frame = plan({ topic: "current", question: "分析当前帧" });
  const mixed = await ui([frame, { ...frame, method: "llama", frames: [9] }]);
  assert.equal(mixed.open("compare"), "");
  assert.match(mixed.open(), /第 10 帧/);
  const different = await ui([a, { ...b, split: { mps: 7 } }]);
  assert.equal(different.open("compare"), "");
});

test("greetings and skeleton exports do not bring back unrelated coaching", async () => {
  const hello = plan({ question: "你好" });
  const t = await ui([hello]);
  assert.match(t.reports.history(hello, 0), /你好/);
  assert.doesNotMatch(t.reports.history(hello, 0), /停在|旧标题|动捕读数|data-reader/);
  assert.equal(t.open(), "");
  const copy = await ui([plan()], { name: "SprintAI-12345678abcdef00.mp4" });
  for (const s of await copy.outputs()) {
    assert.match(s, /无画线的原片/);
    assert.doesNotMatch(s, /停在|落脚研究|第 9 帧|图表|film-target/);
  }
});

test("training keeps its condition and retest only when explicitly requested and supported", async () => {
  const m = plan({
    question: "怎么练习落脚？",
    answer: [
      "教练解读｜先核对脚的位置。",
      "回看｜检查脚踝。",
      "纠错尝试｜只有重复出现时才调整。",
      "练习示例｜用熟悉的动作慢跑。",
      "复测｜再拍同一段。",
      "提示语｜脚步轻快。",
    ].join("\n"),
  });
  const trial = await ui([m]);
  for (const s of await trial.outputs()) {
    for (const word of ["只有重复出现", "用熟悉的动作慢跑", "再拍同一段", "脚步轻快", "不适就停"])
      once(s, word);
  }
  for (const msg of [
    { ...m, question: "落脚如何？" },
    { ...m, answer: m.answer.replace("先核对脚的位置", "证据不足") },
  ]) {
    const t = await ui([msg]);
    for (const s of await t.outputs()) assert.doesNotMatch(s, /熟悉的动作慢跑|再拍同一段/);
  }
});

test("preserve measured decimal values and escape answer text", async () => {
  const m = plan({ answer: "教练解读｜先看<脚>。\n动捕读数｜角度 1.25°。角度 12.5°。" });
  const t = await ui([m]);
  const [screen, pdf, text] = await t.outputs();
  for (const s of [screen, pdf]) assert.match(s, /&lt;脚&gt;/);
  for (const s of [screen, pdf, text]) {
    once(s, "1.25°");
    once(s, "12.5°");
  }
});
