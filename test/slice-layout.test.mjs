// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createScalarImage } from "../build/geometry/scalar-image.mjs";
import { layoutSlices, normalizeSliceDisplay } from "../build/viewer/slice-layout.mjs";
import { colorIndex } from "../build/viewer/palette.mjs";
import { describeVoxel, readVoxelMeasurement } from "../build/viewer/readout.mjs";
import { createViewerLanguage } from "../build/viewer/language.mjs";

function pick(tile, x, y) {
  const index = tile.indexAt(x, y);
  return index < 0 ? null : tile.position(index).xyz;
}

test("display mirroring preserves stored half ties in all 48 orientations", () => {
  const dimensions = [128, 96, 64];
  const center = { space: "storedVoxel", xyz: [32, 25, 18] };
  // At 3.5 pixels per voxel, odd cell boundaries pass through pixel
  // centres. Project the same physical point from known stored axes.
  for (const order of ["012", "021", "102", "120", "201", "210"]) {
    const axes = Array.from(order, Number);
    for (let signs = 0; signs < 8; signs++) {
      const affineMM = axes.map(c => {
        const row = [0, 0, 0, 0];
        row[c] = signs & (1 << c) ? -1 : 1;
        return row;
      });
      const image = createScalarImage({ dimensions, affineMM, read: i => i });
      for (const convention of ["neurological", "radiological"]) {
        for (const [layout, i, j] of [["axial", 0, 1], ["coronal", 0, 2], ["sagittal", 1, 2]]) {
          const col = axes[i], row = axes[j];
          const zoom = Math.max(dimensions[col], dimensions[row]) / 128;
          const display = normalizeSliceDisplay({ layout, convention, zoom });
          const [tile] = layoutSlices(image, center, display);
          const right = (layout === "sagittal" || convention === "radiological") ? -1 : 1;
          const dx = right * affineMM[i][col], dy = -affineMM[j][row];
          const x = 256 + dx * (13 - dimensions[col] / 2) * 3.5;
          const y = 256 + dy * (17 - dimensions[row] / 2) * 3.5;
          for (const offset of [-1, 0, 1]) {
            const expected = [...center.xyz];
            expected[col] = offset < 0 ? 12 : 13;
            expected[row] = offset < 0 ? 16 : 17;
            assert.deepEqual(pick(tile, x + dx * offset, y + dy * offset), expected,
              [order, signs, convention, layout, offset].join(" "));
          }
        }
      }
    }
  }
});

test("a reversed slice includes the low stored edge and excludes the high edge", () => {
  const image = createScalarImage({ dimensions: [2, 2, 1], read: i => i,
    affineMM: [[-1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] });
  const [tile] = layoutSlices(image, { space: "storedVoxel", xyz: [0, 0, 0] },
    normalizeSliceDisplay({ layout: "axial", zoom: 0.5 }));
  assert.deepEqual(pick(tile, 368, 368), [0, 0, 0]);
  assert.equal(pick(tile, 368.001, 368), null);
  assert.equal(pick(tile, 144, 144), null);
  assert.deepEqual(pick(tile, 144.001, 144.001), [1, 1, 0]);
  const outside = { space: "storedVoxel", xyz: [1.5, 0, 0] };
  assert.equal(describeVoxel(readVoxelMeasurement(image, outside, 0), createViewerLanguage()), "Outside the image.");
  assert.throws(() => layoutSlices(image, outside, normalizeSliceDisplay({})), /outside the image/);
});

test("extreme display bounds keep colours finite and reject unrepresentable panel extents", () => {
  const limit = Number.MAX_VALUE;
  const values = [-limit, 0, limit];
  assert.deepEqual(values.map(x => colorIndex(x, -limit, limit)), [0, 128, 255]);
  assert.deepEqual(values.map(x => colorIndex(x, -limit, limit, true)), [255, 128, 0]);
  const image = createScalarImage({ dimensions: [2, 2, 1], read: i => i,
    affineMM: [[limit,0,0,0], [0,limit,0,0], [0,0,limit,0]] });
  const position = { space: "storedVoxel", xyz: [0, 0, 0] };
  assert.throws(() => layoutSlices(image, position, normalizeSliceDisplay({ layout: "axial" })), /Invalid slice scale/);
});

test("non-binary spacing cannot move exact pixel centres to the opposite side of a tie", () => {
  const image = createScalarImage({ dimensions: [128, 128, 1], read: i => i,
    affineMM: [[1.7, 0, 0, 0], [0, 1.7, 0, 0], [0, 0, 1, 0]] });
  for (const convention of ["neurological", "radiological"]) {
    const [tile] = layoutSlices(image, { space: "storedVoxel", xyz: [0, 0, 0] },
      normalizeSliceDisplay({ layout: "axial", convention }));
    const dx = convention === "neurological" ? 1 : -1;
    for (let i = 1; i < 128; i += 2) {
      const x = 256 + dx * (i - 64) * 3.5;
      const y = 256 - (i - 64) * 3.5;
      assert.deepEqual(pick(tile, x, y), [i, i, 0]);
      assert.deepEqual(pick(tile, x - dx * 1e-8, y + 1e-8), [i - 1, i - 1, 0]);
    }
  }
});
