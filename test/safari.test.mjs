// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { verifySafariResult } from "./safari.mjs";

// Synthetic reports exercise the release check even on hosts without Safari.
const ray = {
  pixel: 140, center: 122, values: [121, 124, 3121], readout: true, slider: "Frame 4 of 4",
  png: ["image/png", 255, 0, 0, 255, 122, 122, 122, 255], restored: true, finding: true,
  gpu: true, unavailable: null, remaining: 0, errors: []
};
const fallback = { ...ray, gpu: false, unavailable: "no WebGL2 context", errors: ["volume"] };

test("Safari requires a verified ray when WebGL2 is mandatory", () => {
  assert.match(verifySafariResult(ray, true), /ray verified/);
  assert.throws(() => verifySafariResult(fallback, true), /WebGL2 required/);
  assert.match(verifySafariResult(fallback, false), /3D unverified/);
});

test("Safari fallback still requires an independent control failure and working slices", () => {
  assert.throws(() => verifySafariResult({ ...fallback, unavailable: null }, false));
  assert.throws(() => verifySafariResult({ ...fallback, pixel: 0 }, false));
  assert.throws(() => verifySafariResult({ ...fallback, errors: ["volume", "load"] }, false));
});
