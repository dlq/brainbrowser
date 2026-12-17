// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDisplacementField } from "../build/geometry/deformation.mjs";
import { reslice } from "../build/geometry/reslice.mjs";

// The fixture is computed independently by registration/generate.py.
const reference = JSON.parse(readFileSync(new URL("./registration/scipy.json", import.meta.url), "utf8"));

function field(input) {
  return createDisplacementField({ ...input, vectorsMM: Float64Array.from(input.vectorsMM.flat()) });
}

const aToB = field(reference.aToB);
const bToA = field(reference.bToA);

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `expected ${expected}, got ${actual}`);
}

function checkPoint(actual, expected) {
  assert.ok(actual, `no displacement support for expected point ${expected}`);
  expected.forEach((value, axis) => near(actual[axis], value));
}

test("SciPy forward landmarks and numerically solved inverse nodes on different oblique grids", () => {
  for (const [point, mapped] of reference.landmarks) checkPoint(aToB.map(point), mapped);
  const { dimensions: [nx, ny, nz], affineMM } = reference.bToA;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const q = affineMM.map(([a, b, c, t]) => a*i + b*j + c*k + t);
        checkPoint(aToB.map(bToA.map(q)), q);
      }
    }
  }
});

test("SciPy inverse interpolation, off-node residuals and nonlinear pullback of an oblique plane", () => {
  const image = {
    frames: 1, dimensions: reference.aToB.dimensions,
    transform: { affineMM: reference.aToB.affineMM },
    sample({ xyz: [i, j, k] }) { return i*i + 10*j + 100*k + i*j*k; }
  };
  const registration = { deformation: { id: "scipy", revision: "1" }, aToB, bToA };
  const plane = reslice(image, reference.plane, { registration, from: "b", frame: 0, interpolation: "linear" });
  assert.equal(plane.data.length, reference.samples.length);
  reference.samples.forEach(({ point, mapped, residualMM, sample }, index) => {
    const p = bToA.map(point);
    checkPoint(p, mapped);
    // The interpolated inverse between solved nodes is only approximate.
    const q = aToB.map(p);
    near(Math.hypot(...q.map((value, axis) => value - point[axis])), residualMM);
    assert.equal(plane.valid[index], 1);
    near(plane.data[index], sample);
  });
});
