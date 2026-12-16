# Dense displacement fields

Supply a registration computed by the host or its imaging pipeline. BrainBrowser
uses it for physical point mapping, reslicing and paired findings. The host
must establish coordinate conventions, direction and registration quality.

## Grid and displacement convention

For input world point `p` in millimetres, the mapped point is
`p + d(inverse(affineMM) × p)`. The field's affine maps grid nodes to input
world millimetres. The grid can be coarser than either image, reflected,
permuted, sheared or oblique. Each vector contains world displacements in
RAS-positive millimetres, independent of grid spacing and orientation.
Convert absolute coordinate maps, voxel displacements or LPS vectors and
their grid conventions before calling the library.

`vectorsMM` is a `Float32Array` or `Float64Array` of finite, interleaved
components. Node `(i, j, k)` starts at `3 * (i + nx * (j + ny * k))`.
An optional `Uint8Array` named `valid` holds one 0 or 1 per node. Construction
copies the inputs once and retains 12 or 24 bytes per node plus one byte
when masked. Reuse the field for all probes and planes.

```js
import { createComparison, createDisplacementField, reslice } from "@brainbrowser/geometry";

// On the unit cube, x' = x + yz. Only nodes with y = z = 1 move.
const vectorsMM = new Float32Array(24);
vectorsMM[18] = vectorsMM[21] = 1;
const aToB = createDisplacementField({
  dimensions: [2, 2, 2],
  affineMM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]],
  vectorsMM
});
const registration = { deformation: { id: "example", revision: "1" }, aToB };
const point = aToB.map([0, 0.5, 0.5]); // [0.25, 0.5, 0.5]

// imageA and imageB are the host's two volumes.
const comparison = createComparison(imageA, imageB, { registration });
const result = comparison.probe({
  from: "a", position: { space: "worldMM", xyz: [0, 0.5, 0.5] },
  frameA: 0, frameB: 0
});
const slice = reslice(imageB, {
  origin: [0, 0, 0.5], column: [0.5, 0, 0], row: [0, 0.5, 0], width: 3, height: 3
}, { registration, from: "a", frame: 0, interpolation: "linear" });
```

## Direction and missing data

Supply `aToB`, `bToA`, or both. Each field can have its own input grid.
An inverse generally requires a separate computation. For example,
`x' = 2x + yz` has inverse `x = (x' - yz)/2`. Negating the forward
displacements at the same grid coordinates would give incorrect points.
The library does not estimate or certify an inverse.

The field always uses trilinear interpolation. A point outside the closed
node grid or touching a masked node with positive weight returns `null`.
Exact grid coordinates tolerate inversion roundoff within 1e-10 grid units.
Comparison reports `outside-deformation` for unavailable support and
`missing-direction` for an absent direction. The initiating sample remains
available when its own position and frame are valid.

For reslicing, `from` identifies the plane's target world and defaults to
`"a"`. Every target pixel is mapped into the sampled image. Choose nearest
for labels or linear for continuous scalar values. Unsupported pixels carry
`valid = 0` and `data = NaN`. Requesting an absent direction throws before
resampling. Same-world and affine registrations retain the precomputed
plane steps.

## Portable paired findings

Assign the complete directed registration a stable opaque `id` and immutable
`revision`. Change the revision whenever a grid, mask, direction or vector
changes. The saved registration contains only `{ deformation: { id, revision } }`.
The host must resolve that reference using an independently trusted source.

`capturePairedFinding` maps the snapped anchor and checks the nearest partner
on the other grid. `parsePairedFinding` can validate the decoded record but
cannot establish the nonlinear link from its reference alone. Before moving
either viewer, call `verifyPairedFinding` with both live images, current
source revisions and the trusted live registration. Verification checks both
voxel indices and values after mapping from the saved anchor side. An exact
match at a single landmark cannot authenticate a whole displacement field.

The analytical tests in [deformation](../../test/deformation.test.mjs),
[comparison](../../test/comparison.test.mjs), [reslicing](../../test/reslice.test.mjs)
and [paired findings](../../test/paired-finding.test.mjs) run in the default suite.
