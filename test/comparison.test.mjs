// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { createComparison } from "../build/geometry/comparison.mjs";
import { createDisplacementField } from "../build/geometry/deformation.mjs";
import { createVoxelGeometry } from "../build/geometry/voxel-geometry.mjs";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";

const identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
const shared = { registration: "same-world", commonUnits: true };
const cursor = {
  from: "a", position: { space: "storedVoxel", xyz: [1, 2, 3] }, frameA: 0, frameB: 0
};

function image(affine = identity, frames = 1, units = "mm") {
  return {
    ...createVoxelGeometry([5, 7, 8], { affine, units }), frames,
    sample({ space, xyz: [i, j, k] }, frame) {
      assert.equal(space, "storedVoxel");
      assert.ok([i, j, k].every(Number.isInteger));
      return 1000 * frame + 100 * k + 10 * j + i;
    }
  };
}

test("matching dimensions do not imply registration, in either direction", () => {
  const pair = createComparison(image(), image(), { commonUnits: true });
  for (const from of ["a", "b"]) {
    const result = pair.probe({ ...cursor, from });
    assert.equal(result.linked, false);
    assert.equal(result.reason, "missing-registration");
    assert.equal(result[from].value, 321);
    assert.equal(result[from === "a" ? "b" : "a"].location, null);
    assert.equal(result.difference, null);
  }
});

test("identical translated grids agree on both sides of a reflected or permuted half voxel", () => {
  const orders = [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]];
  for (const order of orders) for (let mask = 0; mask < 8; mask++) {
    const affine = order.map((axis, i) => {
      const row = [0, 0, 0, 100 * (i + 1)];
      row[axis] = (mask & (1 << i) ? -1 : 1) * (i + 1);
      return row;
    });
    const pair = createComparison(image(affine), image(affine), shared);
    for (const from of ["a", "b"]) for (const space of ["rasVoxel", "storedVoxel"]) {
      for (const x of [.5 - 2 ** -54, .5, .5 + 2 ** -53]) {
        const position = { space, xyz: [x, x, x] };
        const result = pair.probe({ ...cursor, from, position });
        const expected = [0, 0, 0];
        for (let i = 0; i < 3; i++) {
          const axis = space === "storedVoxel" ? i : order[i];
          expected[axis] = space === "rasVoxel" && (mask & (1 << i)) ?
            [4, 6, 7][axis] - Number(x > .5) : Number(x >= .5);
        }
        assert.deepEqual(result.a.location.nearestStoredVoxel, expected);
        assert.deepEqual(result.b.location.nearestStoredVoxel, expected);
        assert.equal(result.difference, 0);
      }
    }
  }
});

test("a freely varying oblique coordinate cannot move a matching grid across a boundary", () => {
  const affine = [[.7, .1, .3, 100], [.2, 1.1, .1, -22], [.4, .2, .9, 70]];
  const pair = createComparison(image(affine), image(affine), shared);
  for (const x of [.5 - 2 ** -54, .5, .5 + 2 ** -53]) for (const y of [1/3, 1.234, 5.7]) {
    const position = { space: "storedVoxel", xyz: [x, y, 1] };
    const result = pair.probe({ ...cursor, position });
    assert.deepEqual(result.b.location.nearestStoredVoxel, [Number(x >= .5), Math.round(y), 1]);
    assert.equal(result.difference, 0);
  }
});

test("a sheared grid preserves an exact tie with a fractional companion before and after registration", () => {
  // x = 1.75 i + 3.75 j and y = 1.25 j. At (3.125, .75) the exact
  // stored position is (.5, .6), but inversion can round i down and j up.
  const a = image([[1.75, 3.75, 0, 0], [0, 1.25, 0, 0], identity[2]]);
  const aToB = [[.5, 0, 0, 0], identity[1], identity[2]];
  const pair = createComparison(a, image(), { registration: { aToB } });
  for (const [x, expected] of [[3, 10], [3.125, 11], [3.25, 11]]) {
    const position = { space: "worldMM", xyz: [x, .75, 0] };
    const reverse = { space: "worldMM", xyz: [x / 2, .75, 0] };
    assert.equal(pair.probe({ ...cursor, position }).a.value, expected);
    assert.equal(pair.probe({ ...cursor, from: "b", position: reverse }).a.value, expected);
  }
});

