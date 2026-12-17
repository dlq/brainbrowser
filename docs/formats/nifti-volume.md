# Reading coordinates and values from a loaded NIfTI-1 volume

Build the [geometry modules](../../src/geometry) with `npm run build:geometry` from
`test/`. Import the helper in a host module and pass it a volume from the
updated [NIfTI-1 loader](../../src/brainbrowser/volume-viewer/volume-loaders/nifti1.js).
The host must serve the generated modules as JavaScript.
Hosts using the [local ESM package](../../src/geometry/README.md) can import
the same function from `@brainbrowser/geometry` or `@brainbrowser/geometry/nifti-volume`.

```js
import { createNiftiGeometry } from "./build/geometry/nifti-volume.mjs";

BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, volume => {
  const image = createNiftiGeometry(volume);
  const point = { space: "storedVoxel", xyz: [1, 2, 3] };
  const { worldMM, rasVoxel } = image.locate(point);
  const firstValue = image.sample(point);
  const lastValue = image.sample(point, image.frames - 1);
});
```

The helper reads the existing scalar buffer synchronously. It leaves the
cursor, frame, legacy header ordering and display settings untouched.
Release references to the helper with the volume, since the sampler holds
its data buffer. Older bundles that omit the metadata fail explicitly.

## Coordinate and sampling contract

- `volume.header.nifti` contains the three stored file dimensions, original
  `xyztUnits` byte, sform and qform codes and decoded matrices when present.
  `qform.qfac` retains the file value. The expansion includes the sign of
  qfac, spatial spacing and offsets even if sform is also present. Both
  readers accept qfac −1, 0 (treated as +1) and +1. They leave the qform
  unavailable if the quaternion vector is nonfinite or its squared length
  exceeds 1 by more than 10⁻⁶. Both select only space codes 1 through 5.
  The classic reader retains the decoded metadata for unknown positive codes.
- The classic panels, `voxelToWorld` and `worldToVoxel` now use millimetres
  for NIfTI files that declare metres, millimetres or micrometres. Remove any
  extra conversion in host code. The matrices in `header.nifti` keep their
  file units. With unknown units or spacing alone, classic display coordinates
  still work locally. Use the typed helper to check whether `worldMM` exists
  before synchronizing scans.
- The image offset must be a multiple of 16, at least 352 bytes, or 368
  when the extension flag is set. The classic loader now rejects offsets
  into the header and extension indicator instead of adjusting them.
- Inspect `image.transform` for [selection and validity](nifti-affine.md).
  The default preference is `"auto"`. Use `createNiftiGeometry(volume, "qform")`
  or `"sform"` to require one transform. Explicit selection affects only
  this helper. A different choice can yield a different physical readout
  from the existing panels.
- `image.locate(position)` accepts zero-based `storedVoxel`, `rasVoxel`
  or physical `worldMM`. Check `image.diagnostics` and `image.transform.diagnostics`
  before offering controls. Missing units disable world navigation.
  Without a valid form only stored navigation remains. Unavailable output
  coordinates are null and requests in an unavailable space throw.
- `image.sample(position, frame)` uses the nearest stored voxel and returns
  null outside the spatial bounds. A zero signal remains a valid value.
  Frames are zero-based. The default is frame 0, independent of the legacy
  viewer's current frame. Noninteger or out-of-range indices throw RangeError.
  Values already include the loader's intensity scaling. A zero slope
  disables scaling and ignores the intercept. Active scaling requires
  finite fields. The classic loader keeps the source type for identity
  scaling. For other active transforms it uses a `Float32Array` when all
  finite scaled values fit exactly, otherwise a `Float64Array`. Allow for
  up to eight bytes per sample in addition to the source bytes, or use
  the [typed reader](nifti-codec.md) to scale on demand.
- `volume.header.nifti.displayTransform` reports the legacy display choice
  (`"sform"`, `"qform"` or `"spacing"`). Classic NIfTI and MGH panels
  score all six [axis assignments](nifti-affine.md) using normalized columns.
  Oblique axes can point mostly along the same world direction. The panels
  keep the whole affine, including shear, even when assignments tie.
  `volume.header.orientation_ambiguous` flags a layout that cannot identify
  unique RAS voxel axes. Use stored indices or physical coordinates in that
  case. The typed helper returns no RAS indices for an ambiguous orientation.
  An unusable affine falls through to the next form and then to a spacing-only
  display. Spacing alone never grants the helper a physical coordinate system.

## One reflected and permuted voxel

The [webview fixture](../../test/vscode/run.mjs) stores a 5 × 7 × 4 grid.
Increasing the second stored index moves left. Increasing the first moves
anterior. The affine maps centres to millimetres.

```text
                     stored (i, j, k) = (1, 2, 3)
                            /                  \
      signed permutation   /                    \  full affine
                          v                      v
          RAS (6 − j, i, k)                  world (10 − 3j, 20 + 2i, 30 + 4k)
                 (4, 1, 3)                         (4, 22, 42) mm
```

To return from world mm, compute `i = (y − 20) / 2`,
`j = (10 − x) / 3` and `k = (z − 30) / 4`. At frame 3, the fixture's
`1000t + 100k + 10j + i` gives **3321**. The stored flat index across
frames is `1 + 5 × (2 + 7 × (3 + 4 × 3)) = 536`. A display flip leaves
all three coordinate readouts and that sample unchanged. For an oblique
image use the true inverse of its selected affine.

## Integration checks

Use the [synthetic fixture](../../test/nifti1-fixture.js) in each browser page.
With dimensions (5,7,4), spacing (2,3,4), four frames and intensity
1000t + 100k + 10j + i, stored (1,2,3) gives 321 on frame 0 and 3321 on
frame 3. With an identity quaternion, qfac −1 and offset (10,20,30) the
same point is (12,26,18) mm. A positive diagonal sform at that offset
instead gives (12,26,42) mm. Test both forms together, explicit selection,
a singular sform with a valid qform, missing forms and absent spatial units.

For the bundled functional and structural NIfTI samples, compare the first
and last frames at five evenly spaced voxel centres per axis, including the
edges. Use `volume.getIntensityValue(k, j, i, frame)` as the existing
loader's reference for stored (i,j,k). Verify that sampling the corresponding
RAS and world positions returns the same value when those spaces are available.
