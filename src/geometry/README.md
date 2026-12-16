# BrainBrowser geometry

Experimental ESM for selecting decoded NIfTI transforms and mapping stored
voxels, RAS-oriented voxels and world points. The private package name
`@brainbrowser/geometry` is a local development identifier. No npm scope or
name reservation is assumed. The package has no runtime dependencies.

## Build and test from the BrainBrowser repository root

Use Node 24 with npm 11. The package has its own lockfile and TypeScript
6.0.3 compiler. No root dependency install or global CLI is required.

```sh
npm ci --prefix src/geometry --ignore-scripts
npm test --prefix src/geometry
npm run pack:local --prefix src/geometry
```

The test runs npm pack, installs the tarball offline in a temporary consumer,
checks the source, maps, declarations and license, then runs a JavaScript
example and compiles a strict TypeScript client. The last command retains
`build/geometry/brainbrowser-geometry-0.0.0-dev.1.tgz` for local use.
The package build writes to `src/geometry/dist`. The separate browser test
build can continue to emit modules into `build/geometry`.

## Install in an ESM consumer

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser/build/geometry/brainbrowser-geometry-0.0.0-dev.1.tgz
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
The classic viewer and file decoders are separate.

Import individual modules through the `/affine`, `/nifti-affine`, `/nifti-volume` and
`/voxel-geometry` subpaths. Browser applications can use a bundler or
serve the compiled directory intact and import `index.mjs` directly.
TypeScript applications can use NodeNext or bundler module resolution.
Check for unavailable physical coordinates or missing samples before use.
The package includes TypeScript sources and the GNU AGPL license.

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
