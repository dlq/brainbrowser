// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createScalarImage } from "../build/geometry/scalar-image.mjs";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
import { createGridSampler, reslice } from "../build/geometry/reslice.mjs";
import { createDisplacementField } from "../build/geometry/deformation.mjs";

const identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
const axial = { origin: [0, 0, 0], column: [1, 0, 0], row: [0, 1, 0], width: 3, height: 2 };
const nearest = { frame: 0, registration: "same-world", interpolation: "nearest" };
const linear = { ...nearest, interpolation: "linear" };

test("exact grids preserve zero, null, frame, padding and stored centres for both interpolation modes", () => {
  const affineMM = [[0, -1, 0.2, 100], [0.8, 0, 0, -40], [0, 0, 2, 200]];
  const grid = { dimensions: [5,1,1], transform: { affineMM }, frames: 2,
    sample: ({ xyz: [x] }, frame) => frame === 1 ? [0, null, NaN, Infinity, 65537][x] : -1 };
  for (const type of [linear, nearest]) {
    const options = { ...type, frame: 1 };
    const sample = createGridSampler(structuredClone({ dimensions: grid.dimensions, transform: grid.transform }),
      grid, options);
    options.frame = 0;
    assert.deepEqual([0,1,2,3,4,5].map(x => sample([x,0,0])), [0,null,null,null,65537,null]);
    const moved = createGridSampler(grid, grid, { ...type, frame: 1,
      registration: { aToB: [[1,0,0,0],[0,1,0,3.2],[0,0,1,0]] } });
    assert.equal(moved([0,0,0]), 65537);
  }
});

test("a missing native sample stays unavailable on an offset grid", () => {
  const image = createScalarImage({
    dimensions: [3, 1, 1], affineMM: identity, read: i => [0, null, 2][i]
  });
  const plane = { ...axial, origin: [.25, 0, 0], height: 1 };
  assert.deepEqual([...reslice(image, plane, nearest).data], [0, NaN, 2]);
  assert.deepEqual([...reslice(image, plane, linear).data], [NaN, NaN, NaN]);
});

test("diagonal reslicing caches indices only and honors reflected axes, frames and host masks", () => {
  let offset = 0;
  const source = createScalarImage({
    dimensions: [2050, 2, 2], frames: 2,
    affineMM: [[-2,0,0,4098],[0,3,0,-3],[0,0,-4,4]],
    read: index => index + offset
  });
  const target = { dimensions: [2050,2,2], transform: { affineMM: [[2,0,0,0],[0,-3,0,0],[0,0,4,0]] } };
  const sample = createGridSampler(target, source, { ...nearest, frame: 1 });
  for (offset of [0, 10]) {
    for (const x of [2048, 2047, 0, 2049, 2047]) {
      assert.equal(sample([x,0,1]), offset + 2050 * 5 + 2049 - x);
      assert.equal(sample([x,1,0]), offset + 2050 * 6 + 2049 - x);
    }
  }
  offset = 0;
  assert.equal(sample([2047,0,0]), 14352);
  const plane = { ...axial, column: [2,0,0], row: [0,-3,0], width: 2050 };
  const masked = { ...source, sample(point, frame) {
    return point.xyz[0] === 1 ? null : -source.sample(point, frame);
  } };
  for (const mode of [nearest, linear]) {
    const options = { ...mode, frame: 1 };
    const plain = reslice(source, plane, options);
    const wrapped = reslice(masked, plane, options);
    assert.deepEqual([...plain.data.slice(-3)], [12302,12301,12300]);
    assert.deepEqual([...wrapped.data.slice(-3)], [-12302,NaN,-12300]);
    assert.deepEqual([...wrapped.valid.slice(-3)], [1,0,1]);
  }
});

