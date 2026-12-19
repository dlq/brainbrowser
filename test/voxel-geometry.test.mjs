// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import {
  captureFinding, captureViewerState, createComparison, createScalarImage,
  createVoxelGeometry, measureVoxel, selectNiftiAffine, verifyFinding
} from "../build/geometry/index.mjs";

const size = [4, 5, 6];
const base = [[2, 0, 0, -32], [0, 2.5, 0, -50], [0, 0, 3, -36]];
function near(actual, expected) {
  assert.equal(actual.length, 3);
  expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < 1e-10,
    `expected ${expected}, got ${actual}`));
}

test("all 48 signed permutations preserve voxel centres and half-voxel boundaries", () => {
  const steps = [1.3, 2.73, 3.12];
  const origin = [-12, 55, 9.4];
  // For each stored axis, specify the world axis it contributes to.
  for (const order of ["xyz", "xzy", "yxz", "yzx", "zxy", "zyx"]) {
    const target = [...order].map(axis => "xyz".indexOf(axis));
    for (let mask = 0; mask < 8; mask++) {
      const rows = origin.map(t => [0, 0, 0, t]);
      const dimensions = [];
      target.forEach((r, c) => {
        rows[r][c] = (mask & (1 << c)) ? -steps[c] : steps[c];
        dimensions[r] = size[c];
      });
      const geometry = createVoxelGeometry(size, { affine: rows, units: "mm" });
      assert.deepEqual(geometry.rasDimensions, dimensions);
      const visited = new Set();
      for (let k = 0; k < size[2]; k++) {
        for (let j = 0; j < size[1]; j++) {
          for (let i = 0; i < size[0]; i++) {
            const stored = [i, j, k];
            const ras = [], world = [];
            target.forEach((r, c) => {
              ras[r] = rows[r][c] < 0 ? size[c] - 1 - stored[c] : stored[c];
              world[r] = origin[r] + stored[c] * rows[r][c];
            });
            visited.add(ras.join());
            const point = geometry.locate({ space: "storedVoxel", xyz: stored });
            assert.deepEqual(point.rasVoxel, ras);
            near(point.worldMM, world);
            assert.deepEqual(geometry.locate({ space: "rasVoxel", xyz: ras }).storedVoxel, stored);
            const fromWorld = geometry.locate({ space: "worldMM", xyz: world });
            near(fromWorld.rasVoxel, ras);
            assert.deepEqual(fromWorld.nearestStoredVoxel, stored);
          }
        }
      }
      assert.equal(visited.size, 120);
      // The RAS input lies just above, exactly on and just below a half
      // voxel on the three axes. Ties go up in stored order on every grid.
      const xyz = [.5 + 2 ** -53, .5, .5 - 2 ** -54];
      const location = geometry.locate({ space: "rasVoxel", xyz });
      assert.deepEqual(location.rasVoxel, xyz);
      assert.deepEqual(location.nearestStoredVoxel, target.map((r, c) =>
        rows[r][c] < 0 ? size[c] - 1 - Number(xyz[r] > .5) : Number(xyz[r] >= .5)));
    }
  }
});

test("reflected RAS half ties preserve support, linked samples and exported measurements", () => {
  // World millimetres equal RAS indices. Subtracting the X input from 3
  // rounds both neighbours to the same stored half as the tie itself.
  const image = createScalarImage({
    dimensions: [4, 1, 1], frames: 2, read: index => 10 + index,
    affineMM: [[-1, 0, 0, 3], [0, 1, 0, 0], [0, 0, 1, 0]]
  });
  const pair = createComparison(image, image, { registration: "same-world" });
  for (const [x, value] of [
    [-.5 - 2 ** -53, null], [-.5, null], [-.5 + 2 ** -54, 13],
    [.5 - 2 ** -54, 13], [.5, 13], [.5 + 2 ** -53, 12],
    [3.5, 10], [3.5 + 2 ** -51, null]
  ]) {
    const position = { space: "rasVoxel", xyz: [x, 0, 0] };
    assert.equal(image.sample(position), value);
    assert.deepEqual(image.locate(position).worldMM, position.xyz);
    const result = pair.probe({ from: "a", position, frameA: 0, frameB: 0 });
    assert.equal(result.b.value, value);
  }
  const source = { id: "reflected", revision: "1" };
  const position = { space: "rasVoxel", xyz: [.5 + 2 ** -53, 0, 0] };
  const report = measureVoxel(image, position, [0, 1]);
  assert.deepEqual(report.storedVoxel, [2, 0, 0]);
  assert.deepEqual(report.worldMM, [1, 0, 0]);
  assert.deepEqual(report.samples, [{ frame: 0, value: 12 }, { frame: 1, value: 16 }]);
  const state = captureViewerState(image, { source, position, frame: 1 });
  const record = captureFinding(image, source, state);
  const saved = verifyFinding(image, source, JSON.parse(JSON.stringify(record)));
  assert.deepEqual(saved.state.storedVoxel, [2, 0, 0]);
  assert.equal(saved.value, 16);
});

