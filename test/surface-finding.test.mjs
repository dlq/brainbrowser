// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import {
  createScalarImage, createSurfaceReview, parseSurfaceFinding, verifyFinding
} from "../build/geometry/index.mjs";

const mesh = { vertices: [0,0,0, .25,0,0, 3,0,0], values: [0,-1.25,NaN], labels: ["A","host-only","B"] };
const image = createScalarImage({
  dimensions: [4,5,3], frames: 2, affineMM: [[0,-3,0,10],[2,0,0,20],[0,0,4,30]],
  read: index => index
});
const options = {
  mesh: { id: "left", revision: "v1" }, volume: { id: "ramp", revision: "2" },
  registration: { surfaceToWorld: [[1,0,0,1],[0,1,0,24],[0,0,1,34]] }, maxDistanceMM: 1
};
const make = (surface = mesh, scan = image, overrides) =>
  createSurfaceReview(surface, scan, { ...options, ...overrides });
const roundTrip = value => JSON.parse(JSON.stringify(value));
const point = { space: "storedVoxel", xyz: [2,3,1] };

test("two cortical samples share one voxel and replay with distinct original IDs", () => {
  const link = make();
  const saved = link.captureFinding({ vertex: 1, frame: 1, display: { zoom: 2 } }, "<private>");
  assert.equal(saved.vertex, 1);
  assert.equal(saved.scalar, -1.25);
  assert.deepEqual(saved.vertexWorldMM, [1.25,24,34]);
  assert.deepEqual(saved.volume.state.worldMM, [1,24,34]);
  assert.deepEqual(saved.volume.state.storedVoxel, point.xyz);
  assert.equal(saved.volume.state.display.zoom, 2);
  assert.equal(saved.volume.value, 60 + 20 + 3*4 + 2);
  assert.equal(saved.volume.note, "");
  assert.equal(saved.note, "<private>");
  assert.ok(!JSON.stringify(saved).includes("host-only"));
  assert.deepEqual(verifyFinding(image, options.volume, roundTrip(saved.volume)), saved.volume);
  const reopened = make().verifyFinding(roundTrip(saved));
  assert.deepEqual(reopened, saved);
  assert.ok(Object.isFrozen(reopened) && Object.isFrozen(reopened.vertexWorldMM) &&
    Object.isFrozen(reopened.registration.surfaceToWorld[0]));
  // From the continuous cursor vertex 1 is closest. A volume finding
  // searches from the sampled voxel centre and preserves the zero scalar.
  const position = { space: "worldMM", xyz: saved.vertexWorldMM };
  assert.equal(link.probeVolume(position).vertex, 1);
  const fromVolume = link.captureFinding({ position, frame: 1 });
  assert.equal(fromVolume.vertex, 0);
  assert.equal(fromVolume.scalar, 0);
  assert.equal(fromVolume.from, "volume");
  assert.deepEqual(make().verifyFinding(roundTrip(fromVolume)), fromVolume);
  assert.throws(() => link.verifyFinding({ ...saved, from: "volume" }), /measurement/);
  const missing = link.captureFinding({ vertex: 2 });
  assert.equal(missing.scalar, null);
  assert.deepEqual(link.verifyFinding(roundTrip(missing)), missing);
  assert.throws(() => link.verifyFinding({ ...missing, scalar: 0 }), /measurement/);
});

test("verify both revisions, registration, distance policy, voxel and surface samples using trusted inputs", () => {
  const source = structuredClone(options);
  const data = structuredClone(mesh);
  const review = make(data, image, source);
  const record = review.captureFinding({ vertex: 1 });
  data.vertices[3] = .35;
  data.values[1] = 10;
  source.registration.surfaceToWorld[0][0] = 2;
  source.mesh.revision = "v2";
  assert.deepEqual(review.verifyFinding(record), record);
  let samples = 0;
  const counted = { ...image, sample(...args) { samples++; return image.sample(...args); } };
  for (const changed of [
    { mesh: source.mesh }, { volume: { ...options.volume, revision: "3" } },
    { maxDistanceMM: .5 }, { registration: "same-world" },
    // Different transform which keeps the selected point exactly fixed.
    { registration: { surfaceToWorld: [[1,1,0,1],[0,1,0,24],[0,0,1,34]] } }
  ]) assert.throws(() => make(mesh, counted, changed).verifyFinding(record), RangeError);
  assert.equal(samples, 0);
  assert.throws(() => make({ ...mesh, vertices: data.vertices }).verifyFinding(record), /measurement/);
  assert.throws(() => make({ ...mesh, values: data.values }).verifyFinding(record), /measurement/);
  assert.throws(() => make(mesh, { ...image, sample: () => 0 }).verifyFinding(record), /value/);
  const elsewhere = make({ vertices: [1,24,34, 1.25,24,34, 4,24,34] }, image, { registration: "same-world" });
  assert.equal(elsewhere.captureFinding({ vertex: 1 }).volume.value, record.volume.value);
  assert.throws(() => elsewhere.verifyFinding(record), /registration/);
});

