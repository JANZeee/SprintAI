const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const js = fs.readFileSync(require.resolve("../static/segment.js"), "utf8");

function fixture(timing = false) {
  const cache = new Map();
  const run = { id: "test", revision: "v1", frameCount: 250, timing, fps: 30, sampleFps: 120, messages: ["old"] };
  const localStorage = {
    getItem: (k) => cache.get(k) ?? null,
    setItem: (k, v) => cache.set(k, v),
    removeItem: (k) => cache.delete(k),
  };
  let fields;
  const $ = (id) => (fields[id] ??= { id, value: "" });
  const context = {
    window: {},
    localStorage,
    d: run,
    frame: 0,
    $,
    esc: (v) => String(v),
    modal: (_, html) => {
      fields = {};
      for (const m of html.matchAll(/<input [^>]*id="([^"]+)"[^>]*value="([^"]*)"/g)) $(m[1]).value = m[2];
    },
    dialog: { close() {} },
    toast() {},
    chat() {},
  };
  vm.runInNewContext(js, context);
  const tool = context.window.segmentTool;
  const input = (name, value) => {
    const target = $("seg-" + name);
    target.value = String(value);
    $("segment-form").oninput({ target });
  };
  const submit = () => $("segment-form").onsubmit({ preventDefault() {} });
  return { tool, cache, run, context, $, input, submit };
}

test("uses elapsed frame intervals and confirmed sample fps, ignoring playback speed", () => {
  const { tool, cache, run, input, submit } = fixture(true);
  const original = JSON.stringify(run);
  let saved;
  tool.open((v) => {
    saved = v;
  });
  input("start", 1);
  input("end", 121);
  input("distance", 10);
  submit();
  const result = { start: 0, end: 120, distance: 10, seconds: 1, mps: 10, kmh: 36, source: "frames" };
  assert.deepEqual({ ...saved }, result);
  assert.deepEqual({ ...tool.read(run) }, result);
  assert.equal(JSON.stringify(run), original);
  assert.equal(tool.read({ ...run, id: "other" }), null);
  assert.equal(tool.read({ ...run, revision: "v2" }), null);
  assert.equal(tool.read({ ...run, timing: false }), null);
  assert.equal(tool.read({ ...run, sampleFps: 0 }), null);
  const id = [...cache.keys()][0];
  cache.set(id, JSON.stringify({ ...result, seconds: 99, kmh: 999 }));
  assert.deepEqual({ ...tool.read(run) }, result);
  cache.set(id, "garbage");
  assert.equal(tool.read(run), null);
});

test("manual time required, draft survives player navigation, update and clear preserve messages", () => {
  const { tool, run, context, $, input, submit } = fixture();
  tool.open();
  $("seg-set-start").onclick();
  input("distance", 8);
  $("seg-back").onclick();
  context.frame = 200;
  tool.open();
  $("seg-set-end").onclick();
  submit();
  assert.equal(tool.read(run), null);
  input("seconds", 0.8);
  submit();
  assert.deepEqual(
    { ...tool.read(run) },
    { start: 0, end: 200, distance: 8, seconds: 0.8, mps: 10, kmh: 36, source: "manual" },
  );
  tool.open();
  input("end", 202);
  assert.equal($("seg-seconds").value, "");
  submit();
  assert.equal(tool.read(run).end, 200);
  input("seconds", 1);
  submit();
  assert.equal(tool.read(run).mps, 8);
  let result = 1;
  tool.open((v) => {
    result = v;
  });
  $("seg-clear").onclick();
  assert.equal(result, null);
  assert.equal(tool.read(run), null);
  assert.deepEqual(run.messages, ["old"]);
});

test("invalid inputs or stale data do not get saved", () => {
  const { tool, run, input, submit, $, cache } = fixture();
  tool.open();
  for (const [start, end, dist, time] of [
    [1, 1, 5, 1],
    [0, 11, 5, 1],
    [1, 251, 5, 1],
    [1.5, 11, 5, 1],
    [1, 3, 401, 50],
    [1, 11, 1, 601],
    [1, 11, 22, 1],
    [1, 11, 1, 0],
    [1, 11, Infinity, 1],
    [1, 11, -5, 1],
  ]) {
    input("start", start);
    input("end", end);
    input("distance", dist);
    input("seconds", time);
    submit();
    assert.ok($("formError").textContent);
    assert.equal(tool.read(run), null);
  }
  input("distance", 5);
  run.revision = "changed";
  submit();
  assert.equal(cache.size, 0);
});
