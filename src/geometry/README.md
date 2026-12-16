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
`build/geometry/brainbrowser-geometry-0.0.0-dev.0.tgz` for local use.
The package build writes to `src/geometry/dist`. The separate browser test
build can continue to emit modules into `build/geometry`.

## Install in an ESM consumer

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser/build/geometry/brainbrowser-geometry-0.0.0-dev.0.tgz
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

Import individual modules through the `/affine`, `/nifti-affine` and
`/voxel-geometry` subpaths. Browser applications can use a bundler or
serve the compiled directory intact and import `index.mjs` directly.
TypeScript applications can use NodeNext or bundler module resolution.
Check for unavailable physical coordinates or missing samples before use.
The package includes TypeScript sources and the GNU AGPL license.
