const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const code = fs.readFileSync(require.resolve("../static/overview.js"), "utf8");

const run = (id) => ({
  id,
  revision: id + "v",
  stage: "途中跑",
  name: "短跑.mp4",
  messages: [{ question: "你好", answer: "不应混入总评" }],
  summary: { cadence: 182 },
});
const review = (d, patch = {}) => ({
  revision: d.revision,
  headline: "看这两步换腿。",
  watch: "回看鞋底离开跑道时另一条大腿的位置。",
  next: "下趟照常跑同一段。",
  state: "ready",
  topic: "hips",
  method: "rule",
  model: "",
  notes: [],
  grid: {},
  papers: [],
  sources: [],
  frames: [10, 4],
  facts: {},
  ticket: "t",
  ...patch,
});
function ui() {
  const dom = {};
  const $ = (id) =>
    (dom[id] ??= {
      dataset: {},
      setAttribute() {},
      classList: { toggle() {} },
      querySelector() {
        return null;
      },
    });
  const state = {
    autoReview: true,
    coach: { available: false },
    llama: { available: true },
    openai: { configured: true, models: { "test-gpt": "test" } },
  };
  let rendered = "";
  const context = {
    d: run("a"),
    document: {
      addEventListener(type, fn) {
        if (type === "click") context.click = fn;
      },
    },
    modal(_title, body) {
      $("dialogBody").innerHTML = body;
    },
    Blob,
    download(blob) {
      context.saved = blob;
    },
    dialog: { open: false },
    $,
    window: {
      print: () => {
        rendered = $("print").innerHTML;
      },
    },
    asking: false,
    engines: { status: () => state, describe: () => "本机模型" },
    root: () => "/api/runs/" + context.d.id,
    icon: () => "",
    esc: (s) =>
      String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;"),
    showError(err) {
      throw err;
    },
    reportGraph: () => "<chart />",
    clearTimeout() {},
    setTimeout(fn) {
      context.pending = fn;
      return 1;
    },
    api: async () => ({ revision: context.d.revision, report: review(context.d) }),
  };
  vm.createContext(context);
  vm.runInContext(code + ";this.review=firstReview", context);
  return { context, api: context.review, $, state, printed: () => rendered };
}

test("old sessions, demos and reopening recordings never start a new model job", async () => {
  const { context, api, state } = ui();
  const requests = [];
  context.api = async (...args) => {
    requests.push(args);
    return { revision: context.d.revision, report: null };
  };
  state.autoReview = false;
  await api.attach(context.d);
  assert.equal(api.optionsUI(), "");
  state.autoReview = true;
  context.d.demo = true;
  await api.attach(context.d);
  context.d.demo = false;
  await api.attach(context.d);
  assert.deepEqual(requests, [["/api/runs/a/overview"]]);
  assert.equal(api.current(), null);
});

test("switching video discards a late response even if the previous record had a report", async () => {
  const { context, api, $ } = ui();
  let resolve;
  const old = context.d;
  context.api = () => new Promise((done) => (resolve = done));
  const read = api.attach(old);
  context.d = run("b");
  context.api = async () => ({ revision: "bv", report: review(context.d, { headline: "第二段" }) });
  await api.attach(context.d);
  resolve({ revision: "av", report: review(old, { headline: "第一段" }) });
  await read;
  assert.equal(api.current().revision, "bv");
  assert.ok(!$("firstReview").innerHTML.includes("第一段"));
});

test("background completion keeps the athlete in the conversation and preserves their draft", async () => {
  const { context, api, $ } = ui();
  let ready = false;
  context.api = async () => ({
    revision: "av",
    report: review(context.d, { state: ready ? "ready" : "working" }),
  });
  await api.attach(context.d);
  api.showThread();
  $("question").value = "怎么练？";
  ready = true;
  await context.pending();
  assert.equal($("firstReview").hidden, true);
  assert.equal($("chat").hidden, false);
  assert.equal($("question").value, "怎么练？");
  assert.equal(api.current().state, "ready");
});

test("cloud images and paper search are distinct opt-ins", () => {
  const { api, $ } = ui();
  $("reviewEngine").value = "auto";
  $("reviewOnline").checked = false;
  api.bindOptions();
  assert.equal(api.options().vision, false);
  $("reviewEngine").value = "test-gpt";
  $("reviewEngine").onchange();
  assert.equal(api.options().vision, false);
  $("reviewVision").checked = true;
  assert.equal(api.options().vision, true);
  assert.equal(api.options().online, false);
  $("reviewEngine").value = "auto";
  $("reviewEngine").onchange();
  assert.equal($("reviewVision").checked, false);
  $("reviewOnline").checked = true;
  assert.equal(api.options().vision, false);
  assert.equal(api.options().online, true);
});

test("print excludes old answers, redundant lead-ins and unverified cadence", async () => {
  const { context, api, printed } = ui();
  await api.attach(context.d);
  await api.print();
  assert.match(printed(), /照常跑同一段/);
  assert.doesNotMatch(printed(), /你好|不应混入总评|下趟照常|182/);
  assert.match(printed(), /<chart/);
  context.d.timing = true;
  await api.print();
  assert.match(printed(), /182 步/);
});

