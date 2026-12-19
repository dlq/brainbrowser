// SPDX-License-Identifier: AGPL-3.0-or-later
// Check public sample() in stored and closest-RAS order, including every frame.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { decodeMgh, decodeNifti } from "../../build/geometry/index.mjs";
import demos from "../nifti-reference/nibabel.json" with { type: "json" };

if (process.argv.length !== 3) throw Error("Pass the scratch directory used by samples.py");
const scratch = process.argv[2];
const json = path => JSON.parse(readFileSync(join(scratch, path), "utf8"));
const { tools: { python, nibabel, numpy }, images: expected } = json("samples.json");
const atlas = json("atlas/reference.json").sources;
const cortex = json("cortex/cortex.json").sources;
const models = fileURLToPath(new URL("../../examples/models/", import.meta.url));
// No path or decoder comes from the supplied JSON. Never pass with a partial set.
const files = [
  ...["structural", "functional"].map(key => [models, key + ".nii", demos[key].sha256]),
  ...["res-01_T1w", "sym", "res-02_T2w", "res-01_label-WM_probseg"].map(key =>
    [join(scratch, "atlas"), key + ".nii.gz", atlas[key]]),
  ...["brain.mgz", "ribbon.mgz"].map(key => [join(scratch, "cortex"), key, cortex[key]])
];
assert.deepEqual(Object.keys(expected).sort(), files.map(([, name]) => name).sort(), "Expected all eight inputs");

function check(image, name, space) {
  const label = name + " " + space;
  const [nx, ny, nz] = space === "storedVoxel" ? image.dimensions : image.rasDimensions;
  const ref = expected[name][space];
  const shape = [nx, ny, nz, image.frames];
  assert.deepEqual(shape, ref.shape, label + " shape");
  const hash = createHash("sha256");
  const slice = Buffer.alloc(nx * ny * 8);
  const point = { space, xyz: [0, 0, 0] };
  for (let t = 0; t < image.frames; t++) {
    for (let z = 0; z < nz; z++) {
      point.xyz[2] = z;
      for (let y = 0; y < ny; y++) {
        point.xyz[1] = y;
        for (let x = 0; x < nx; x++) {
          point.xyz[0] = x;
          const value = image.sample(point, t);
          if (!Number.isFinite(value)) throw Error(label + " missing or nonfinite sample at " + [x, y, z, t]);
          slice.writeDoubleLE(value === 0 ? 0 : value, (y * nx + x) * 8);
        }
      }
      hash.update(slice);
    }
  }
  const sha256 = hash.digest("hex");
  assert.equal(sha256, ref.sha256, label + " samples");
  return { shape, sha256 };
}

const images = {};
let total = 0;
for (const [directory, name, pinned] of files) {
  const bytes = readFileSync(join(directory, name));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), pinned, name + " source");
  assert.equal(expected[name].source, pinned, name + " reference");
  const raw = name.endsWith("gz") ? gunzipSync(bytes, { maxOutputLength: 64 * 1024 ** 2 }) : bytes;
  const image = name.endsWith(".mgz") ? decodeMgh(raw) : decodeNifti(raw);
  images[name] = {
    source: pinned,
    storedVoxel: check(image, name, "storedVoxel"),
    rasVoxel: check(image, name, "rasVoxel")
  };
  total += image.dimensions.reduce((n, d) => n * d, image.frames);
}
assert.equal(total, 91962338);
// Emit only the agreed hashes, dimensions and tool versions after every check succeeds.
console.log(JSON.stringify({
  status: "verified", tools: { python, nibabel, numpy, node: process.version }, samplesPerOrder: total, images
}, null, 2));
