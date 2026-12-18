// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const ramp = "1 0 0\n0 1 0 0.5\n0 0 1";
for (const [build, path] of Object.entries({
  source: "../src/brainbrowser/lib/color-map.js",
  bundle: "../build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js"
})) {
  const context = {
    BrainBrowser: {}, __coverage__: globalThis.__coverage__,
    document: { createElement: () => ({ getContext: () => null }) }
  };
  runInNewContext("this.window = this;\n" + readFileSync(new URL(path, import.meta.url), "utf8"), context);
  const { createColorMap } = context.BrainBrowser;

  test(build + " maps constant and extreme scalar windows to finite display colours", () => {
    const map = createColorMap(ramp);
    for (const [min, max, mid] of [[2, 2, 2], [-Number.MAX_VALUE, Number.MAX_VALUE, 0], [0, 1e-310, 5e-311]]) {
      const pixels = new Uint8ClampedArray(12);
      const values = min === max ? [1, 2, 3] : [min, mid, max];
      assert.equal(map.mapColors(values, { min, max, scale: 255, destination: pixels }), pixels);
      assert.deepEqual([...pixels], [255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255]);
      assert.deepEqual([...map.colorFromValue(mid, { min, max })], [0, 1, 0, 0.5]);
    }
  });

  test(build + " sparse labels and missing samples use model colours or transparent pixels", () => {
    const map = createColorMap("0 1 0 0 1\n2 0 0 1 1");
    const values = [0, 1, 2, NaN];
    const options = { min: 0, max: 2 };
    assert.deepEqual([...map.mapColors(values, options)], [1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0]);
    assert.deepEqual([...map.colorFromValue(1, options)], [0, 0, 0, 0]);
    const colors = [0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1];
    assert.deepEqual([...map.mapColors(values, { ...options, default_colors: colors })],
      [1, 0, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1]);
  });

  test(build + " scalar lookups respect the same flip, clamp and contrast as a whole slice", () => {
    const map = createColorMap(ramp, { scale: 255, flip: true });
    assert.equal(map.colorFromValue(0, { hex: true }), "0000ff");
    assert.equal(map.colorFromValue(0, { format: "hex", flip: false }), "ff0000");
    assert.deepEqual([...map.colorFromValue(-1, { clamp: false })], [0, 0, 0, 255]);
    assert.deepEqual([...map.colorFromValue(0, { format: "float" })], [0, 0, 1, 1]);
    const flat = createColorMap(ramp, { contrast: 0, brightness: 0.25 });
    assert.deepEqual([...flat.mapColors([0])], [0.25, 0.25, 0.25, 1]);
    assert.deepEqual([...flat.colorFromValue(0, { format: "255" })], [63.75, 63.75, 63.75, 255]);
  });
}
