// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { playback } from "../build/viewer/playback.mjs";

function fixture(move, error = assert.fail, changed) {
  let now = 0, callback, sequence = 0;
  const control = playback({
    now: () => now,
    request(fn) {
      assert.equal(callback, undefined);
      callback = fn;
      return ++sequence;
    },
    cancel() { callback = undefined; }
  }, move, error, changed);
  return { control, tick(time) {
    now = time;
    const fn = callback;
    callback = undefined;
    return fn?.();
  } };
}

for (const fps of [1, 2, 5, 10]) {
  test("playback at " + fps + " fps follows elapsed time and stops on the final frame", async () => {
    const frames = [];
    const { control, tick } = fixture(async frame => { frames.push(frame); });
    control.play(0, 6, fps);
    const dt = 1000 / fps;
    await tick(dt - 1);
    assert.deepEqual(frames, []);
    await tick(dt + 5);
    await tick(3 * dt);
    await tick(7 * dt);
    assert.deepEqual(frames, [1, 3, 5]);
    assert.equal(control.active, false);
    control.play(5, 6, fps);
    await tick(7 * dt);
    assert.equal(frames.at(-1), 0);
    control.pause();
    await tick(9 * dt);
    assert.equal(frames.length, 4);
  });

  test("every-frame playback at " + fps + " fps holds each completed frame even after a slow read", async () => {
    const frames = [];
    const read = Promise.withResolvers();
    const { control, tick } = fixture(async frame => {
      if (frame === 2) await read.promise;
      frames.push(frame);
    });
    const dt = 1000 / fps;
    control.play(1, 5, fps, "every-frame");
    await tick(dt - 1);
    const pending = tick(dt);
    await tick(6 * dt);
    read.resolve();
    await pending;
    await tick(7 * dt - 1);
    assert.deepEqual(frames, [2]);
    await tick(7 * dt);
    await tick(12 * dt);
    assert.deepEqual(frames, [2, 3, 4]);
    assert.equal(control.active, false);
    control.play(4, 5, fps, "every-frame");
    await tick(15 * dt);
    await tick(20 * dt);
    assert.deepEqual(frames, [2, 3, 4, 0, 1]);
    control.pause();
  });
}

test("changing playback mode respects a pending seek and rejects unknown modes without stopping it", async () => {
  const frames = [];
  const { control, tick } = fixture(async frame => { frames.push(frame); });
  control.play(null, 10, 5, "every-frame");
  assert.throws(() => control.play(0, 10, 5, "fast"), RangeError);
  await tick(900);
  control.seekSettled(3);
  await tick(1099);
  assert.deepEqual(frames, []);
  await tick(1900);
  assert.deepEqual(frames, [4]);
  control.play(4, 10, 5);
  await tick(2700);
  assert.deepEqual(frames, [4, 8]);
  control.pause();
});

test("restart reaches frame zero even when the first tick is later than a two-frame study", async () => {
  const frames = [];
  const { control, tick } = fixture(async frame => { frames.push(frame); });
  control.play(1, 2, 10);
  await tick(180);
  assert.deepEqual(frames, [0]);
  assert.equal(control.active, true);
  await tick(279);
  assert.deepEqual(frames, [0]);
  await tick(280);
  assert.deepEqual(frames, [0, 1]);
  assert.equal(control.active, false);
});

test("a slow first read after restart still counts toward elapsed playback time", async () => {
  const frames = [];
  const ready = Promise.withResolvers();
  const { control, tick } = fixture(async frame => {
    frames.push(frame);
    if (frame === 0) await ready.promise;
  });
  control.play(4, 5, 10);
  const pending = tick(150);
  await tick(460);
  ready.resolve();
  await pending;
  await tick(480);
  assert.deepEqual(frames, [0, 3]);
  await tick(550);
  assert.deepEqual(frames, [0, 3, 4]);
  assert.equal(control.active, false);
});

test("pause during IO stops playback even after the outstanding frame resolves", async () => {
  let finish, signal;
  const { control, tick } = fixture((_, stop) => {
    signal = stop;
    return new Promise(resolve => { finish = resolve; });
  });
  control.play(0, 2, 1);
  const inflight = tick(1000);
  control.pause();
  assert.equal(signal.aborted, true);
  finish();
  await inflight;
  assert.equal(control.active, false);
  assert.equal(tick(2000), undefined);
  assert.throws(() => control.play(0, 2, 0), RangeError);
});

test("a speed change cancels the previous read and ignores its late failure", async () => {
  const blocked = Promise.withResolvers();
  const frames = [];
  const { control, tick } = fixture(async (frame, signal) => {
    frames.push([frame, signal]);
    if (frames.length === 1) await blocked.promise;
  });
  control.play(0, 3, 1);
  const previous = tick(1000);
  control.play(0, 3, 2);
  assert.equal(frames[0][1].aborted, true);
  await tick(1500);
  blocked.reject(new Error("old request"));
  await previous;
  assert.equal(control.active, true);
  await tick(2000);
  assert.deepEqual(frames.map(([frame]) => frame), [1, 1, 2]);
  assert.equal(control.active, false);
});

test("playback reports failed reads once and stops scheduling", async () => {
  const errors = [];
  const { control, tick } = fixture(async () => { throw Error("broken frame"); }, e => errors.push(e.message));
  control.play(0, 3, 2);
  await tick(500);
  await tick(1000);
  assert.deepEqual(errors, ["broken frame"]);
  assert.equal(control.active, false);
});

test("hosts can observe playback without inferring it from frames or polling", async () => {
  const states = [];
  const { control, tick } = fixture(async () => {}, assert.fail, playing => states.push(playing));
  control.play(0, 3, 5);
  await Promise.resolve();
  assert.deepEqual(states, [true]);
  control.play(0, 3, 10);
  await tick(100);
  assert.deepEqual(states, [true], "speed change and intermediate frame");
  await tick(200);
  assert.deepEqual(states, [true, false], "natural completion");
  control.play(2, 3, 5);
  control.pause();
  control.pause();
  await Promise.resolve();
  assert.deepEqual(states, [true, false], "an immediate cancellation never became visible");
});

for (const action of ["pause", "restart"]) {
  test("a cancelled provider can " + action + " during a speed change without leaving a second clock", async () => {
    const frames = [];
    const { control, tick } = fixture(async (frame, signal) => {
      frames.push(frame);
      signal.addEventListener("abort", () => {
        if (action === "pause") control.pause();
        else control.play(2, 5, 1);
      }, { once: true });
    });
    control.play(0, 5, 1);
    const first = tick(1000);
    control.play(0, 5, 10);
    await first;
    assert.equal(control.active, action === "restart");
    await tick(2000);
    assert.deepEqual(frames, action === "restart" ? [1, 3] : [1]);
  });
}