test("long-lived samplers respect a host mask installed after construction", () => {
  const source = createScalarImage({ dimensions: [2,2,2], affineMM: identity, read: i => i });
  const target = { dimensions: [1,1,1], transform: { affineMM: [[1,0,0,.5],[0,1,0,.5],[0,0,1,.5]] } };
  for (const mode of [nearest, linear]) {
    const mutable = { ...source };
    const dynamic = Object.freeze({ ...source, get sample() { return mutable.sample; } });
    const probes = [mutable, dynamic].map(image => createGridSampler(target, image, mode));
    for (const probe of probes) assert.equal(probe([0,0,0]), mode === nearest ? 7 : 3.5);
    mutable.sample = point => point.xyz.every(v => v === 1) ? null : source.sample(point);
    for (const probe of probes) assert.equal(probe([0,0,0]), null);
  }
});

test("a format-independent sampler receives only in-bounds stored voxel centres", () => {
  const volume = {
    frames: 1, dimensions: [2, 2, 1], transform: { affineMM: identity },
    sample({ space, xyz: [x, y, z] }, frame) {
      assert.equal(space, "storedVoxel");
      assert.equal(frame, 0);
      assert.ok([0, 1].includes(x) && [0, 1].includes(y) && z === 0);
      return x + 10 * y;
    }
  };
  assert.deepEqual([...reslice(volume, axial, nearest).data], [0, 1, NaN, 10, 11, NaN]);
  assert.deepEqual([...reslice(volume, { ...axial, origin: [.5, 0, 0] }, linear).data],
    [.5, NaN, NaN, 10.5, NaN, NaN]);
  assert.throws(() => reslice({ ...volume, dimensions: [0, 1, 1] }, axial, nearest), /dimensions/);
});

function image(matrix = identity, units = 2, data = null) {
  // Digits encode frame, k, j and i. Linear interpolation has a closed form.
  const samples = [];
  for (let t = 0; t < 2; t++) {
    for (let k = 0; k < 4; k++) {
      for (let j = 0; j < 7; j++) {
        for (let i = 0; i < 5; i++) samples.push(1000 * t + 100 * k + 10 * j + i);
      }
    }
  }
  return createNiftiGeometry({
    type: "nifti", data: data ?? Int16Array.from(samples),
    header: { time: { space_length: 2 }, nifti: {
      dimensions: [5, 7, 4], xyztUnits: units, sform: { code: 1, matrix }
    } }
  });
}

test("origin is the first centre, pixels are row-major, frame selection is explicit", () => {
  const result = reslice(image(), axial, { ...nearest, frame: 1 });
  assert.equal(result.width, 3);
  assert.equal(result.height, 2);
  assert.deepEqual(result.data, new Float64Array([1000, 1001, 1002, 1010, 1011, 1012]));
  assert.deepEqual(result.valid, new Uint8Array(6).fill(1));
});

test("a sparse target sampler uses stored centres, unequal grids and directed registration", () => {
  const target = image([[0,-1,0,6],[1,0,0,0],[0,0,1,0]]);
  const source = image([[2,0,0,0],[0,1,0,0],[0,0,1,0]]);
  const registration = { aToB: [[1,0,0,1],[0,1,0,1],[0,0,1,0]] };
  // Target [2, 4, 1] → world [2, 2, 1] → [3, 3, 1] → source [1.5, 3, 1].
  const sample = createGridSampler(target, source, { ...linear, registration, frame: 1 });
  const round = createGridSampler(target, source, { ...nearest, registration });
  const back = createGridSampler(target, source, { ...linear, registration, from: "b" });
  registration.aToB[0][3] = 42;
  assert.equal(sample([2, 4, 1]), 1131.5);
  assert.equal(round([2, 4, 1]), 132);
  assert.equal(back([2, 4, 1]), 110.5);
  assert.equal(back([0, 0, 1]), null, "outside the mapped source");
  for (const point of [[1, 0.1, 0], [-1, 0, 0], [1, 7, 0], [0, 0, NaN], [0, 0, 0, 0], null]) {
    assert.equal(sample(point), null);
  }
  for (const invalid of [{ frame: 2 }, { registration: undefined }, { from: "left" }, { interpolation: "auto" }]) {
    assert.throws(() => createGridSampler(target, source, { ...nearest, ...invalid }));
  }
  assert.throws(() => createGridSampler(image(identity, 0), source, nearest), /world/);
  assert.throws(() => createGridSampler(target, image(identity, 0), nearest), /world/);
  for (const dimensions of [[1, 1, 1, 1], [1, 0, 1], [1, 1, 1.5]]) {
    assert.throws(() => createGridSampler({ ...target, dimensions }, source, nearest), RangeError);
  }
});