test("one physical point on anisotropic reflected and permuted grids", () => {
  const a = image([[2, 0, 0, 10], [0, 3, 0, 20], [0, 0, 4, 30]], 4);
  const b = image([[0, -2, 0, 20], [3, 0, 0, 20], [0, 0, 2, 30]], 2);
  const pair = createComparison(a, b, shared);
  const forward = pair.probe({ ...cursor, frameA: 2, frameB: 1 });
  assert.equal(forward.linked, true);
  assert.deepEqual(forward.a.location.worldMM, [12, 26, 42]);
  assert.deepEqual(forward.b.location.nearestStoredVoxel, [2, 4, 6]);
  assert.equal(forward.a.value, 2321);
  assert.equal(forward.b.value, 1642);
  assert.equal(forward.difference, -679);
  assert.deepEqual(pair.probe({
    from: "b", position: { space: "rasVoxel", xyz: [2, 2, 6] }, frameA: 2, frameB: 1
  }), forward);
});

test("invert the supplied A-to-B registration when probing from B", () => {
  const matrix = [[0, -1, 0, 5], [2, 0, 0, 1], [0, 0, 1, -1]];
  const pair = createComparison(image(), image(), { registration: { aToB: matrix } });
  matrix[0][3] = 100; // The accepted matrix is a snapshot.
  const result = pair.probe(cursor);
  assert.deepEqual(result.b.location.worldMM, [3, 3, 2]);
  assert.equal(result.b.value, 233);
  assert.equal(result.difference, null);
  assert.equal(result.differenceReason, "units-unconfirmed");
  const reverse = { ...cursor, from: "b", position: { space: "worldMM", xyz: [3, 3, 2] } };
  assert.deepEqual(pair.probe(reverse), result);
});

test("map fractional cursor first, then sample each grid independently", () => {
  const b = image([[0.5, 0, 0, 0], identity[1], identity[2]]);
  const pair = createComparison(image(), b, shared);
  const result = pair.probe({ ...cursor, position: { space: "worldMM", xyz: [0.25, 0, 0] } });
  assert.equal(result.a.value, 0);
  assert.equal(result.b.value, 1);
  assert.equal(result.difference, 1);
  assert.deepEqual(result.b.location.storedVoxel, [0.5, 0, 0]);
});

test("sampling a host volume cannot move the registered cursor or expose decoder fields", () => {
  const a = image();
  const b = image([[.5, 0, 0, 0], identity[1], identity[2]]);
  const position = { space: "worldMM", xyz: [.25, 0, 0] };
  const location = structuredClone(a.locate(position));
  const host = {
    ...a,
    locate() { return { ...location, decoderCache: "host-only" }; },
    sample(point, frame) {
      const value = a.sample(point, frame);
      for (const coords of Object.values(location)) coords[0] = 1;
      return value;
    }
  };
  const result = createComparison(host, b, shared).probe({ ...cursor, position });
  assert.equal(result.b.value, 1);
  assert.equal(result.difference, 1);
  assert.deepEqual(result.a.location, a.locate(position));
  assert.ok(Object.isFrozen(result.a.location));
  for (const coords of Object.values(result.a.location)) assert.ok(Object.isFrozen(coords));
});

test("reject malformed, singular, nonfinite and ill-conditioned registrations", () => {
  for (const scale of [0, NaN, Infinity, 1e-14]) {
    const aToB = [[scale, 0, 0, 0], identity[1], identity[2]];
    const result = createComparison(image(), image(), { registration: { aToB } }).probe(cursor);
    assert.equal(result.reason, "invalid-registration");
    assert.equal(result.b.value, null);
  }
  for (const registration of [{}, { aToB: identity, bToA: identity }]) {
    assert.equal(createComparison(image(), image(), { registration }).probe(cursor).reason, "invalid-registration");
  }
  assert.equal(createComparison(image(), image()).probe(cursor).reason, "missing-registration");
  assert.throws(() => createComparison(image(), image(), shared).probe({ ...cursor, from: "c" }), /a or b/);
});

