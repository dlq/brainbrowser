# MRI examples

These two excerpts come from one adult's 3 T MRI in
[Schaefer, Mann, Bletsch and Ecker (2026)](https://doi.org/10.5281/zenodo.22697454).
The authors released the [processed scans](https://github.com/dfsp-spirit/sub-01-derived#license)
under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The excerpts retain that dedication. Each has a fresh NIfTI-1 header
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
  This series uses a 3 mm MNI152NLin2009cAsym grid. The two examples
  have different coordinate spaces.

## Reproduce

From the repository root, use Python 3.14 and a temporary directory for
the three source files (about 171 MB). The script checks their SHA-256
digests before decoding. It runs offline once the inputs are in place.

```sh
set -e
scratch=$(mktemp -d)
python3.14 -m venv "$scratch/env"
"$scratch/env/bin/python" -m pip install --only-binary=:all: -r test/registration/requirements.txt
base=dfsp-spirit/sub-01-derived/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives
series=https://media.githubusercontent.com/media/$base/fmriprep/sub-01/func/sub-01_task-rest_space-MNI152NLin2009cAsym_desc
curl -fL "https://raw.githubusercontent.com/$base/freesurfer-7.4.1/sub-01/mri/brain.mgz" -o "$scratch/brain.mgz"
curl -fL "$series-preproc_bold.nii.gz" -o "$scratch/preproc_bold.nii.gz"
curl -fL "$series-brain_mask.nii.gz" -o "$scratch/brain_mask.nii.gz"
"$scratch/env/bin/python" -I examples/scans/prepare.py "$scratch/brain.mgz" \
  "$scratch/preproc_bold.nii.gz" "$scratch/brain_mask.nii.gz" "$scratch/out"
for scan in t1 bold; do
  gzip -dc "$scratch/out/$scan.nii.gz" | shasum -a 256
done
```

The script prints compressed SHA-256 hashes. Gzip uses level 9 and a zero
timestamp. Compare the decoded bytes if zlib versions differ. The reference
build used Python 3.14.11, NiBabel 5.5.0, NumPy 2.5.5 and zlib 1.2.12.

| File | SHA-256 of gzip | SHA-256 of NIfTI |
| --- | --- | --- |
| [t1.nii.gz](t1.nii.gz) | `35818dff4aa2d7159a4a120ad2d531ef7fe9a4c478240102cac721555bbf1b16` | `fbc3346a222e0c43832ade0f25457c8015e16c5cb52519d634507aeb1e875261` |
| [bold.nii.gz](bold.nii.gz) | `c025e0b20ac37a28510edd00f198270d63e06d84b9acc8692e30394987d291c8` | `dea6266688890c406555af96607473d5a4d3260db4e8636df7058b657c6e4009` |