test("a large common origin cannot round down half-voxel label boundaries", () => {
  const grid = step => ({ dimensions: [8,1,1], frames: 1,
    transform: { affineMM: [[step,0,0,-100],[0,1,0,0],[0,0,1,0]] },
    sample: ({ xyz }) => xyz[0] });
  const probe = createGridSampler(grid(.8), grid(1.6), nearest);
  assert.deepEqual(Array.from({length: 8}, (_, i) => probe([i,0,0])), [0,1,1,2,2,3,3,4]);
});

test("registered rows preserve both half-open image edges and their immediate neighbours", () => {
  const source = { dimensions: [2, 1, 1], frames: 1,
    transform: { affineMM: [[.9, 0, 0, 100], [0, 1, 0, 0], [0, 0, 1, 0]] },
    sample: ({ xyz }) => 10 + xyz[0] };
  // Rows 1 and 5 project to 99.55 and 101.35 mm, the two support edges.
  for (const from of ["a", "b"]) {
    const aToB = [[1, 0, 0, from === "a" ? 10 : -10], [0, 1, 0, 0], [0, 0, 1, 0]];
    const options = { ...nearest, from, registration: { aToB } };
    for (const delta of [0, -(2 ** -46), 2 ** -46]) {
      const start = 89.1 + delta;
      const target = { dimensions: [1, 6, 1],
        transform: { affineMM: [[0, .45, 0, start], [1, 0, 0, 0], [0, 0, 1, 0]] } };
      const sample = createGridSampler(target, source, options);
      const plane = { origin: [start, 0, 0], column: [0, 1, 0], row: [.45, 0, 0], width: 1, height: 6 };
      const { valid, data } = reslice(source, plane, options);
      const edges = delta < 0 ? [null, 11] : [10, null];
      assert.deepEqual([1, 5].map(y => sample([0, y, 0])), edges);
      assert.deepEqual([1, 5].map(y => valid[y] ? data[y] : null), edges);
    }
  }
});

test("translated half ties on independent axes reuse coordinates without reusing labels", () => {
  const source = image([[.7, 0, 0, 100], [0, .7, 0, 100], [0, 0, .7, 100]]);
  const target = image([[.35, 0, 0, 99.3], [0, .35, 0, 99.3], [0, 0, .35, 99.3]]);
  const sample = createGridSampler(target, source, nearest);
  // Index 3 maps to 100.35 mm on each axis. Index 5 maps to 101.05 mm.
  assert.equal(sample([3, 3, 3]), 111);
  assert.equal(sample([3, 5, 3]), 121);
  assert.equal(sample([3, 3, 2]), 11);
  const plane = { width: 4, height: 6, origin: [99.3, 99.3, 100.35], column: [.35, 0, 0], row: [0, .35, 0] };
  const { data } = reslice(source, plane, nearest);
  assert.equal(data[3 * 4 + 3], 111);
  assert.equal(data[5 * 4 + 3], 121);
});

test("plane and grid origins at a translated half tie choose the higher label only for nearest", () => {
  const grid = origin => ({ dimensions: [5, 1, 1], frames: 1,
    transform: { affineMM: [[.7, 0, 0, origin], [0, 1, 0, 0], [0, 0, 1, 0]] },
    sample: ({ xyz }) => xyz[0] });
  const source = grid(100);
  const plane = { ...axial, column: [.7, 0, 0], height: 1, origin: [100.35, 0, 0] };
  assert.deepEqual([...reslice(source, plane, nearest).data], [1, 2, 3]);
  assert.equal(createGridSampler(grid(100.35), source, nearest)([0, 0, 0]), 1);
  const below = 100.35 - 2 ** -46;
  assert.deepEqual([...reslice(source, { ...plane, origin: [below, 0, 0] }, nearest).data], [0, 1, 2]);
  assert.equal(createGridSampler(grid(below), source, nearest)([0, 0, 0]), 0);
  assert.ok(Math.abs(reslice(source, plane, linear).data[0] - (100.35 - 100) / .7) <= Number.EPSILON);
});