test("an unavailable source orientation stops the probe while host errors propagate", () => {
  const b = { ...image(), sample() { assert.fail("invalid link sampled the partner"); } };
  for (const [space, reason] of [["worldMM", "missing-world"], ["rasVoxel", "invalid-position"]]) {
    const position = { space, xyz: [0, 0, 0] };
    const result = createComparison(image(null), b, shared).probe({ ...cursor, position });
    assert.equal(result.reason, reason);
    assert.equal(result.b.location, null);
  }
  const error = new Error("decoder retired");
  const host = { ...image(), locate() { throw error; } };
  assert.throws(() => createComparison(host, b, shared).probe(cursor), error);
});

test("missing volumes or unknown geometry never silently use index alignment", () => {
  const noWorld = image(null);
  const result = createComparison(noWorld, image(), shared).probe(cursor);
  assert.equal(result.reason, "missing-world");
  assert.equal(result.a.value, 321);
  assert.equal(result.b.location, null);
  const target = createComparison(image(), image(identity, 1, null), shared).probe(cursor);
  assert.equal(target.reason, "missing-world");
  assert.equal(target.b.value, null);
  assert.equal(createComparison(image(), null, shared).probe(cursor).reason, "missing-volume");
});

test("out-of-range cursors never clamp or sample the other image", () => {
  const b = { ...image(), sample() { assert.fail("unexpected sample"); } };
  const pair = createComparison(image(), b, {
    registration: { aToB: [[1, 0, 0, 5], identity[1], identity[2]] }
  });
  const result = pair.probe(cursor);
  assert.equal(result.reason, "out-of-bounds");
  assert.equal(result.a.value, 321);
  assert.equal(result.b.location.nearestStoredVoxel, null);
  assert.equal(result.b.value, null);
  const outside = x => pair.probe({ ...cursor, position: { space: "storedVoxel", xyz: [x, 0, 0] } });
  assert.equal(outside(-1).a.reason, "out-of-bounds");
  assert.equal(outside(-1).b.location, null);
  assert.equal(outside(NaN).reason, "invalid-position");
});

test("invalid frames never inherit the other frame or disable a valid spatial link", () => {
  const pair = createComparison(image(identity, 3), image(), shared);
  for (const frameB of [undefined, -1, 0.5, 1, NaN]) {
    const result = pair.probe({ ...cursor, frameA: 2, frameB });
    assert.equal(result.linked, true);
    assert.equal(result.a.value, 2321);
    assert.equal(result.b.reason, "invalid-frame");
    assert.equal(result.b.value, null);
    assert.equal(result.difference, null);
  }
});

test("missing or nonfinite intensities and overflow never produce a numeric difference", () => {
  const constant = value => ({ ...image(), sample: () => value });
  for (const v of [null, NaN, Infinity, -Infinity]) {
    const result = createComparison(image(), constant(v), shared).probe(cursor);
    assert.equal(result.b.reason, v === null ? "missing-value" : "nonfinite-value");
    assert.equal(result.b.value, null);
    assert.equal(result.difference, null);
  }
  const pair = createComparison(constant(-Number.MAX_VALUE), constant(Number.MAX_VALUE), shared);
  assert.equal(pair.probe(cursor).differenceReason, "nonfinite-difference");
});

test("accept loaded NIfTI geometry with micrometre units and scaled scalar data", () => {
  const data = new Float32Array(5 * 7 * 8);
  data[1 + 5 * (2 + 7 * 3)] = 321.25;
  const b = createNiftiGeometry({
    type: "nifti", data,
    header: { nifti: { dimensions: [5, 7, 8], xyztUnits: 3, qform: { code: 0, qfac: 1 },
      sform: { code: 1, matrix: [[1000, 0, 0, 0], [0, 1000, 0, 0], [0, 0, 1000, 0]] } } }
  });
  const result = createComparison(image(), b, shared).probe(cursor);
  assert.equal(result.difference, 0.25);
});

