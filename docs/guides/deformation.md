# Dense displacement fields

In the public example, **Rightward shift** moves the second crosshair
by a fixed distance. Both panels show the same unwarped T1 scan.

To compare different scans, supply a registration computed by the host
or its imaging pipeline. The geometry module [included in the viewer](installation.md)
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
import { createComparison, createDisplacementField, reslice } from "@brainbrowser/viewer/geometry";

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

## Measure landmark distances

Supply independent landmark observations in each image's RAS millimetres.
Use the same protocol ID on both sides. The library matches IDs even
when the lists have different orders. It preserves subvoxel coordinates.

```js
import { compareLandmarks } from "@brainbrowser/viewer/geometry";

// The field above maps this source to (0.25, 0.5, 0.5) mm.
const a = [{ id: "marker", worldMM: [0, 0.5, 0.5] }];
const b = [{ id: "marker", worldMM: [0.4, 0.5, 0.5] }];
const report = compareLandmarks(a, b, { registration, from: "a" });
// Mapped source minus observed target is (−0.15, 0, 0) mm.
console.log(report.measured, report.meanMM, report.maxMM);
```

Check the measured count and each row of `results`. Missing IDs on either
side, unavailable directions, points outside the field and nonfinite
distances have a reason and a null distance. The mean and maximum use
only measured pairs and remain null if none can be measured. Duplicate
IDs and malformed coordinates throw. Use `from: "b"` to measure in A
with a supplied inverse. Distances can differ by direction.

Landmarks used to fit the field cannot independently evaluate it. Keep
the point set, input revisions, mapping revision and direction with a
report. Decide how much disagreement is acceptable for each application.

## Independent numerical check

The [reference test](../../test/deformation-reference.test.mjs) uses a
[small synthetic field](../../test/registration/scipy.json) generated by
[NumPy and SciPy](../../test/registration/generate.py). The forward grid
has oblique axes spaced 1.25, 2.5 and 4 mm apart. SciPy interpolates the
displacements and solves `forward(p) = q` for all 12 nodes of a second
grid with permuted and reflected axes.

At those nodes the composed mapping recovers each coordinate within
1e-9 mm. Between nodes, the inverse is interpolated. Across six points
on an oblique plane, the round-trip distances are roughly 0.012 to
0.016 mm. The test compares those distances, the mapped points and the
resliced intensities with SciPy. These distances apply only to this
synthetic field. Check the supplied inverse on independent landmarks
throughout the region of interest.

The default tests read the checked-in data and require no Python.
To regenerate it from the repository root, run
`python test/registration/generate.py` with NumPy 2.5.5 and SciPy 1.18.1.

The analytical tests in [deformation](../../test/deformation.test.mjs),
[comparison](../../test/comparison.test.mjs), [reslicing](../../test/reslice.test.mjs)
and [paired findings](../../test/paired-finding.test.mjs) run in the default suite.

The separate [MNI template check](../../test/registration/README.md) exercises
a 97 × 115 × 97 displacement grid, compares a complete oblique plane with
SciPy and checks 32 pairs of independent human-rater landmarks.
