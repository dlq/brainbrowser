# Experimental voxel geometry and NIfTI transform selection

Select a point in the public example and switch between **Neurological**
and **Radiological**. The axial and coronal views flip left to right
while the stored indices and world coordinates stay fixed.
The code below uses a synthetic grid to show how axis order affects
those indices.

The experimental [selector](../../src/geometry/nifti-affine.mts) works on decoded matrices, before conversion to MINC-style axis order. It has no dependency on a DOM or rendering engine. For a loaded NIfTI-1 image, [createNiftiGeometry](nifti-volume.md) uses both transforms decoded by the loader.

Build from the repository root with `npm ci --prefix test --ignore-scripts` and `npm run build:geometry --prefix test`. The [strict TypeScript configuration](../../src/geometry/tsconfig.json) emits browser-compatible ES modules, source maps and declarations into the local `build/geometry/` directory. It leaves the classic scripts and versioned bundles untouched.

```js
import { selectNiftiAffine } from "./build/geometry/nifti-affine.mjs";
import { createVoxelGeometry } from "./build/geometry/voxel-geometry.mjs";

const transform = selectNiftiAffine({
  xyztUnits: 10,
  sform: { code: 1, matrix: [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]] }
});
const geometry = createVoxelGeometry([32, 40, 24], transform);
const point = geometry.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
// point.storedVoxel is [17, 30, 8], point.worldMM is [-107, -16, -12].
```

## Selecting a transform

Each optional form takes its own numeric code and a matrix mapping **stored voxel centres** to world coordinates in the original spatial units. Supply the qform as an already expanded matrix including qfac, voxel spacing and offsets. Matrices use nested rows, three or four rows by four columns, and multiply column vectors. The homogeneous last row defaults to `[0, 0, 0, 1]`.

- `selectNiftiAffine(header, "auto")` prefers valid sform, then valid qform. The default is `"auto"`. An explicit `"sform"` or `"qform"` request never switches spaces. Inspect `selected` for the chosen name or null and `diagnostics` for warnings.
- `sform` and `qform` each report the code, validity, reason and a matrix when usable. Code 0 or omission means missing. Codes 1 through 5 are recognized. The [NIfTI reference header](https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h#L1117-L1215) defines the space codes and the low three spatial bits of `xyzt_units`.
- `affine` preserves the selected matrix. Use `affineMM` and `inverseMM` for physical navigation. Both are null if the selection, units or converted matrix are unusable. Keep index navigation available. `units` is the original spatial unit (`m`, `mm`, `µm` or null).
- `conflict` is null unless both forms are valid. It reports a numerical difference above a per-coefficient tolerance of 10⁻⁶ mm plus 10⁻⁶ relative to the larger magnitude. If units are unknown the absolute term uses raw units. Differing codes and differing matrices have separate warnings. Neither agreement nor common space codes establish registration between images.

[validateAffine(matrix)](../../src/geometry/affine.mts) independently checks shape, finiteness and affine structure. It returns frozen copies of the 4 × 4 matrix and inverse, or null for both alongside an invalidity reason. It uses partial pivoting to distinguish [nearly parallel directions](../../test/nifti-affine.test.mjs) from [dependent rows](../../test/nifti-codec.test.mjs). It rejects singular linear blocks, infinity-norm condition numbers over 10¹² and nonfinite inverses. The threshold and comparison tolerances are initial implementation choices. They do not prescribe NIfTI file validity.

Hosts with decoded matrices from other formats can call `toMillimeters(checked.matrix, units)` from the same module after `checked = validateAffine(matrix)`. It scales all three world rows, including translation, and returns a new validation result. A missing matrix or unsupported units return null.

## Locating points

[createVoxelGeometry](../../src/geometry/voxel-geometry.mts) accepts positive integer dimensions in file order and the selector's result or a host-supplied `{ affine, units }`. Supply an affine whose world axes point right, anterior and superior. Convert other conventions before calling. The geometry keeps an immutable copy and never rearranges image data.

- `storedVoxel` uses zero-based file indices. Legacy NIfTI-1 `getIntensityValue` takes these in reverse order (k, j, i) followed by the frame. Other loaders may use a different order.
- `rasVoxel` reorders and reverses indices with `length − 1 − index`. The algorithm scores all six one-to-one assignments by the sum of absolute normalized axis components. If the two best scores differ by at most 10⁻⁶ or a selected component has magnitude at most 10⁻⁶, it reports `ambiguous-orientation` and returns no RAS readout. This is a conservative policy for this prototype. Oblique images retain their original grid.
- `worldMM` uses the full affine and its inverse. Missing units disable this space. An invalid or missing transform leaves only stored indices. Inspect the selector's diagnostics for form-specific reasons. A request in an unavailable space throws a RangeError.
- `locate` preserves fractional positions. Only `nearestStoredVoxel` rounds, with half ties toward increasing stored indices. It is null if the nearest sample falls outside the image. A null coordinate is distinct from a measured zero.

## Tests

From the repository root run `npm test --prefix test` after [browser setup](../../test/README.md). Strict consumer tests compile against emitted declarations. The Node tests cover the transform selection policy and 5,760 voxel centres across all 48 signed axis permutations. The [navigation test](../../test/verify-navigation.mjs) reads geometry from real loader callbacks for a synthetic 32 × 40 × 24 × 8 phantom, checking forward positions, cursor selection and eight signal samples. It also covers transform conflicts, fallback and scaling in both source and bundled viewers.
