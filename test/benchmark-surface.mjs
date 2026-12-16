// SPDX-License-Identifier: AGPL-3.0-or-later
// Run after npm run build:geometry --prefix test.
import assert from "node:assert/strict";
import { cpus } from "node:os";
import { denseMesh } from "../examples/review/dense-mesh.mjs";
import { createSurfaceLink } from "../build/geometry/surface-link.mjs";
import { createVoxelGeometry } from "../build/geometry/voxel-geometry.mjs";

const mesh = denseMesh();
const n = mesh.vertices.length / 3;
const cutoff = 5;
const volume = {
  ...createVoxelGeometry([201, 201, 201], {
    affine: [[1, 0, 0, -100], [0, 1, 0, -100], [0, 0, 1, -100]], units: "mm"
  }),
  frames: 1, sample: ({ xyz: [i, j, k] }) => i + 201 * (j + 201 * k)
};
// Reproducible mixture of near-surface and distant cursor points.
let seed = 41;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
const queries = Array.from({ length: 256 }, (_, i) => {
  const first = Math.floor(random() * n) * 3;
  const xyz = [0, 1, 2].map(k => i % 4 === 0 ?
    180 * random() - 90 : mesh.vertices[first + k] + 6 * random() - 3);
  return { space: "worldMM", xyz };
});

const start = performance.now();
const link = createSurfaceLink(mesh, volume, { registration: "same-world", maxDistanceMM: cutoff });
const buildMS = performance.now() - start;

function exhaustive({ xyz: [x, y, z] }) {
  let distanceMM = Infinity, vertex = null;
  const points = mesh.vertices;
  for (let i = 0; i < points.length; i += 3) {
    const d = Math.hypot(points[i] - x, points[i + 1] - y, points[i + 2] - z);
    if (d < distanceMM) { distanceMM = d; vertex = i / 3; }
  }
  return { vertex: distanceMM <= cutoff ? vertex : null, distanceMM };
}
function measure(probe) {
  for (const query of queries.slice(0, 16)) probe(query);
  const times = [];
  const results = queries.map(query => {
    const t = performance.now();
    const hit = probe(query);
    times.push(performance.now() - t);
    return hit;
  });
  times.sort((a, b) => a - b);
  return { results, ms: { median: times[127], p95: times[243], total: times.reduce((a, b) => a + b) } };
}

const indexed = measure(query => link.probeVolume(query));
const scan = measure(exhaustive);
for (let i = 0; i < queries.length; i++) {
  assert.equal(indexed.results[i].vertex, scan.results[i].vertex);
  assert.ok(Math.abs(indexed.results[i].distanceMM - scan.results[i].distanceMM) < 1e-12);
}
console.log(JSON.stringify({
  node: process.version, platform: process.platform, cpu: cpus()[0].model,
  vertices: n, triangles: mesh.indices.length / 3, queries: queries.length,
  linked: indexed.results.filter(result => result.linked).length,
  cutoffMM: cutoff, indexBytes: 5 * n, buildMS,
  fullProbeMS: indexed.ms, exhaustiveSearchOnlyMS: scan.ms
}, null, 2));
