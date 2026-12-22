// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../examples/surface-viewer-demo-ui.js", import.meta.url), "utf8");

test("shared range slider preserves separate layers and the classic slide hook", () => {
  const window = {};
  runInNewContext(source, { window, jQuery() {} });
  const calls = [];
  const viewer = { setIntensityRange: (...args) => calls.push(args) };
  function controls(layer, hook) {
    const input = initial => ({ value: initial, val(value) {
      if (value === undefined) return this.value;
      this.value = String(value);
    }});
    const min = input(layer.range_min), max = input(layer.range_max);
    const slider = { slider(option, index, value) {
      if (typeof option === "object") {
        this.options = option;
        this.values = Array.from(option.values);
      } else {
        assert.equal(option, "values");
        this.values[index] = value;
      }
    }};
    const change = window.SurfaceDemoUI.rangeSlider(viewer, slider, layer, min, max, hook);
    return { min, max, slider, change };
  }
  const first = { min: -10, max: 10, range_min: -5, range_max: 5 };
  const second = { min: 0, max: 100, range_min: 20, range_max: 80 };
  const a = controls(first);
  const b = controls(second, (min, max) => {
    second.range_min = min;
    second.range_max = max;
  });
  assert.deepEqual(a.slider.values, [-5, 5]);
  assert.equal(a.slider.options.step, 0.1);
  a.slider.options.slide(null, { values: [-3, 4] });
  assert.deepEqual([a.min.val(), a.max.val()], ["-3", "4"]);
  assert.deepEqual(calls.pop(), [first, -3, 4]);
  assert.equal(first.range_min, -5);
  b.slider.options.slide(null, { values: [30, 70] });
  assert.deepEqual(calls.pop(), [second, 30, 70]);
  assert.deepEqual([second.range_min, second.range_max], [30, 70]);
  a.min.val("-2.5"); a.max.val("3.5"); a.change();
  assert.deepEqual(a.slider.values, [-2.5, 3.5]);
  assert.deepEqual(calls.pop(), [first, -2.5, 3.5]);
  assert.deepEqual([b.min.val(), b.max.val()], ["30", "70"]);
});
