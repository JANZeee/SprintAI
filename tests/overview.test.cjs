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
    document: { addEventListener() {} },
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
    esc: String,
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
