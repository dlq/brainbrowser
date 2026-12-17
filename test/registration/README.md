# Test registered anatomy against independent numerical tools

The [reference generator](atlas.py) and [Node check](check-atlas.mjs)
use four public MNI ICBM 152 population templates. No volunteer images,
templates, meshes or fields are added to the repository or npm packages.
The [separate CI job](../../.github/workflows/atlas.yml) runs when relevant
inputs change. The default test suite keeps using the offline
[small analytical and SciPy fixtures](../../docs/guides/deformation.md).

## Reproduce

Use a scratch directory with about 1 GiB available for tools, inputs and
temporary files. From a checkout with the test dependencies installed,
run the following in a POSIX shell with Python 3.14.

```sh
npm run build:geometry --prefix test
scratch=$(mktemp -d)
python3.14 -m venv "$scratch/env"
"$scratch/env/bin/python" -m pip install --only-binary=:all: -r test/registration/requirements.txt
"$scratch/env/bin/python" -I test/registration/atlas.py "$scratch/atlas" --download
node test/registration/check-atlas.mjs "$scratch/atlas"
```

The download is about 36 MiB. Each input is pinned by S3 version and
SHA-256. Omit `--download` to regenerate from those four files offline.
Use a new directory to repeat with fresh downloads. The Python step
writes a notice and numerical references there. The Node step checks
compressed file digests before passing 4 KiB chunks through the gzip
stream reader. It reports counts and maximum absolute errors.

## What is being compared

- **Different contrasts and grids.** The [asymmetric 2009c template](https://www.templateflow.org/templates/MNI152NLin2009cAsym/)
  provides 1 mm T1 and 2 mm T2 averages in one reference space. T1 voxel
  zero is at (−96, −132, −78) mm. The T2 origin is offset by −0.5 mm
  along each axis. At 256 snapped T1 points, check both stored indices,
  save paired findings, reopen the JSON, and match both scaled values to
  NiBabel exactly. The intensities have no asserted common units.
- **Bidirectional surface probes.** scikit-image extracts a 0.5 isosurface
  from the 1 mm white matter probability map. NiBabel saves the mesh in
  voxel coordinates. Every XYZ and triangle index must match the packed
  reference bytes. Both classic GIFTI workers must agree before the
  typed link applies the supplied image affine. Check 256 original
  vertex IDs against NiBabel coordinates and T1 values. For 256 offset
  cursors compare the returned IDs and distances with SciPy's cKDTree
  (absolute tolerance 10⁻¹⁰ mm). The mesh has 354,450 vertices and
  709,132 faces with the pinned tools. It is a derived tissue interface.
- **Nonlinear reslicing.** Despite identical grids, the [symmetric 2009c
  template](https://www.templateflow.org/templates/MNI152NLin2009cSym/)
  occupies a different reference space. The generator estimates a
  directed displacement from asymmetric to symmetric T1 using TV-L1
  optical flow on 1,082,035 nodes spaced 2 mm apart. It converts those
  grid offsets to RAS millimetres. Compare 225 interpolated points with
  SciPy within 10⁻⁹ mm. For both the warped T1 and the same-space T2,
  check every pixel of a 141 × 161 oblique plane against SciPy's linear
  interpolation within 10⁻⁸ intensity units. Omitting the warp must
  change the expected intensities.

These comparisons establish agreement for a supplied registration.
The TV-L1 estimate is a numerical stress case. Registration quality,
cortical reconstruction, anatomical landmarks and scanner accuracy still
require independent expert review.

## Sources and notices

See [MNI's description of the 2009 atlases](https://nist.mni.mcgill.ca/icbm-152-nonlinear-atlases-2009/),
[Fonov et al.](https://doi.org/10.1016/j.neuroimage.2010.07.033) and
[TemplateFlow](https://doi.org/10.1038/s41592-022-01681-2).
The [asymmetric](https://github.com/templateflow/tpl-MNI152NLin2009cAsym/blob/master/LICENSE)
and [symmetric](https://github.com/templateflow/tpl-MNI152NLin2009cSym/blob/master/LICENSE)
template notices apply to the downloaded data.

Copyright (C) 1993-2004 Louis Collins, McConnell Brain Imaging Centre,
Montreal Neurological Institute, McGill University.
