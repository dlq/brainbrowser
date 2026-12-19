// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { verifySafariResult } from "./safari.mjs";

// Synthetic reports exercise the release check even on hosts without Safari.
const ray = {
  pixel: 140, center: 122, values: [121, 124, 3121], readout: true, slider: "Frame 4 of 4",
  png: ["image/png", 255, 0, 0, 255, 122, 122, 122, 255], restored: true, finding: true,
  gpu: true, unavailable: null, remaining: 0, errors: [],
  ray: { rgba: [253, 253, 253, 255], blocked: 122, status: "Selection unchanged. Retry after the slices return.", retry: 102 }
};
const fallback = { ...ray, ray: null, gpu: false, unavailable: "no WebGL2 context", errors: ["volume"] };

test("Safari requires a verified ray when WebGL2 is mandatory", () => {
  assert.match(verifySafariResult(ray, true), /ray verified/);
  assert.throws(() => verifySafariResult(fallback, true), /WebGL2 required/);
  assert.match(verifySafariResult(fallback, false), /3D unverified/);
});

test("Safari requires the measured pixel and both sides of linked pick recovery", () => {
  for (const change of [{ rgba: [250, 253, 253, 255] }, { blocked: 102 }, { retry: 122 }, { status: "" }]) {
    assert.throws(() => verifySafariResult({ ...ray, ray: { ...ray.ray, ...change } }));
  }
  assert.throws(() => verifySafariResult({ ...fallback, ray: ray.ray }, false));
});

test("Safari fallback still requires an independent control failure and working slices", () => {
  assert.throws(() => verifySafariResult({ ...fallback, unavailable: null }, false));
  assert.throws(() => verifySafariResult({ ...fallback, pixel: 0 }, false));
  assert.throws(() => verifySafariResult({ ...fallback, errors: ["volume", "load"] }, false));
});
