# BrainBrowser geometry

Experimental ESM for sampling scalar images and mapping stored
voxels, RAS-oriented voxels and world points. The private package name
`@brainbrowser/geometry` is a local development identifier. No npm scope or
name reservation is assumed. The package has no runtime dependencies.

If you already use the viewer, import these functions from
`@brainbrowser/viewer/geometry`. Install this standalone package for
a browser-free application. Its offline API reference is included at
`node_modules/@brainbrowser/geometry/dist/api.html`.

## Install in an ESM consumer

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser/build/geometry/brainbrowser-geometry-0.0.0-dev.38.tgz
```

```js
import { createVoxelGeometry, selectNiftiAffine } from "@brainbrowser/geometry";

const transform = selectNiftiAffine({
  xyztUnits: 10,
  sform: { code: 1, matrix: [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]] }
});
const geometry = createVoxelGeometry([32, 40, 24], transform);
const point = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
// point.storedVoxel is [17, 30, 8]. point.worldMM is [-107, -16, -12].
```

Use `point.nearestStoredVoxel` to select a sample. Exact half ties go
toward the higher stored index, even for a reversed RAS axis. Rounding
`point.storedVoxel` yourself can lose the distinction between a tie and
its immediate neighbour when a reflection subtracts a fractional index.

With a NIfTI-1 volume from this fork's loader, inspect the location and
read the same voxel throughout a scan without moving the viewer cursor.

```js
import { createNiftiGeometry } from "@brainbrowser/geometry";

const image = createNiftiGeometry(volume);
const selection = { space: "storedVoxel", xyz: [1, 2, 3] };
const location = image.locate(selection);
const signal = Array.from({ length: image.frames }, (_, t) => image.sample(selection, t));
```

Inspect `image.transform.selected` and `image.transform.diagnostics`
before linking views. This package reads the decoded scalar buffer.
The classic viewer and its file decoders are separate. For uncompressed scalar
NIfTI-1 and NIfTI-2, choose direct decoding, sequential preview or paged reads.

Import individual modules through the `/affine`, `/nifti-affine`, `/nifti-volume` and
`/voxel-geometry` subpaths. Browser applications can use a bundler or
serve the compiled directory intact and import `index.mjs` directly.
TypeScript applications can use NodeNext or bundler module resolution.
Check for unavailable physical coordinates or missing samples before use.

## Build and test from the BrainBrowser repository root

Use Node 24 with npm 11. The package has its own lockfile and TypeScript
7.0.2 compiler. No root dependency install or global CLI is required.

```sh
npm ci --prefix src/geometry --ignore-scripts
npm test --prefix src/geometry
npm run pack:local --prefix src/geometry
```

The test runs npm pack, installs the tarball offline in a temporary consumer,
checks the source, maps, declarations and license, then runs a JavaScript
example and compiles a strict TypeScript client. The last command retains
`build/geometry/brainbrowser-geometry-0.0.0-dev.38.tgz` for local use.
The package build writes to `src/geometry/dist`. The separate browser test
build can continue to emit modules into `build/geometry`.

## Other scalar sources

All decoded images implement `ScalarImage`. The geometric mapping, sample
lookup, measurement, session and finding APIs use this common type.

- `decodeMgh(bytes)` borrows an uncompressed big-endian MGH v1 byte view
  with explicit scanner geometry. Pass its `surfaceToWorld` to
  `createSurfaceLink` for the matching reconstruction's surface RAS vertices.
- `createClassicImage(volume, { units: "mm" })` borrows a decoded scalar
  MINC or DICOM volume. Confirm millimetres first. Its stored tuple follows
  the classic header order even when the last axis varies fastest.
  DICOM padding yields null. Intensity samples retain modality units.
- `createScalarImage({ dimensions, affineMM, frames, read })` adapts a
  synchronous host decoder with a stored-to-RAS affine in millimetres.
  `read` receives the flat index `i + nx * (j + ny * (k + nz * frame))`.
  It returns a number or null for unavailable data. Keep the source valid
  for the image lifetime. Changing the source requires a new revision.

## Research review

The root exports also include `/viewer-state`, `/finding` and `/comparison` APIs.
Supply a host-issued source ID and revision when capturing or reopening a
measurement. Validate a finding against an independently resolved, authorized
image before applying the returned state.

```js
import { captureViewerState, captureFinding, verifyFinding, createComparison } from "@brainbrowser/geometry";