const deformation = { id: "nonlinear", revision: "2" };

function warp(reverse) {
  // x' = 2x + yz. The true inverse x = (x' - yz)/2 needs a different field.
  const vectorsMM = new Float32Array(24);
  for (let n = 0; n < 8; n++) {
    const x = (n & 1) * 4, y = n & 2, z = (n & 4) / 2;
    vectorsMM[n * 3] = reverse ? -(x + y * z) / 2 : x + y * z;
  }
  return createDisplacementField({
    dimensions: [2, 2, 2], vectorsMM, affineMM: [[4, 0, 0, 0], [0, 2, 0, 0], [0, 0, 2, 0]]
  });
}

test("continuous nonlinear probes use the corresponding directed field before sampling", () => {
  const registration = { deformation, aToB: warp(false), bToA: warp(true) };
  const pair = createComparison(image(), image(), { registration, commonUnits: true });
  delete registration.bToA; // A comparison retains its validated mappings.
  const forward = pair.probe({ ...cursor, position: { space: "worldMM", xyz: [.75, 1, 1] } });
  assert.deepEqual(forward.b.location.worldMM, [2.5, 1, 1]);
  assert.deepEqual([forward.a.value, forward.b.value, forward.difference], [111, 113, 2]);
  assert.deepEqual(pair.probe({
    ...cursor, from: "b", position: { space: "worldMM", xyz: [2.5, 1, 1] }
  }), forward);
});

test("world probes retain a displacement at a translated half voxel and reject overflow", () => {
  for (const [origin, dx, expected] of [
    [100, .5 - 2 ** -54, 0], [100, .5, 1], [100, .5 + 2 ** -53, 1],
    [Number.MAX_VALUE, Number.MAX_VALUE, null]
  ]) {
    const affineMM = [[1, 0, 0, origin], identity[1], identity[2]];
    const aToB = createDisplacementField({
      dimensions: [1, 1, 1], affineMM, vectorsMM: Float64Array.of(dx, 0, 0)
    });
    const pair = createComparison(image(affineMM), image(affineMM), { registration: { deformation, aToB } });
    const result = pair.probe({ ...cursor, position: { space: "worldMM", xyz: [origin, 0, 0] } });
    assert.equal(result.a.value, 0);
    assert.equal(result.b.value, expected);
    assert.equal(result.reason, expected === null ? "outside-deformation" : null);
  }
});

test("missing directions, unavailable displacement support and incorrect field objects fail closed", () => {
  const aToB = warp(false), point = { ...cursor, position: { space: "worldMM", xyz: [1, 1, 1] } };
  const pair = registration => createComparison(image(), image(), { registration });
  const disposed = new Error("Registration source disposed");
  assert.throws(() => pair({ aToB, get deformation() { throw disposed; } }), error => error === disposed);
  for (const [registration, from] of [[{ deformation, aToB }, "b"], [{ deformation, bToA: warp(true) }, "a"]]) {
    const result = pair(registration).probe({ ...point, from });
    assert.equal(result.reason, "missing-direction");
    assert.equal(result[from].value, 111);
    assert.equal(result[from === "a" ? "b" : "a"].value, null);
  }
  const result = pair({ deformation, aToB }).probe(cursor);
  assert.equal(result.reason, "outside-deformation");
  assert.equal(result.a.value, 321);
  assert.equal(result.b.location, null);
  for (const registration of [{ deformation }, { deformation, aToB: identity }, { deformation: {}, aToB },
    { deformation, aToB: { map() { assert.fail("untrusted mapping called"); } } },
    { deformation, aToB, bToA: {} }, { aToB }]) {
    assert.equal(pair(registration).probe(point).reason, "invalid-registration");
  }
});