test("reflected and permuted inputs select the intended physical sample", () => {
  for (const [matrix, stored, mm, value] of [
    [base, [9, 17, 8], [-14, -7.5, -12], 99],
    [[[-2, 0, 0, -32], base[1], base[2]], [22, 17, 8], [-76, -7.5, -12], 112],
    [[[0, -2.5, 0, -32], [2, 0, 0, -50], base[2]], [17, 30, 8], [-107, -16, -12], 133]
  ]) {
    const selected = selectNiftiAffine({ sform: { code: 1, matrix }, xyztUnits: 10 });
    const geometry = createVoxelGeometry([32, 40, 24], selected);
    const location = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
    assert.deepEqual(location.storedVoxel, stored);
    assert.deepEqual(location.worldMM, mm);
    const [i, j, k] = location.nearestStoredVoxel;
    assert.equal(20 + i + 2 * j + 3 * k + 4 * 3, value);
    near(geometry.locate({ space: "worldMM", xyz: mm }).rasVoxel, [9, 17, 8]);
  }
});

test("preserves fractional positions through shear and converts metres to mm", () => {
  const geometry = createVoxelGeometry(size, { units: "m", affine: [
    [-0.002, 0.001, 0, 0.1], [0, 0.003, 0, 0], [0, 0, 0.004, -0.02]
  ] });
  const location = geometry.locate({ space: "rasVoxel", xyz: [1.25, 2.5, 3] });
  assert.deepEqual(location.storedVoxel, [1.75, 2.5, 3]);
  assert.deepEqual(location.nearestStoredVoxel, [2, 3, 3]);
  near(location.worldMM, [99, 7.5, -8]);
  near(geometry.locate({ space: "worldMM", xyz: location.worldMM }).rasVoxel, [1.25, 2.5, 3]);
});

test("half ties round up in stored space and outside points are not clamped", () => {
  const geometry = createVoxelGeometry(size, { units: "mm", affine: [
    [3, 0, 0, -100], [0, 3, 0, 0], [0, 0, 3, 0]
  ] });
  const sample = x => geometry.locate({ space: "storedVoxel", xyz: [x, 0, 0] }).nearestStoredVoxel;
  assert.deepEqual(sample(-0.5), [0, 0, 0]);
  assert.equal(sample(-0.5001), null);
  assert.deepEqual(sample(3.4999), [3, 0, 0]);
  assert.equal(sample(3.5), null);
  const tie = geometry.locate({ space: "worldMM", xyz: [-95.5, 0, 0] });
  assert.deepEqual(tie.nearestStoredVoxel, [2, 0, 0]);
});