test("sparse probes never read unsupported neighbours or guess a missing field direction", () => {
  const target = image();
  const calls = [];
  const source = { ...target, sample({ xyz }) { calls.push(xyz); return xyz[0]; } };
  const field = createDisplacementField({ dimensions: [2,1,1], affineMM: identity,
    vectorsMM: Float64Array.of(.25,0,0, 2,0,0), valid: Uint8Array.of(1,0) });
  const registration = { aToB: field, deformation: { id: "field", revision: "1" } };
  const sample = createGridSampler(target, source, { ...linear, registration });
  assert.equal(sample([0, 0, 0]), .25);
  assert.equal(sample([1, 0, 0]), null);
  assert.equal(sample([2, 0, 0]), null);
  assert.deepEqual(calls, [[0,0,0],[1,0,0]]);
  assert.throws(() => createGridSampler(target, source, { ...nearest, registration, from: "b" }), /direction/);
});

test("reflected, permuted and anisotropic stored axes with unequal pixel steps", () => {
  const source = image([[0, -3, 0, 10], [2, 0, 0, 20], [0, 0, 4, 30]]);
  const plane = { ...axial, origin: [-2, 22, 38], column: [6, 0, 0], row: [0, 2, 0] };
  assert.deepEqual([...reslice(source, plane, nearest).data], [241, 221, 201, 242, 222, 202]);
});

test("registration rotates and translates plane points, only rotates vectors", () => {
  const registration = { aToB: [[0, -1, 0, 4], [1, 0, 0, 1], [0, 0, 1, 2]] };
  const result = reslice(image(), axial, { ...nearest, registration });
  assert.deepEqual([...result.data], [214, 224, 234, 213, 223, 233]);
});

test("trilinear interpolation follows an oblique plane through a sheared grid", () => {
  const source = image([[1, 0.5, 0, 10], [0, 1, 0, 0], [0, 0, 1, 0]]);
  // Stored origin (.25, .5, .75), steps (.5,0,.25) and (0,.5,.25).
  const plane = { ...axial, origin: [10.5, 0.5, 0.75], column: [0.5, 0, 0.25], row: [0.25, 0.5, 0.25] };
  assert.deepEqual([...reslice(source, plane, linear).data], [80.25, 105.75, 131.25, 110.25, 135.75, 161.25]);
});

test("linear interpolation uses all eight taps, with no extrapolation at edges", () => {
  const data = new Float64Array(280);
  data[1 + 5 * (1 + 7)] = 16;
  const source = image(identity, 2, data);
  const plane = { ...axial, origin: [-0.5, 0.5, 0.5], height: 1 };
  assert.deepEqual([...reslice(source, plane, linear).data], [NaN, 2, 2]);
  const edge = { ...axial, origin: [4, 6, 3], height: 1 };
  assert.deepEqual([...reslice(source, edge, linear).valid], [1, 0, 0]);
});

test("nearest half ties go upward and invalid pixels differ from zero", () => {
  const plane = { ...axial, width: 7, height: 1, origin: [-1.5, 0, 0] };
  const result = reslice(image(), plane, nearest);
  assert.deepEqual([...result.data], [NaN, 0, 1, 2, 3, 4, NaN]);
  assert.deepEqual([...result.valid], [0, 1, 1, 1, 1, 1, 0]);
});

test("anisotropic inverse roundoff does not move nearest samples across a half boundary", () => {
  const plane = { ...axial, width: 6, height: 1, origin: [-.5, 0, 0] };
  for (const [dy, dz] of [[2.5, 1], [3.5, 1.5]]) {
    const source = image([identity[0], [0, dy, 0, 0], [0, 0, dz, 0]]);
    const result = reslice(source, plane, nearest);
    assert.deepEqual([...result.data], [0, 1, 2, 3, 4, NaN]);
    assert.deepEqual([...result.valid], [1, 1, 1, 1, 1, 0]);
  }
});

