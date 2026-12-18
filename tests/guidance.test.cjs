const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  vm = require("node:vm");
const get = (name) => fs.readFileSync(require.resolve("../static/" + name), "utf8");
const coachBrief = require("../static/brief.js");
const run = {
  name: "example.mp4",
  id: "example",
  revision: "rev",
  timing: false,
  summary: { cadence: 200 },
  messages: [],
  frameCount: 65,
  events: [1, 9, 21, 29, 41, 49].map((f, i) => ({
    frame: f,
    side: [2, 3].includes(i) ? "right" : "left",
    type: i % 2 ? "off" : "contact",
  })),
  angles: Array.from({ length: 65 }, (_, i) => ({
    leftHip: 140 - i,
    rightHip: 160 - i,
    leftKnee: 162 - i,
    rightKnee: 151 - i,
    trunk: 8,
  })),
};
async function ui() {
  const context = {
    coachBrief,
    window: { segmentTool: { read: () => null } },
    api: async (p) => JSON.parse(get(p.split("/").pop())),
  };
  vm.createContext(context);
  vm.runInContext(get("guidance.js") + ";this.guide=guidance", context);
  await context.guide.ready;
  return context.guide;
}
test("local replies stay on topic when the first word is a greeting", async () => {
  const g = await ui();
  for (const q of ["你好", "教练，您好！", "hi", "你好呀", "早上好"]) assert.equal(g.classify(q), "greeting");
  assert.match(g.localAnswer("你好，我这次步频多少", run), /没确认/);
  assert.match(g.localAnswer("速度是多少", run), /标定/);
  assert.equal(g.localAnswer("你好，落地时膝盖弯得多吗？", run), "");
  assert.equal(g.classify("教练你好，胳膊怎么摆"), "report");
  assert.equal(g.classify("天气怎么样"), "other");
  assert.match(g.localAnswer("看不懂", run), /想继续看/);
});
test("match the swing hip to the support foot, never smooth through missing data", () => {
  const packet = { training: true, data: { 测量: { hips: "第10帧左脚离地，第30帧右脚离地" } } };
  const text = coachBrief.sequence(run, packet);
  assert.match(text, /左脚2\/6\/10帧 159.0\/155.0\/151.0/);
  assert.match(text, /右脚22\/26\/30帧 119.0\/115.0\/111.0/);
  const broken = structuredClone(run);
  broken.angles[3].rightHip = null;
  assert.doesNotMatch(coachBrief.sequence(broken, packet), /左脚/);
  assert.equal(coachBrief.sequence({ ...run, demo: true }, packet), "");
});
test("timing, segment and curve inputs respect units, question limits and provenance", async () => {
  const g = await ui();
  const preview = {
    training: true,
    data: { 测量: { hips: "第10帧左脚离地，第30帧右脚离地", knees: "第2→6帧，第22→26帧" } },
  };
  const q = g.overview(run, g.general, preview, null);
  assert.match(q, /时间未核实/);
  assert.doesNotMatch(q, /200步/);
  assert.match(q, /另腿髋/);
  assert.match(q, /同侧膝/);
  const split = { start: 2, end: 40, distance: 4, seconds: 0.5, mps: 8 };
  const real = g.overview({ ...run, timing: true }, g.general, preview, split);
  assert.match(real, /每分钟200步/);
  assert.equal(g.storedSplit({ question: real }, run).mps, 8);
  assert.equal(g.name(q), g.general);
  assert([...real].length <= 300);
  assert(!real.includes(run.name));
});
test("never silently change the topic when preparing a short prompt", () => {
  const full = { training: true, data: { 测量: { hips: "原读数" } }, sources: [] };
  assert.ok(coachBrief.valid(full, full, "问题"));
  assert.ok(!coachBrief.valid(full, { ...full, data: { 测量: { foot: "原读数" } } }, "问题"));
  assert.equal(coachBrief.compose("问".repeat(300), full, {}, run), "问".repeat(300));
});
