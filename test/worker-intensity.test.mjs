// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { parse } from "./parse-worker.mjs";

for (const [file, format, count, low, high] of [
  ["atlas-values.txt", "textIntensity", 81924, 0, 90],
  ["cortical-thickness.txt", "textIntensity", 81924, 1.252973, 5.457693],
  ["freesurfer-thickness.asc", "ascIntensity", 137720, 0, 5]
]) {
  test("Classic scalar overlay preserves every vertex in " + file, async () => {
    const path = new URL("../examples/models/" + file + ".gz", import.meta.url);
    const text = gunzipSync(readFileSync(path)).toString();
    const { values, min, max } = await parse(format, text);
    assert.ok(values instanceof Float32Array);
    assert.equal(values.length, count);
    assert.equal(min, Math.fround(low));
    assert.equal(max, Math.fround(high));
    const rows = text.trim().split("\n");
    assert.equal(rows.length, count);
    assert.equal(values.findIndex((value, i) =>
      value !== Math.fround(Number(rows[i].slice(rows[i].lastIndexOf(" ") + 1)))), -1);
  });
}

test("Whitespace, exponents and zero-padded FreeSurfer IDs retain Float32 values and extrema", async () => {
  const expected = { values: Float32Array.of(-.1, 0, 2.5), min: Math.fround(-.1), max: 2.5 };
  assert.deepEqual(await parse("textIntensity", "\uFEFF-.1\t+0.\r\n25e-1  "), expected);
  const rows = ["002 1 -2 .3 25e-1", "000\t+1 2E-3 4. -.1", "001 1 2 3 +0."];
  assert.deepEqual(await parse("ascIntensity", rows.join("\r\n") + "\n"), expected);
});

for (const format of ["textIntensity", "ascIntensity"]) {
  test(format + " returns one private error without partial values and accepts the next job", async () => {
    const asc = format === "ascIntensity";
    const row = asc ? "0 1 2 3 " : "";
    const message = asc ? "Invalid FreeSurfer ASCII intensity data." : "Invalid text intensity data.";
    const bad = ["", "  \r\n", null, { private: "PrivateSentinel" },
      ...["NaN", "+Infinity", "-1e39", "1e-", "1.0PrivateSentinel", "0x10", "1,2"].map(value => row + value)];
    if (asc) bad.push("0 1 2 3", row + "5 6", "0 1 NaN 3 4", "0 1x 2 3 4",
      "-1 0 0 0 4", "0.1 0 0 0 4", "2 0 0 0 4", row + "5\n000 1 2 3 6");
    for (const input of bad) {
      assert.deepEqual(await parse(format, input), { error: true, error_message: message });
    }
    assert.deepEqual(await parse(format, row + "-3"), { values: Float32Array.of(-3), min: -3, max: -3 });
  });
}
