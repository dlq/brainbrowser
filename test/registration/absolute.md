# Estimate absolute ACPC directions from the b=0 images

This optional check tests the signed directions after rotation into
ACPC space. An image-only estimate of the common rotation breaks the
symmetry left by the [pair and triple comparisons](diffusion.md).

Run the [scanner and QSIPrep checks](diffusion.md) first. Use the same
environment and scratch directory outside the checkout.

```sh
"$scratch/env/bin/python" -I test/registration/absolute.py "$scratch/diffusion" --download
node test/registration/absolute.mjs "$scratch/diffusion"
```

The [estimator](absolute.py) requests two 2 MiB HTTP ranges from the
[original DWI](https://github.com/dfsp-spirit/sub-01/tree/165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi)
and the [QSIPrep derivative](https://github.com/dfsp-spirit/sub-01-derived/tree/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/qsiprep/sub-01/dwi).
Both belong to the [same CC0 dataset](https://doi.org/10.5281/zenodo.22697454).
It verifies the SHA-256 of each compressed prefix and decodes only the
header and first volume. Omit `--download` to repeat offline. Keep
these image bytes private to the scratch directory and delete the
directory when finished.

## Independent rotation estimate

1. Frame zero is an unweighted baseline in both series. Centre each image
   at its intensity-weighted centre of mass and use its NIfTI affine to
   express offsets in left, posterior, superior (LPS) millimetres.
2. Optimise only rigid rotation and translation by maximising normalised
   intensity correlation. Use SciPy's Powell optimiser and trilinear
   interpolation. Start on every fourth voxel with Gaussian smoothing
   of 1.5 voxels, then refine on every second voxel with 0.5 voxel smoothing.
   Repeat from the identity on a grid offset by one voxel on all axes.
   Require correlation above 0.90 and agreement within 0.5° between fits.
   The estimator never reads gradients, confounds or angular errors.
3. The [Node check](absolute.mjs) applies the frame-specific rotations
   from the scanner check, changes LAS to LPS and applies each estimated
   rotation through BrainBrowser. Translation has no effect on a direction.
   Compare each of the 64 signed vectors with the corresponding published
   ACPC vector. Require a maximum angle below 2° on both grids. Inverting
   each rotation must produce a maximum error above 10°.

| Grid offset | Final correlation | Largest angle | Inverted rotation |
| --- | ---: | ---: | ---: |
| 0 | 0.9381 | 0.0254° | 47.15° |
| 1 | 0.9375 | 0.0501° | 47.09° |

The fits differed by 0.0678°. These grids sample the same two images.
The thresholds are regression checks for this acquisition.

## Limits

[QSIPrep 26.0.0](https://qsiprep.readthedocs.io/en/26.0.0/preprocessing.html#transforms)
did not export its DWI reference-to-ACPC registration. The anatomical
transform alone omits DWI coregistration. Image registration here estimates
the net orientation after denoising, eddy correction and resampling.
It cannot recover the exact pipeline matrix or establish physical motion
accuracy. The per-frame rotation convention remains the one previously
selected for this acquisition.
