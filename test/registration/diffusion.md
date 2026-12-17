# Check diffusion directions against QSIPrep

Use the [Python environment and geometry build](README.md#reproduce)
from the atlas checks. From the repository root, run the following with
the same virtual environment. This check needs no atlas or scan files.

```sh
"$scratch/env/bin/python" -I test/registration/diffusion.py "$scratch/diffusion" --download
node test/registration/diffusion.mjs "$scratch/diffusion"
```

The [reference generator](diffusion.py) downloads three small tables from
the [CC0 acquisition derivatives](https://github.com/dfsp-spirit/sub-01-derived/tree/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/qsiprep/sub-01/dwi).
It checks the Git revision's SHA-256 file digests before processing.
Omit `--download` to repeat offline. Keep the inputs and derived JSON
outside the repository. See the [dataset record](https://doi.org/10.5281/zenodo.22697454),
[license](https://github.com/dfsp-spirit/sub-01-derived/blob/2c40f9587990324ca13cc750854df89b275d0768/LICENSE)
and [QSIPrep paper](https://doi.org/10.1038/s41592-021-01185-5).

## What the comparison measures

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

On this input the largest dot product differences were approximately 0.0000255
after correction, 0.0401 without correction and 0.00498 after a one-frame
shift. The threshold is a regression limit for these files.

A common rotation or reflection preserves dot products. This avoids
requiring a separate transform into ACPC space, but also
leaves absolute orientation and handedness unchecked. The confounds and
final gradients come from one processing run. This experiment cannot
establish whether the estimated head motion was physically accurate.
See [QSIPrep outputs](https://qsiprep.readthedocs.io/en/stable/outputs.html)
and its [eddy interface](https://github.com/PennLINC/qsiprep/blob/26.0.0/qsiprep/interfaces/eddy.py).