test("reject impossible vertex-to-voxel records, mixed anchors, unlinked probes and private fields", () => {
  const link = make();
  const saved = link.captureFinding({ vertex: 1 });
  const changed = props => ({ ...saved, ...props });
  for (const input of [
    null, changed({ version: 2 }), changed({ from: "face" }), changed({ vertex: -1 }),
    changed({ vertex: 3 }), changed({ vertex: .5 }), changed({ scalar: NaN }), changed({ vertexCount: 0 }),
    changed({ vertexWorldMM: [1,24,NaN] }), changed({ vertexWorldMM: [4,24,34], maxDistanceMM: 10 }),
    changed({ maxDistanceMM: .249 }), changed({ registration: null }), changed({ volume: { ...saved.volume, note: "secret" } }),
    changed({ registration: { surfaceToWorld: [[0,0,0,0],[0,1,0,0],[0,0,1,0]] } }),
    changed({ label: "secret" }), changed({ mesh: { ...saved.mesh, path: "secret" } }),
    changed({ registration: { ...saved.registration, data: "secret" } }), changed({ note: "secret".repeat(400) })
  ]) assert.throws(() => parseSurfaceFinding(input), e => !e.message.includes("secret"));
  assert.throws(() => link.captureFinding({ vertex: 0, position: point }), /Select/);
  assert.throws(() => link.captureFinding({ vertex: -1 }), /Unavailable/);
  assert.throws(() => link.captureFinding({ vertex: 0, frame: 2 }), /Unavailable/);
  assert.throws(() => make(mesh, image, { maxDistanceMM: .249 }).captureFinding({ vertex: 1 }), /Unavailable/);
  assert.throws(() => make(mesh, { ...image, sample: () => null }).captureFinding({ vertex: 0 }), /Unavailable/);
  assert.throws(() => make(mesh, image, { registration: undefined }), TypeError);
});

test("a changed sample between the surface probe and capture invalidates the finding", () => {
  for (const selection of [{ vertex: 1 }, { position: point }]) {
    let value = 0;
    const link = make(mesh, { ...image, sample: () => value++ });
    assert.throws(() => link.captureFinding(selection), /Inconsistent volume sample/);
  }
});

test("tiny live coordinate drift must not change a tie at the portable voxel centre", () => {
  const grid = createScalarImage({
    dimensions: [3,3,3], frames: 1, affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read: () => 0
  });
  const drift = { ...grid, locate(position) {
    const hit = grid.locate(position);
    const [x, y, z] = hit.worldMM;
    return { ...hit, worldMM: [x + 1e-7, y, z] };
  } };
  const tie = { vertices: [.5,1,1, 1.5,1,1], values: [-0,1] };
  const selection = { position: { space: "storedVoxel", xyz: [1,1,1] } };
  const review = make(tie, grid, { registration: "same-world" });
  const saved = review.captureFinding(selection);
  assert.equal(saved.vertex, 0);
  assert.equal(saved.scalar, 0);
  assert.deepEqual(saved, review.verifyFinding(roundTrip(saved)));
  const shifted = make(tie, drift, { registration: "same-world" });
  assert.equal(shifted.probeVolume(selection.position).vertex, 1);
  assert.throws(() => shifted.captureFinding(selection), /stored grid/);
  assert.throws(() => shifted.verifyFinding({ ...saved, vertex: 1, scalar: 1, vertexWorldMM: [1.5,1,1] }), /stored grid/);
});
