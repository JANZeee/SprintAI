const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../static/alignment.js");

function body(x = 128, y = 90, scale = 1, direction = 1) {
  const f = Array.from({ length: 26 }, () => [0, 0, 0]);
  const place = (n, dx, dy) => (f[n] = [x + dx * scale * direction, y + dy * scale, 0.9]);
  place(0, 11, -44);
  place(3, 3, -44);
  place(4, 1, -44);
  place(19, 0, 0);
  for (let i = 0; i < 2; i++) {
    const dx = i ? 5 : -5;
    place(5 + i, dx, -30);
    place(7 + i, dx, -15);
    place(9 + i, dx + 7, -12);
    place(11 + i, dx, 0);
    place(13 + i, dx, 25);
    place(15 + i, dx, 50);
    place(20 + i, dx + 8, 51);
    place(22 + i, dx + 6, 51);
    place(24 + i, dx, 51);
  }
  return f;
}
const c = (frame, side = "left") => ({ type: "contact", side, frame });
const off = (frame, side = "left") => ({ type: "off", side, frame });
const run = (events = [], fps = 30, n = 100) => ({
  fps,
  frameCount: n,
  events,
  frames: Array.from({ length: n }, () => body()),
  height: 180,
  width: 256,
});
const check = (tl, a, b) => {
  let prev;
  for (let t = tl.min; t <= tl.max; t++) {
    const next = tl.at(t);
    for (let i = 0; i < 2; i++) {
      assert.ok(Number.isInteger(next[i]));
      assert.ok(next[i] >= 0 && next[i] < (i ? b : a).frameCount);
      if (prev) assert.ok(next[i] >= prev[i] && next[i] <= prev[i] + 1);
    }
    prev = next;
  }
};
test("pelvis normalization cancels translation and scale, preserving orientation", () => {
  const a = run(),
    b = run();
  b.frames = b.frames.map(() => body(200, 100, 1.5, -1));
  assert.deepEqual(S.transform(a, 40), { x: 128, y: 90, scale: 100 });
  assert.deepEqual(S.transform(b, 40), { x: 200, y: 100, scale: 150 });
  assert.equal(S.direction(a, 40), 1);
  assert.equal(S.direction(b, 40), -1);
});
test("local size ignores single-frame foreshortening and refuses a missing pelvis", () => {
  const a = run();
  a.frames[40] = body(128, 90, 0.6);
  a.frames[42] = [];
  a.frames[43][11][2] = 0.1;
  assert.equal(S.transform(a, 40).scale, 100);
  assert.equal(S.transform(a, 42), null);
  assert.equal(S.transform(a, 43).x, 128);
  assert.equal(S.direction({ frames: [[]] }, 0), 0);
});
test("same-side contacts outrank clear toe-offs and cannot use a missing frame", () => {
  const a = run([c(5), off(15), c(45), off(55)]);
  const b = run([c(10), off(20), c(50), off(60)]);
  a.frames[5] = [];
  assert.deepEqual(S.pair(a, b), { a: 45, b: 50, label: "左脚触地", matched: true });
  assert.equal(S.pair(run([c(5, "right")]), run([c(5)])).matched, false);
});
test("same-record comparison takes two different strides if possible", () => {
  const a = run([c(10), off(20), c(35, "right"), c(70), off(80)]);
  assert.deepEqual(S.pair(a, a), { a: 10, b: 70, label: "左脚触地", matched: true });
  const empty = run();
  const q = S.pair(empty, empty);
  assert.notEqual(q.a, q.b);
  assert.equal(q.matched, false);
});
test("time sync respects frame rates, clipping and dual time confirmation", () => {
  const a = run([], 30, 31),
    b = run([], 120, 121);
  a.timing = true;
  a.sampleFps = 120;
  let tl = S.timeline(a, b, 15, 60, "time");
  assert.deepEqual([tl.hz, tl.min, tl.max], [120, -60, 60]);
  assert.deepEqual(tl.at(-10), [13, 50]);
  assert.deepEqual(tl.at(-99), [0, 0]);
  assert.deepEqual(tl.at(999), [30, 120]);
  check(tl, a, b);
  b.timing = true;
  b.sampleFps = 120;
  tl = S.timeline(a, b, 15, 60, "time");
  assert.deepEqual([tl.hz, tl.min, tl.max], [120, -15, 15]);
  assert.deepEqual(tl.at(-10), [5, 50]);
});
test("frame sync advances one frame on both streams, including manual offsets", () => {
  const a = run([], 120),
    b = run([], 30);
  const tl = S.timeline(a, b, 80, 9, "frame");
  assert.deepEqual([tl.min, tl.max], [-9, 19]);
  assert.deepEqual(tl.at(5), [85, 14]);
  check(tl, a, b);
});
test("normalized phase uses every corresponding event, with exact endpoints and no skipped frames", () => {
  const a = run([c(0), off(10), c(27, "right"), off(38, "right"), c(55)], 30);
  const b = run([c(15), off(32), c(53, "right"), off(60, "right"), c(89)], 120);
  const tl = S.timeline(a, b, 27, 53, "phase");
  assert.deepEqual(tl.at(0), [27, 53]);
  assert.equal(tl.knots.length, 5);
  for (const [k, x] of tl.knots.entries()) {
    assert.deepEqual(tl.at(x.t), [a.events[k].frame, b.events[k].frame]);
  }
  assert.deepEqual(tl.at(tl.max), [55, 89]);
  assert.deepEqual(tl.at(tl.min), [0, 15]);
  assert.equal((tl.max - tl.min) / tl.hz, 55 / 30);
  check(tl, a, b);
});
test("phase accepts a custom anchor and one missing toe-off without shifting sides", () => {
  const a = run([c(5), off(16), c(31, "right"), off(42, "right"), c(59)]);
  const b = run([c(8), c(37, "right"), off(52, "right"), c(68)]);
  const tl = S.timeline(a, b, 31, 39, "phase");
  assert.deepEqual(tl.at(0), [31, 39]);
  assert.deepEqual(
    tl.knots.map((x) => [x.a, x.b]),
    [
      [5, 8],
      [31, 39],
      [42, 52],
      [59, 68],
    ],
  );
});
test("phase refuses missing or contradictory markers, and truncates at track discontinuity", () => {
  const a = run([c(5), off(16), c(31, "right"), off(42, "right"), c(59)]);
  const b = run([c(8), off(21), c(37, "right"), off(52, "right"), c(68)]);
  for (let i = 45; i < 100; i++) b.frames[i] = body(40, 90);
  assert.equal(S.timeline(a, run(), 5, 0, "phase"), null);
  assert.equal(S.timeline(a, b, 5, 37, "phase"), null);
  const tl = S.timeline(a, b, 5, 8, "phase");
  assert.deepEqual(tl.at(tl.max), [31, 37]);
});
test("synthetic 26-point data supports same-run replay with fixed test markers", () => {
  const demo = { ...run([], 30, 122), id: "test-same" };
  const a = {
    ...demo,
    events: [c(19, "right"), off(33, "right"), c(46), off(59), c(73, "right"), off(88, "right"), c(100), off(116)],
  };
  const m = S.pair(a, a);
  assert.ok(m.matched && m.a !== m.b);
  assert.ok(S.transform(a, m.a)?.scale > 0);
  check(S.timeline(a, a, m.a, m.b, "phase"), a, a);
});
test("fractional FPS and arbitrary signed offsets stay monotone and in range", () => {
  const a = run([], 119.9692, 783),
    b = run([], 240.2941, 1686);
  for (const [i, j] of [
    [376, 794],
    [0, 1685],
    [15, 0],
    [782, 34],
    [34, 1257],
  ]) {
    const tl = S.timeline(a, b, i, j, "time");
    assert.deepEqual(tl.at(0), [i, j]);
    check(tl, a, b);
  }
});