test("nonfinite values invalidate only samples with positive weight", () => {
  const data = new Float64Array(280);
  data.set([3, NaN, 7, Infinity]);
  const source = image(identity, 2, data);
  const plane = { ...axial, width: 7, height: 1, column: [0.5, 0, 0] };
  assert.deepEqual([...reslice(source, plane, linear).data], [3, NaN, NaN, NaN, 7, NaN, NaN]);
  assert.deepEqual([...reslice(source, plane, nearest).valid], [1, 0, 0, 1, 1, 0, 0]);
});

test("missing physical geometry or registration and singular registrations fail closed", () => {
  assert.throws(() => reslice(image(identity, 0), axial, nearest), /world/);
  for (const registration of [null, undefined, {}, { aToB: [identity[0], identity[0], identity[2]] }]) {
    assert.throws(() => reslice(image(), axial, { ...nearest, registration }), /registration/);
  }
});

test("refuse degenerate planes and oversized allocations", () => {
  for (const bad of [{ width: 0 }, { width: 1.5 }, { height: -1 }, { height: 4096, width: 4096 },
    { origin: [NaN, 1, 0] }, { column: [0, 0, 0] }, { row: [-2, 0, 0] }]) {
    assert.throws(() => reslice(image(), { ...axial, ...bad }, nearest), RangeError);
  }
  for (const bad of [{ frame: 2 }, { frame: 0.5 }, { interpolation: "cubic" }]) {
    assert.throws(() => reslice(image(), axial, { ...nearest, ...bad }), RangeError);
  }
});

const deformation = { id: "warp", revision: "1" };

test("nonlinear pullback transforms every oblique pixel before sampling a reflected image", () => {
  // x' = x + yz on a coarse [0,2]^3 grid. Only the final two nodes have nonzero dx.
  function shear(sign) {
    const vectorsMM = new Float32Array(24);
    vectorsMM[18] = vectorsMM[21] = sign * 4;
    return createDisplacementField({
      dimensions: [2, 2, 2], vectorsMM, affineMM: [[2, 0, 0, 0], [0, 2, 0, 0], [0, 0, 2, 0]]
    });
  }
  const registration = { deformation, aToB: shear(1), bToA: shear(-1) };
  const source = image([[-1, 0, 0, 4], identity[1], identity[2]]);
  // x = u/2, y = v + 1/2, z = u. Stored i = 4 - x', j = y, k = z.
  const plane = { ...axial, width: 4, origin: [0, .5, 0], column: [.5, 0, 1] };
  const forward = reslice(source, plane, { ...linear, registration });
  assert.deepEqual([...forward.data], [9, 108, 207, NaN, 19, 117, 215, NaN]);
  assert.deepEqual([...forward.valid], [1, 1, 1, 0, 1, 1, 1, 0]);
  const reverse = reslice(source, plane, { ...linear, registration, from: "b" });
  assert.deepEqual([...reverse.data], [9, 109, 209, NaN, 19, NaN, NaN, NaN]);
});

test("nearest image sampling still uses a trilinear field with strict mask support", () => {
  const aToB = createDisplacementField({
    dimensions: [3, 1, 1], affineMM: identity, valid: Uint8Array.of(1, 1, 0),
    vectorsMM: Float32Array.of(0, 0, 0, 2, 0, 0, 0, 0, 0)
  });
  const registration = { deformation, aToB };
  const plane = { ...axial, width: 6, height: 1, column: [.5, 0, 0] };
  const result = reslice(image(), plane, { ...nearest, registration });
  assert.deepEqual([...result.data], [0, 2, 3, NaN, NaN, NaN]);
  assert.deepEqual([...result.valid], [1, 1, 1, 0, 0, 0]);
  assert.throws(() => reslice(image(), plane, { ...linear, registration, from: "b" }), /direction/);
  assert.throws(() => reslice(image(), plane, { ...linear, registration: { deformation } }), /registration/);
  assert.throws(() => reslice(image(), plane, { ...linear, from: "c" }), /side/);
});

test("reverse affine reslicing uses the inverse registration", () => {
  const registration = { aToB: [[2, 0, 0, -2], identity[1], identity[2]] };
  const result = reslice(image(), axial, { ...linear, registration, from: "b" });
  assert.deepEqual([...result.data], [1, 1.5, 2, 11, 11.5, 12]);
});