test("inversion roundoff preserves half ties at both image edges and the original world point", () => {
  // Inverting these grids gives x coefficients just below and just above one.
  for (const [dy, dz] of [[2.5, 1], [3.5, 1.5]]) {
    const geometry = createVoxelGeometry(size, {
      units: "mm", affine: [[1, 0, 0, 0], [0, dy, 0, 0], [0, 0, dz, 0]]
    });
    const locate = (x, space = "worldMM") => geometry.locate({ space, xyz: [x, 0, 0] });
    assert.deepEqual(locate(-.5).nearestStoredVoxel, [0, 0, 0]);
    assert.deepEqual(locate(.5).nearestStoredVoxel, [1, 0, 0]);
    assert.deepEqual(locate(.5).worldMM, [.5, 0, 0]);
    assert.equal(locate(3.5).nearestStoredVoxel, null);
    assert.equal(locate(-.5 - 1e-12).nearestStoredVoxel, null);
    assert.deepEqual(locate(3.5 - 1e-12).nearestStoredVoxel, [3, 0, 0]);
    assert.deepEqual(locate(.5 - Number.EPSILON / 4, "storedVoxel").nearestStoredVoxel, [0, 0, 0]);
    assert.equal(locate(-.5 - Number.EPSILON / 2, "storedVoxel").nearestStoredVoxel, null);
  }
});

test("world half ties after origin subtraction preserve adjacent representable points and both edges", () => {
  // Adjacent doubles near 100 mm are 2^-46 mm apart. Translation loses more
  // than four voxel ulps here, even for otherwise well-conditioned grids.
  for (const step of [.7, -.7, .8, -.8]) {
    const geometry = createVoxelGeometry(size, { units: "mm", affine: [
      [0, 2.5, 0, 0], [step, 0, 0, 100], [0, 0, 1.2, 0]
    ] });
    const delta = Math.sign(step) * 2 ** -46;
    for (const x of [-.5, .5, 1.5, 3.5]) {
      const y = 100 + step * x;
      const at = v => geometry.locate({ space: "worldMM", xyz: [2.5, v, 1.2] });
      const lower = x < 0 ? null : [x - .5, 1, 1];
      const higher = x === 3.5 ? null : [x + .5, 1, 1];
      assert.deepEqual(at(y - delta).nearestStoredVoxel, lower);
      assert.deepEqual(at(y).nearestStoredVoxel, higher);
      assert.deepEqual(at(y + delta).nearestStoredVoxel, higher);
      assert.deepEqual(at(y).worldMM, [2.5, y, 1.2]);
      assert.ok(Math.abs(at(y).storedVoxel[0] - (y - 100) / step) <= 4 * Number.EPSILON);
    }
  }
});

test("oblique half ties distinguish adjacent world points on both coupled axes", () => {
  // Orthogonal columns. All coefficients, ties and projected millimetres
  // are exact binary fractions. Inverse XY is proportional to [[9,4],[-4,9]].
  for (const [tx, ty] of [[0, 0], [-80, 84]]) {
    const geometry = createVoxelGeometry([16, 16, 2], { units: "mm", affine: [
      [1.125, -.5, 0, tx], [.5, 1.125, 0, ty], [0, 0, 1, 0]
    ] });
    const x = tx - 5.1875, y = ty + 13.1875; // stored [.5, 11.5, 0]
    const dx = tx ? 2 ** -46 : 2 ** -50, dy = ty ? 2 ** -46 : 2 ** -49;
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
      const xyz = [x + i * dx, y + j * dy, .25];
      const location = geometry.locate({ space: "worldMM", xyz });
      assert.deepEqual(location.worldMM, xyz);
      near(location.storedVoxel, [.5, 11.5, .25]);
      assert.deepEqual(location.nearestStoredVoxel, [
        9 * i * dx + 4 * j * dy < 0 ? 0 : 1,
        9 * j * dy - 4 * i * dx < 0 ? 11 : 12, 0
      ], String(xyz));
    }
    for (const z of [.5 - 2 ** -54, .5, .5 + 2 ** -53]) {
      const location = geometry.locate({ space: "worldMM", xyz: [x, y, z] });
      assert.deepEqual(location.nearestStoredVoxel, [1, 12, z < .5 ? 0 : 1]);
    }
  }
});