const state = captureViewerState(image, { source, position: selection, frame: 0 });
const record = captureFinding(image, source, state, "Compare this point");
const verified = verifyFinding(image, source, JSON.parse(JSON.stringify(record)));

// Only use this declaration for scans known to share a physical frame.
const pair = createComparison(image, otherImage, { registration: "same-world" });
const result = pair.probe({ from: "a", position: selection, frameA: 0, frameB: 0 });
```

Check `result.linked` and each side's `reason`. A signed difference requires
explicit `commonUnits: true`. Treat notes and spatial measurements as sensitive.
The library does not store records, grant access or infer registration.

## Additional subpaths

Each module is also exported by the package root. The examples in the
repository's `docs/` directory use the same contracts as the installed clients.

| Module | Use |
| --- | --- |
| `/paired-finding` | Capture both states and samples. Verify them against independently supplied source revisions, registration, intensity policy and any visible label map. |
| `/reslice` | Sample a bounded physical plane with `reslice`, or only requested voxel centres with `createGridSampler`. The two paths share their interpolation and registration rules. |
| `/qc` | Measure landmark residuals by ID, combine aligned planes with checkerboard tiles or signed differences, and extract inside label boundaries. |
| `/measurement` | Generate a deterministic report of a sampled voxel centre, transform, diagnostics and requested frames in Node or a browser. |
| `/nifti-codec` | Decode a borrowed uncompressed single-file scalar NIfTI-1 or NIfTI-2 buffer with either byte order, scaling, sform and qform support. |
| `/progressive` | Open a series on demand with `openNiftiSeries` and a fixed page budget, or use `loadProgressiveNifti` to preview then retain the whole image. Both require usable world geometry. |
| `/deformation` | Apply a supplied directed displacement field in world millimetres, including optional validity masks. Supply the reverse field separately. |
| `/temporal` | Preserve each bin's extrema with frame indices and align a selected frame with motion, confounds and events. |
| `/acquisition` | Probe registered variants with parameter units. Validate and reorder diffusion gradients, then rotate together or by original frame ID. |
| `/surface-finding` | Use `createSurfaceReview` to save and verify a registered vertex, scalar, volume voxel and frame. `parseSurfaceFinding` checks the JSON structure before host resolution. |
| `/surface-link` | Link a registered mesh vertex to a volume sample and find the nearest vertex for a volume cursor within an explicit distance. |

```js
import { createGridSampler, reslice, measureVoxel } from "@brainbrowser/geometry";

// The host has verified that the anatomy and labels share a world frame.
const labelAt = createGridSampler(image, labels, {
  registration: "same-world", frame: 0, interpolation: "nearest"
});
const label = labelAt([1, 2, 3]); // Stored indices on image, never on labels.

const report = measureVoxel(image, selection, [0, image.frames - 1]);
if (report.worldMM) {
  const slice = reslice(image, {
    origin: report.worldMM, column: [1, 0, 0], row: [0, -1, 0], width: 64, height: 64
  }, { registration: "same-world", interpolation: "linear", frame: 0 });
  if (slice.valid[0]) console.log(slice.data[0]);
}
```

## Forward-only inputs

For an uncompressed sequence of byte chunks without a known total length,
use `loadNiftiStream(chunks, options)` with the same `signal`, `maxBytes`,
`chunkBytes`, `maxPreviewBytes` and `maxDecodedBytes` as `loadGzipNifti`.
Each chunk must contain between one and `chunkBytes` bytes. A preview
remains provisional until exact EOF. For a native readable stream, the
loader releases the reader lock on completion and cancels an unfinished
read on failure or abort. Use `openNiftiSeries` with an immutable
range reader for a bounded resident frame or slice cache.
Use `await series.readVoxel(position, frame, signal)` for one remote
measurement. It reads only the scalar on a cache miss, preserving the
displayed pages. The frame is zero-based and the cancellation signal
is optional. Invalid locations or frames reject. Nonfinite values return
`null`. Synchronous `series.sample()` still reads resident data only.
Aborting the series rejects pending and queued reads with the abort reason.
The closed handle releases the reader and signal. New reads through that
handle fail as disposed. Open a new series to resume.

## Source and license

This package includes the TypeScript sources and compiler configuration
in the package root. See `LICENSE` for AGPL-3.0-or-later
and `NOTICE.txt` for credits, dated changes and instructions for rebuilding
from the exact source revision in the private evaluation inventory.
