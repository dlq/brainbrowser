# Check diffusion directions against the scanner and QSIPrep

Use the [Python environment and geometry build](README.md#reproduce)
from the atlas checks. From the repository root, run the following with
the same virtual environment. No atlas or complete scan is required.

```sh
"$scratch/env/bin/python" -I test/registration/diffusion.py "$scratch/diffusion" --download
node test/registration/diffusion.mjs "$scratch/diffusion"
```

The [reference generator](diffusion.py) downloads three tables from
the [CC0 acquisition derivatives](https://github.com/dfsp-spirit/sub-01-derived/tree/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/qsiprep/sub-01/dwi)
and the [original gradient table](https://github.com/dfsp-spirit/sub-01/tree/165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi).
It also requests the first 512 bytes of the compressed NIfTI file and
bytes 3104–18533 of three [Siemens mosaics](https://github.com/dfsp-spirit/sub-01/tree/165428dea0eae88536063894af68686bea686c1c/raw/sub-01).
The [registration job](../../.github/workflows/atlas.yml) uses the same
commands. The requests total about 69 KiB and require HTTP range support.
Every table and byte range is pinned by commit and SHA-256 digest.
Omit `--download` to repeat offline. Keep the inputs and derived JSON
outside the repository. See the [dataset record](https://doi.org/10.5281/zenodo.22697454),
[license](https://github.com/dfsp-spirit/sub-01-derived/blob/2c40f9587990324ca13cc750854df89b275d0768/LICENSE)
and [QSIPrep paper](https://doi.org/10.1038/s41592-021-01185-5).

## Signed scanner directions

Match all 72 input gradients in the QSIPrep confounds to the original
`.bvec` before normalization. NiBabel reads the original NIfTI header.
Its spatial matrix is diagonal with entries −2, 2, 2 mm, giving left,
anterior, superior (LAS) axes. Its negative determinant means the
[BIDS first-axis inversion](https://bids-specification.readthedocs.io/en/stable/modality-specific-files/magnetic-resonance-imaging-data.html#required-gradient-orientation-information)
does not apply.

Check the first three diffusion-weighted frames against independent
[Siemens scanner directions](https://github.com/rordenlab/dcm2niix/blob/8282dbf7d37d34b29ef008061622a44077e24707/Siemens/README.md).
Verify the instance numbers, head-first supine position, axial image
orientation, slice normal and b-values. NiBabel reads the signed
`DiffusionGradientDirection` fields in the
[CSA headers](https://nipy.org/nibabel/dicom/siemens_csa.html).
The three directions span all three axes. For this acquisition the scanner
uses left, posterior, superior (LPS) axes. Convert each reordered input
from LAS to LPS with `[x, -y, z]` and compare by original frame ID.
The largest component difference was 1.66 × 10⁻⁷ against a 10⁻⁶ limit.
This basis change is separate from BrainBrowser's proper rotations.

## Motion and handedness

1. Read the input gradients, b-values and rotation parameters from the
   [confounds table](https://github.com/dfsp-spirit/sub-01-derived/blob/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/qsiprep/sub-01/dwi/sub-01_desc-confounds_timeseries.tsv).
   Match all 72 b-values to the final `.bval`. Normalize nonzero gradients
   in the input and final ACPC `.bvec`. Eight baselines stay at zero.
2. Use SciPy's extrinsic `xyz` rotations in radians, equivalent to
   `Rz Ry Rx` on column vectors. This convention gave the closest agreement
   among axis orders and signs tested on this acquisition. It is specific
   to this check. Hosts supply explicit rotation matrices to BrainBrowser.
3. The [JavaScript check](diffusion.mjs) permutes the frames and reverses
   the motion table. It checks each result of `rotateDiffusionByFrame`
   against the original frame ID, b-value and SciPy components within 10⁻¹².
4. Compare all 2,016 distinct pairs of nonzero directions with the
   published QSIPrep 26.0.0 output. Require absolute differences in dot
   products below 5 × 10⁻⁵. Omitting correction or shifting the motion
   table by one acquisition must each exceed ten times that tolerance
   on at least one pair.
5. [QSIPrep restores LPS axes after eddy](https://github.com/PennLINC/qsiprep/blob/4409bd9d111fc403880c01921c17190e4964c88f/qsiprep/workflows/dwi/fsl.py#L200-L206).
   Apply the same LAS-to-LPS basis change to the corrected directions.
   Compare all 41,664 signed scalar triple products with NumPy determinants
   of the published ACPC directions in acquisition order. A common proper
   rotation preserves these values. A reflection negates them.

On this input the largest dot product differences were approximately 0.0000255
after correction, 0.0401 without correction and 0.00498 after a one-frame
shift. The maximum triple product error was 0.0000296, below the same
0.00005 threshold. Reflecting one axis increased it to 1.998, above the
required 1.5. These thresholds are regression limits for this acquisition.

## What remains unverified

The absolute rotation into ACPC space remains unknown. The derivative
includes an anatomical-to-ACPC transform, but omits the separate
[DWI reference-to-anatomy registration](https://github.com/PennLINC/qsiprep/blob/4409bd9d111fc403880c01921c17190e4964c88f/qsiprep/workflows/dwi/resampling.py#L210-L240)
used for the gradients. Component-wise verification in ACPC requires that
transform or an independent equivalent. No rotation is fitted to the
published directions. The confounds and final gradients come from one
processing run and cannot verify the physical accuracy of its head
motion estimates.

A separate [image-only check](absolute.md) registers the two unweighted
baseline volumes and applies the estimated net rotation to all 64 signed
directions. The recovered directions can be tested even while exact
transform provenance remains open.