test("a fractional coordinate on a coupled axis cannot move an exact tie below the boundary", () => {
  const geometry = createVoxelGeometry([16, 16, 2], { units: "mm", affine: [
    [.5, -.125, 0, 0], [.125, .5, 0, 0], [0, 0, 1, 0]
  ] });
  // The projection of [3.5, 7.25, 0] is exact, but inversion gives
  // 7.249999999999999 on the second axis. Keep that continuous readout.
  const locate = dx => geometry.locate({ space: "worldMM", xyz: [.84375 + dx, 4.0625, 0] });
  assert.deepEqual(locate(0).nearestStoredVoxel, [4, 7, 0]);
  assert.deepEqual(locate(-(2 ** -53)).nearestStoredVoxel, [3, 7, 0]);
  assert.deepEqual(locate(2 ** -53).nearestStoredVoxel, [4, 7, 0]);
  // The only displacement is along the second stored axis. It must not
  // displace the first axis on either side of the reference.
  for (const dy of [-(2 ** -38), 2 ** -38]) {
    const location = geometry.locate({ space: "worldMM", xyz: [.84375 - dy / 8, 4.0625 + dy / 2, 0] });
    assert.deepEqual(location.nearestStoredVoxel, [4, 7, 0]);
    assert.ok(Math.abs(location.storedVoxel[1] - (7.25 + dy)) < 1e-14);
  }
});

test("ambiguous oblique axes disable only the oriented readout", () => {
  const geometry = createVoxelGeometry(size, { units: "mm", affine: [
    [1, -1, 0, 0], [1, 1, 0, 0], [0, 0, 2, 0]
  ] });
  assert.deepEqual(geometry.diagnostics, ["ambiguous-orientation"]);
  assert.equal(geometry.rasDimensions, null);
  const location = geometry.locate({ space: "storedVoxel", xyz: [1, 2, 3] });
  assert.equal(location.rasVoxel, null);
  assert.deepEqual(location.worldMM, [-1, 3, 6]);
  assert.throws(() => geometry.locate({ space: "rasVoxel", xyz: [0, 0, 0] }), RangeError);
});

test("missing transform or units do not invent geometry", () => {
  const position = { space: "storedVoxel", xyz: [1, 2, 3] };
  const unknown = createVoxelGeometry(size, { affine: base });
  assert.deepEqual(unknown.diagnostics, ["unknown-units"]);
  assert.deepEqual(unknown.locate(position).rasVoxel, position.xyz);
  assert.equal(unknown.locate(position).worldMM, null);
  for (const geometry of [
    createVoxelGeometry(size),
    createVoxelGeometry(size, { affine: [base[0], base[0], base[2]], units: "mm" })
  ]) {
    const location = geometry.locate(position);
    assert.equal(location.rasVoxel, null);
    assert.equal(location.worldMM, null);
    assert.deepEqual(location.nearestStoredVoxel, position.xyz);
    assert.throws(() => geometry.locate({ space: "worldMM", xyz: [1, 2, 3] }), RangeError);
  }
});

test("overflow converting metres to millimetres disables only world coordinates", () => {
  const affine = [[-1, 0, 0, 1e307], base[1], base[2]];
  const geometry = createVoxelGeometry(size, { affine, units: "m" });
  assert.deepEqual(geometry.diagnostics, ["invalid-mm-transform"]);
  const point = geometry.locate({ space: "rasVoxel", xyz: [0, 1, 2] });
  assert.deepEqual(point.nearestStoredVoxel, [3, 1, 2]);
  assert.equal(point.worldMM, null);
  assert.throws(() => geometry.locate({ space: "worldMM", xyz: [0, 1, 2] }), RangeError);
});

test("rejects malformed positions, invalid dimensions and nonfinite results", () => {
  for (const dimensions of [[1, 2], [1, 0, 2], [1, 2, 3.5], [1, Infinity, 2]]) {
    assert.throws(() => createVoxelGeometry(dimensions));
  }
  const geometry = createVoxelGeometry(size, { affine: base, units: "mm" });
  for (const xyz of [{ 0: 1, 1: 2, 2: 3, length: 3 }, [1, 2], [NaN, 0, 0], [Number.MAX_VALUE, 1, 2]]) {
    assert.throws(() => geometry.locate({ space: "storedVoxel", xyz }));
  }
  assert.throws(() => geometry.locate({ space: "screen", xyz: [1, 2, 3] }), RangeError);
});
