# Independent NIfTI landmarks

The [Node test](../nifti-reference.test.mjs) checks the typed reader
against [NiBabel output](nibabel.json) for the two existing demo images.
It runs with the default unit suite. From a checkout with the test
dependencies installed, run just this check with

```sh
npm run build:geometry --prefix test
node --test test/nifti-reference.test.mjs
```

The test checks each file's SHA-256 before decoding. It reads the working
tree directly, so a source archive needs no Git history. If a file is
absent in a sparse checkout, it tries that file's local `HEAD` blob with
lazy fetching disabled. Missing blobs and changed digests fail the check.
The default suite needs neither Python nor downloads for this reference.

## What the numbers mean

| Existing file | Stored grid | Scalar type | Axes | Zero-based frames sampled |
| --- | --- | --- | --- | --- |
| `structural.nii` | 176 × 256 × 256 | float32 | RAS | 0 |
| `functional.nii` | 64 × 64 × 36 | int16 | LAS | 0, 1, 68, 135, 136 |

Each image has three corner points and five interior points. NiBabel
supplies the coded sform and qform, spatial and temporal units, mapping
between stored and canonical indices, and scaled values. Both headers
specify millimetres and seconds. The 3D image has no frame timing. For
the 4D image NiBabel reports a 2.5-second step from the fourth zoom and
a zero-second offset from `toffset`. Frame 136 therefore has header time
340 seconds. The test checks both the complete and paged APIs against
those header values. It does not validate scanner clocks or playback speed.

Both images have oblique transforms. For the functional image the stored
voxel `[32, 32, 18]` maps to RAS index `[31, 32, 18]`. Its frame-zero
value is 1134. At the far corner the two coded transforms differ by about
0.000076 mm. The test compares the default sform and explicit qform with
their respective NiBabel results. Coordinates and matrix entries are
rounded to ten decimal places in the reference and checked to an absolute
tolerance of 1e-8. All 48 frame-specific values and discrete indices must
match exactly, including samples read from paged slices.

These are numerical landmarks on two stored grids. They provide no
evidence about patient identity, anatomical correspondence, scanner
calibration, registration between images or permission to redistribute
the scans. Keep synthetic geometry tests for cases these files lack.

## Reproduce the reference

Run the [generator](generate.py) in an isolated Python environment.
For example, from the checkout root with `uv` and Python 3.14 available,
compare the regenerated JSON directly to the checked-in file.

```sh
uv run --isolated --no-project --no-cache --python 3.14 \
  --with numpy==2.5.5 --with nibabel==5.5.0 --with packaging==26.4 \
  python -I test/nifti-reference/generate.py | cmp - test/nifti-reference/nibabel.json
```

The generator only opens the two pinned files in `examples/models/`.
It rejects an unexpected digest before invoking NiBabel. Its output
contains hashes, numerical geometry, units and sparse scalar observations.
It omits image buffers, header text, paths and extensions.
