# MRI examples

These scans and the cortical mesh come from one adult's 3 T MRI in
[Schaefer, Mann, Bletsch and Ecker (2026)](https://doi.org/10.5281/zenodo.22697454).
The authors released the [processed scans](https://github.com/dfsp-spirit/sub-01-derived#license)
under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The excerpts retain that dedication. Each scan has a fresh NIfTI-1 header
without source descriptions, extensions or acquisition records.

- **T1 anatomy** — FreeSurfer 7.4.1 brain extraction, 1 mm voxels. The
  [script](prepare.py) reorders the axes to RAS, crops empty margins at
  `[40:216, 8:200, 79:255]` and shifts the origin to preserve scanner
  coordinates. All 1,755,449 nonzero uint8 samples survive without interpolation.
  At stored voxel (88, 96, 88) the value is **48**.
- **Resting-state fMRI** — The first eight volumes of the
  [fMRIPrep BOLD series](https://github.com/dfsp-spirit/sub-01-derived/blob/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/fmriprep/sub-01/func/sub-01_task-rest_space-MNI152NLin2009cAsym_desc-preproc_bold.json),
  sampled every two seconds. The matching brain mask sets outside voxels
  to zero. Inside the mask the float32 samples are unchanged. Frame one
  at (26, 32, 28) reads **174.34816** rounded to five decimal places.
  This series uses a 3 mm MNI152NLin2009cAsym grid. The [change overlay](../consumer/signal.mjs)
  subtracts each voxel’s mean across the eight frames for display only.
  The colour limits are illustrative. The example makes no inference
  about brain activation.
- **Anatomical reference for fMRI** — The same participant’s
  [fMRIPrep T1 and mask](https://github.com/dfsp-spirit/sub-01-derived/tree/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/fmriprep/sub-01/anat)
  in MNI152NLin2009cAsym space. This is distinct from the scanner-space
  T1 used for the surface. The [script](anatomy.py) masks and crops the
  1 mm T1, pads one inferior slice with zeros and rounds half-intensities
  to uint8 for display. The voxel at (i, j, k) in the 3 mm BOLD grid
  has the same centre as (3i + 1, 3j + 1, 3k + 1) in the T1 crop.
  [Playback](../consumer/anatomy.mjs) blends its luminance into the slices
  for context. **Show change** turns both this backdrop and the colour map
  on or off. Signal samples, coordinates and findings use the BOLD grid.
- **Left cortex** — The [surface example](../consumer/surface.mjs) links
  26,719 vertices and 53,422 triangles to the T1. The script takes the
  midpoints of corresponding white and T2 pial vertices in the same
  FreeSurfer reconstruction. It maps surface coordinates to scanner RAS
  millimetres using the original brain volume's affine times the inverse
  of its tkregister transform. Only connected vertices within a 2.25 mm
  grid cell are grouped. The vertex nearest each group centroid retains
  its original index. The simplified display mesh can omit fine folds.
  Its lighting encodes shape, without measuring tissue properties.

The [mesh file](cortex.bin) is little-endian. A uint32 vertex count
precedes three arrays in order, with one entry per vertex. Each position
is three float32 coordinates, each original index is a uint32, and each
lighting entry has four int8 components for the normal and shading factor
scaled by 127. The remaining uint16 triples index the simplified triangles.

## Reproduce

From the repository root, use Python 3.14 and a temporary directory for
the seven source files. The scripts check their SHA-256 digests before
decoding and run offline once the inputs are in place.

```sh
set -e
scratch=$(mktemp -d)
python3.14 -m venv "$scratch/env"
"$scratch/env/bin/python" -m pip install --only-binary=:all: -r test/registration/requirements.txt
base=dfsp-spirit/sub-01-derived/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives
series=https://media.githubusercontent.com/media/$base/fmriprep/sub-01/func/sub-01_task-rest_space-MNI152NLin2009cAsym_desc
anatomy=https://media.githubusercontent.com/media/$base/fmriprep/sub-01/anat/sub-01_space-MNI152NLin2009cAsym_desc
fs=https://raw.githubusercontent.com/$base/freesurfer-7.4.1/sub-01
curl -fL "$fs/mri/brain.mgz" -o "$scratch/brain.mgz"
curl -fL "$fs/surf/lh.white" -o "$scratch/lh.white"
curl -fL "$fs/surf/lh.pial.T2" -o "$scratch/lh.pial.T2"
curl -fL "$series-preproc_bold.nii.gz" -o "$scratch/preproc_bold.nii.gz"
curl -fL "$series-brain_mask.nii.gz" -o "$scratch/brain_mask.nii.gz"
curl -fL "$anatomy-preproc_T1w.nii.gz" -o "$scratch/mni-preproc_T1w.nii.gz"
curl -fL "$anatomy-brain_mask.nii.gz" -o "$scratch/mni-brain_mask.nii.gz"
"$scratch/env/bin/python" -I examples/scans/prepare.py "$scratch/brain.mgz" \
  "$scratch/preproc_bold.nii.gz" "$scratch/brain_mask.nii.gz" \
  "$scratch/lh.white" "$scratch/lh.pial.T2" "$scratch/out"
"$scratch/env/bin/python" -B examples/scans/anatomy.py "$scratch" "$scratch/out/anatomy.nii.gz"
for scan in t1 bold anatomy; do
  gzip -dc "$scratch/out/$scan.nii.gz" | shasum -a 256
done
```

The script prints each file's SHA-256. The reference mesh digest is
`66fa70e46f2d531ce6e994cf7a29654818a632d2d1295a0e264ee3b331349418`.
Gzip uses level 9 and a zero
timestamp. Compare the decoded bytes if zlib versions differ. The reference
build used Python 3.14.11, NiBabel 5.5.0, NumPy 2.5.5, SciPy 1.18.1 and zlib 1.2.12.

| File | SHA-256 of gzip | SHA-256 of NIfTI |
| --- | --- | --- |
| [t1.nii.gz](t1.nii.gz) | `35818dff4aa2d7159a4a120ad2d531ef7fe9a4c478240102cac721555bbf1b16` | `fbc3346a222e0c43832ade0f25457c8015e16c5cb52519d634507aeb1e875261` |
| [bold.nii.gz](bold.nii.gz) | `c025e0b20ac37a28510edd00f198270d63e06d84b9acc8692e30394987d291c8` | `dea6266688890c406555af96607473d5a4d3260db4e8636df7058b657c6e4009` |
| [anatomy.nii.gz](anatomy.nii.gz) | `3f60d4513df3b9f2bbef1fac482d0b21b56bcb869c8507bb8182aff9de196e7c` | `e45d7ab9b62ffb40722727be09ee85b282e32b99c6280c4fa645246985a316c8` |