function detailed() {
  const app = ui();
  const { context, $ } = app;
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve("../static/report_graph.js"), "utf8"), { window });
  context.reportGraph = window.reportGraph;
  context.d.frameCount = 6;
  context.d.angles = Array.from({ length: 6 }, () => ({
    leftElbow: 75,
    rightElbow: 88,
    leftKnee: 135,
    rightKnee: 145,
    trunk: 10,
    rightHip: 109,
  }));
  context.d.events = [
    { frame: 0, type: "contact", side: "left" },
    { frame: 4, type: "off", side: "left" },
  ];
  const report = review(context.d, {
    areas: ["elbows", "trunk", "hips", "foot"].map((topic, i) => ({
      title: ["摆臂", "躯干", "换腿", "落脚"][i],
      observation: "观察" + i,
      cue: "提示" + i,
      topic,
      fact: "本机读数" + i,
      extra: "补充" + i,
      reliable: i !== 1,
      frames: [[0, 4], [], [4], [0]][i],
    })),
    priority: "foot",
    drill: { name: "落脚练习", how: "原地交替踏步", check: "逐帧核对落脚" },
    limit: "二维画面",
    curves: { elbows: "补充0", hips: "髋角变化" },
    grid: { frames: [0, 4], labels: ["第 1 帧 · 左脚触地", "第 5 帧 · 左脚离地"], legend: "上下对照" },
  });
  context.api = async () => ({ revision: context.d.revision, report });
  $("reviewCurve").scrollIntoView = () => {};
  const click = (review, topic) =>
    context.click({ target: { closest: () => ({ dataset: { review, topic } }) } });
  return { ...app, report, click };
}

test("four areas preserve local frame ids, selected graph samples and training in every format", async () => {
  const { context, $, api, click, printed } = detailed();
  await api.attach(context.d);
  api.full();
  const html = $("dialogBody").innerHTML;
  assert.match(html, /落脚<span class="review-priority"/);
  assert.match(html, /待核对/);
  assert.match(html, /<details><summary>查看本机读数/);
  assert.match(html, /图中未测足角/);
  assert.equal(html.match(/补充0/g).length, 1);
  click("curve", "elbows");
  assert.match($("reviewCurve").innerHTML, /左脚触地至离地/);
  assert.match($("reviewCurve").innerHTML, /data-joint="Elbow" >/);
  click("curve", "hips");
  assert.match($("reviewCurve").innerHTML, /右髋角 <strong>109.0°/);
  click("save");
  const txt = await context.saved.text();
  assert.match(txt, /第 1、5 帧/);
  assert.match(txt, /髋角变化/);
  await api.print();
  assert.match(printed(), /1 \/ 2[^]*review-evidence[^]*2 \/ 2[^]*review-pair[^]*data-joint="Knee"/);
  assert.doesNotMatch(printed(), /<button|<details|不应混入总评|data-joint="Hip"/);
  for (const output of [html, $("firstReview").innerHTML, printed(), txt]) {
    for (let i = 0; i < 4; i++) {
      assert.ok(output.includes("观察" + i));
      assert.ok(output.includes("提示" + i));
    }
    assert.match(output, /原地交替踏步[^]*逐帧核对落脚/);
  }
});

test("empty areas keep legacy layout, malformed frames and model markup stay out of HTML", async () => {
  const { context, $, api, report, printed } = detailed();
  report.areas[0].title = report.drill.name = report.areas[2].extra = '<img src=x onerror="alert()">';
  report.areas[0].frames = [0, 4, -1, 6, 3.5, '1" autofocus="true'];
  for (const row of context.d.angles) delete row.trunk;
  await api.attach(context.d);
  api.full();
  await api.print();
  for (const output of [$("firstReview").innerHTML, $("dialogBody").innerHTML, printed()]) {
    assert.match(output, /&lt;img/);
    assert.doesNotMatch(output, /<img src=x|autofocus|data-go="(?:6|-1|3.5)"|data-topic="trunk"/);
  }
  report.areas = [];
  await api.attach(context.d);
  await api.print();
  assert.doesNotMatch(printed(), /review-evidence|review-drill/);
  assert.match(printed(), /data-joint="Hip"/);
});
test("arm replay uses the measured side and midpoint, dropping an occluded arm", async () => {
  const { api, context, report, printed } = detailed();
  report.priority = "elbows";
  const d = context.d;
  d.width = d.height = 180;
  d.frames = Array.from({ length: 6 }, () => {
    const row = Array.from({ length: 26 }, () => [0, 0, 0]);
    for (const i of [5, 6]) row[i] = [70, 20, 0.9];
    for (const i of [11, 12]) row[i] = [70, 90, 0.9];
    row[7] = [82, 55, 0.95];
    row[9] = [110, 65, 0.9];
    return row;
  });
  await api.attach(d);
  await api.print();
  assert.match(printed(), /class="arm-sequence"/);
  assert.match(printed(), /3 帧/);
  d.frames[2][7][2] = 0.1;
  await api.print();
  assert.doesNotMatch(printed(), /class="arm-sequence"/);
});
