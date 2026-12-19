// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { inspectFrame, temporalEnvelope } from "../build/geometry/temporal.mjs";

test("8193 frames preserve both one-frame extrema and their exact original indices", () => {
  const signal = new Float32Array(8193).fill(8);
  signal[4099] = 77;
  signal[4101] = -21;
  signal[8192] = 52;
  const bins = temporalEnvelope(signal, 128);
  assert.equal(bins.length, 128);
  assert.equal(bins[0].start, 0);
  assert.equal(bins.at(-1).end, 8193);
  assert.deepEqual(bins.at(-1).max, { frame: 8192, value: 52 });
  const spike = bins[64];
  assert.deepEqual(spike.max, { frame: 4099, value: 77 });
  assert.deepEqual(spike.min, { frame: 4101, value: -21 });
  const times = Float64Array.from(signal, (_, i) => i * 0.75);
  const selection = inspectFrame({ signal, times }, spike.max.frame);
  assert.equal(selection.value, 77);
  assert.equal(selection.time, 4099 * 0.75);
  bins.forEach((bin, index) => {
    if (index) assert.equal(bin.start, bins[index - 1].end);
    for (const { frame, value } of [bin.min, bin.max]) {
      assert.ok(bin.start <= frame && frame < bin.end);
      assert.equal(signal[frame], value);
    }
  });
});

test("the envelope preserves zero, the earliest tie and missing intervals", () => {
  assert.deepEqual(temporalEnvelope([null, NaN, Infinity, 4, 0, 4], 2), [
    { start: 0, end: 3, min: null, max: null },
    { start: 3, end: 6, min: { frame: 4, value: 0 }, max: { frame: 3, value: 4 } }
  ]);
  const bins = temporalEnvelope([0, 1], 100);
  assert.equal(bins.length, 2);
  assert.deepEqual(bins[0].min, bins[0].max);
});

test("nonuniform frame intervals align motion, confounds, point events and spanning events", () => {
  const events = [
    { label: "before", onset: -1, duration: 1 },
    { label: "stimulus", onset: 0.25, duration: 2 },
    { label: "response", onset: 0.5, duration: 0 },
    { label: "last", onset: 2.5, duration: 0 },
    { label: "outside", onset: 3, duration: 0 }
  ];
  const series = {
    signal: [0, 8, null], times: [0, 0.5, 2.25], motion: [0, 0.4, NaN],
    confounds: { drift: [-1, 0, 1], outlier: [0, 1, 0] }, events
  };
  assert.deepEqual(inspectFrame(series, 0).events, [events[1]]);
  const atResponse = inspectFrame(series, 1);
  assert.deepEqual(atResponse, {
    frame: 1, time: 0.5, value: 8, motion: 0.4, confounds: { drift: 0, outlier: 1 },
    events: [events[1], events[2]]
  });
  assert.deepEqual(inspectFrame(series, 2).events, []);
  const last = inspectFrame({ ...series, endTime: 3 }, 2);
  assert.deepEqual(last.events, [events[3]]);
  assert.equal(last.motion, null);
  assert.equal(last.value, null);
  events[2].label = "edited";
  assert.equal(atResponse.events[1].label, "response");
});

test("invalid bins, times and channel alignment fail explicitly", () => {
  const series = { signal: [1, 2], times: [0, 1] };
  for (const invalid of [0, 0.1, NaN, Infinity]) {
    assert.throws(() => temporalEnvelope(series.signal, invalid), RangeError);
  }
  assert.throws(() => temporalEnvelope([], 1), RangeError);
  assert.throws(() => temporalEnvelope([0, "1", null], 1), TypeError);
  for (const frame of [-1, 0.5, 2]) assert.throws(() => inspectFrame(series, frame), RangeError);
  for (const changes of [
    { times: [0] }, { times: [0, 0] }, { times: [0, NaN] }, { endTime: 1 },
    { motion: [1] }, { confounds: { drift: [1, 2, 3] } },
    { events: [{ label: "bad", onset: 0, duration: -1 }] }
  ]) {
    assert.throws(() => inspectFrame({ ...series, ...changes }, 0));
  }
});
