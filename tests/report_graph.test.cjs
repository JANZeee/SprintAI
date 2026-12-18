const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const window = {};
vm.runInNewContext(fs.readFileSync(require.resolve("../static/report_graph.js"), "utf8"), { window });
const render = window.reportGraph;

function fixture() {
  const events = [
    { frame: 0, side: "left", type: "contact" },
    { frame: 2, side: "left", type: "off" },
    { frame: 3, side: "right", type: "contact" },
    { frame: 5, side: "right", type: "off" },
  ];
  const angles = Array.from({ length: 6 }, (_, i) => ({
    leftHip: 100 + i,
    rightHip: 160 + i,
    leftKnee: 140 - i,
    rightKnee: 130 - i,
    leftElbow: 60 + i,
    rightElbow: 72 + i,
    trunk: 2 + i,
  }));
  const frames = angles.map(() => {
    const coords = Array(26).fill(null);
    for (const side of [0, 1]) {
      for (const [id, x, y] of [
        [5, 42, 24],
        [7, 36, 31],
        [9, 41, 36],
        [11, 40, 45],
        [13, 49, 61],
        [15, 45, 80],
      ])
        coords[id + side] = [x + side, y, 0.95];
    }
    return coords;
  });
  return { events, angles, frames };
}
test("hip plot follows the opposite swing leg at the report's primary events", () => {
  const html = render(
    fixture(),
    { topic: "hips", primaryFrames: [5, 2], frames: [5, 2, 3, 0] },
    { print: true },
  );
  assert.match(html, /右脚离地.*左髋角 <strong>105\.0°.*第 6 帧/s);
  assert.match(html, /左脚离地.*右髋角 <strong>162\.0°.*第 3 帧/s);
  assert.equal(html.match(/rg-pose/g).length, 2);
  assert.doesNotMatch(html, /触地|<select|<button|data-go|data-readings/);
  const contact = render(fixture(), { topic: "hipContact", primaryFrames: [0, 3] }, { print: true });
  assert.match(contact, /左脚触地.*右髋角 <strong>160\.0°/s);
  assert.match(contact, /右脚触地.*左髋角 <strong>103\.0°/s);
});
test("paired readings stay on the support side and display one-based frame numbers", () => {
  const graph = render(fixture(), { topic: "knees", primaryFrames: [0, 1, 3, 4] });
  assert.match(graph, /data-joint="Knee"\s*>/);
  assert.match(graph, /左膝角 <strong>140\.0° → 139\.0°/);
  assert.match(graph, /右膝角 <strong>127\.0° → 126\.0°/);
  assert.match(graph, /data-go="0" aria-label="回看第 1 帧"/);
  assert.match(graph, /data-go="4" aria-label="回看第 5 帧"/);
  const elbows = render(fixture(), { topic: "elbows", primaryFrames: [0, 2, 3, 5] }, { print: true });
  assert.match(elbows, /右肘角 <strong>75\.0° → 77\.0°/);
  assert.doesNotMatch(elbows, /支撑中点/);
});
test("nonangular topics and trunk are labeled separately, compact omits illustrations", () => {
  const foot = render(fixture(), { topic: "foot", primaryFrames: [0, 3] }, { compact: true });
  assert.match(foot, /未测足角/);
  assert.doesNotMatch(foot, /rg-pose|<select/);
  const timing = render(fixture(), { topic: "timing", primaryFrames: [0, 2, 3, 5] }, { print: true });
  assert.match(timing, /横轴是帧号/);
  const trunk = render(fixture(), { topic: "trunk", primaryFrames: [0, 3] }, { print: true });
  assert.match(trunk, /躯干倾角 <strong>2\.0°/);
  assert.doesNotMatch(trunk, /左躯干|右躯干/);
});
test("invalid or absent samples do not create zeroes, fill gaps, or supply HTML", () => {
  for (const run of [null, {}, { angles: [] }, { angles: [null, { leftKnee: null, rightKnee: NaN }] }])
    assert.equal(render(run), "");
  const html = render(
    { angles: [{ leftHip: 0 }, { leftHip: null }, { leftHip: "<script>" }, { leftHip: 90 }] },
    { topic: "hips" },
  );
  assert.match(html, /d="M0,100L0,100M100,50L100,50"/);
  assert.doesNotMatch(html, /<script|NaN|Infinity|undefined/);
  const single = render({ angles: [{ trunk: 0 }] }, null);
  assert.match(single, /M50,100L50,100/);
});
test("occlusions can remove a skeleton without fabricating pose keypoints", () => {
  const run = fixture();
  run.frames[2][12][2] = 0.01;
  const html = render(run, { topic: "hips", primaryFrames: [2] }, { print: true });
  assert.match(html, /右髋角 <strong>162\.0°/);
  assert.doesNotMatch(html, /rg-pose/);
});
