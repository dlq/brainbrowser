# Test registered anatomy against independent numerical tools

The [reference generator](atlas.py) and [Node check](check-atlas.mjs)
use four public MNI ICBM 152 template images and two published AFIDs
landmark tables. No volunteer images,
templates, meshes or fields are added to the repository or npm packages.
The [separate CI job](../../.github/workflows/atlas.yml) runs when relevant
inputs change. The default test suite keeps using the offline
[small analytical and SciPy fixtures](../../docs/guides/deformation.md).
The [diffusion check](diffusion.md) uses motion and gradient tables from
the same public dataset as the cortical reconstruction.
The [HTTPS trial](../../docs/guides/benchmark-remote.md#live-https-transfer)
streams the corresponding diffusion acquisition in a fresh browser profile.
The [range check](ranges.md) verifies indexed access to the same scan through
a trusted host. The [rotation check](absolute.md) estimates absolute direction
agreement from the original and preprocessed baseline images.

## Individual cortical surfaces

Use the same [Python environment](#reproduce) for this separate check.
It downloads about 23 MiB from the [CC0 reconstruction](https://github.com/dfsp-spirit/sub-01-derived/tree/2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/freesurfer-7.4.1/sub-01)
and verifies each file's [SHA-256](cortex.py). Use an empty directory outside
the checkout. Omit `--download` to rerun offline with the verified files.

```sh
npm run build:geometry --prefix test
"$scratch/env/bin/python" -I test/registration/cortex.py "$scratch/cortex" --download
node test/registration/check-cortex.mjs "$scratch/cortex"
```

The inputs are the brain and cortical ribbon volumes plus white, T2 pial
and thickness files from the two hemispheres of a single FreeSurfer 7.4.1
reconstruction. [Source and terms](https://github.com/dfsp-spirit/sub-01-derived/blob/2c40f9587990324ca13cc750854df89b275d0768/LICENSE).

1. The [check](check-cortex.mjs) compares the MGH scanner affine and
   [surface registration](../../docs/formats/mgh.md) with NiBabel. Verify the
   exact bytes of XYZ coordinates, triangle IDs and thickness values from
   both source and built FreeSurfer workers.
2. Take the midpoint of corresponding white and pial vertices. Query the
   original vertex ID through `createSurfaceLink`. Compare every nearest
   stored voxel, brain value and ribbon label with NiBabel's inverse
   tkregister mapping. Also sample the ribbon without registration.
   Count out-of-volume controls as misses.
3. Offset 256 points per hemisphere in scanner space. Compare nearest
   vertex IDs and distances to SciPy's cKDTree within 10⁻¹⁰ mm. Break
   exact ties by lowest original index.

| Hemisphere | Vertex pairs | Midpoints in the corresponding ribbon | Without registration | Outside volume without registration |
| --- | ---: | ---: | ---: | ---: |
| Left (label 3) | 146,406 | 137,472 | 12,910 | 30,188 |
| Right (label 42) | 149,113 | 139,854 | 14,388 | 30,724 |

All 295,519 stored indices and samples must match the independent calculation.
The ribbon comes from the same reconstruction. Nearest-voxel sampling, thin
cortex and medial wall vertices affect these counts. This tests coordinate
handling and file interpretation. Expert review of the anatomy remains open.

### Pick the cortical surfaces in a browser

After generating the same files with `cortex.py`, run the [dense surface
check](check-cortical-viewer.mjs) with the installed Playwright engines.

```sh
npm run build:viewer --prefix test
node test/registration/check-cortical-viewer.mjs "$scratch/cortex" chromium firefox webkit
```

Browser workers parse the white, pial and thickness files. The host passes
both indexed midpoint meshes to `createSurfaceModel` and uses the MGZ
`surfaceToWorld` registration for each `createSurfaceReview`. The scene
contains 295,519 original vertices and 591,030 triangles. The browser
receives local files through an input and can request only loopback assets.

- NumPy casts six superior rays through pixel centres on a 512 px canvas
  covering 256 mm. It finds the frontmost triangle by projected barycentric
  coordinates and computes the nearest corner, depth and interpolated
  thickness colour from the float32 positions used for drawing.
- Playwright clicks each ray before and after separating the hemispheres
  by 8 mm each and changing the thickness palette. The 12 picks must give
  the same original face and vertex IDs, thickness, registered scanner
  coordinates, MGZ intensity, label and visible axial ribbon pixel. The
  test also attaches, picks and removes a marker at each vertex.
- The browser serializes a surface finding for each pick. A separate Node
  review rebuilds the mesh and volume from the original files and checks
  the vertex, thickness, registration and sample. It rejects the opposite
  hemisphere. Both directions are checked against the saved voxel.
- SciPy checks the reverse lookup from each selected voxel centre. Left
  vertex 97607 snaps to a centre whose nearest vertex is 96895. Keeping
  the previous ID without searching would fail this control.

With WebGL2, the test checks triangle counts, thickness and marker pixels
(within two channel levels) and release of all renderer geometries. Without
WebGL2 it reports CPU raycasts only for the surface and still checks the
registered slice pixels. Set `BB_REQUIRE_WEBGL2=1` to require rendering.

### Open the same MGZ in the browser

After generating the cortical references, run this optional
[Playwright check](check-mgz-viewer.mjs) with the [test dependencies](../README.md#command-line)
and the chosen browsers installed. Omit the engine names to use Chromium.

```sh
npm run build:viewer --prefix test
node test/registration/check-mgz-viewer.mjs "$scratch/cortex" chromium webkit
```

The check opens the local demo and selects the verified `brain.mgz` through
its file input. Browser requests are limited to GETs on the temporary
loopback server. The scan stays outside the server's asset list.
NiBabel supplies ten nonzero samples across the 256³ volume, their scanner
RAS positions and the corresponding indices on a canonical RAS grid.
At each stored voxel the test compares the intensity, the world readout
rounded to 0.1 mm, and the visible pixel on all three planes. A 0–255
grayscale window with the crosshair off makes each RGB channel equal
to its expected sample. The test records whether the linked 3D canvas
appeared or the viewer reported its slice fallback.

The same test opens `ribbon.mgz` through the demo's label picker, confirms
the pairing and checks five samples in both display conventions. Removing
the labels must restore the underlying grayscale pixel.

#### Reproduce the label checks by hand

1. Start `npm run review` and open the [volume example](http://127.0.0.1:8011/viewer/).
   Choose **Open volume** and load the verified `brain.mgz`. Select **Three planes**,
   set 3D to **Off** and set the window to 0–255.
2. Choose **Segmentation** then **Open labels**. Select the matching
   `ribbon.mgz` from the same reconstruction. Confirm the shared RAS space
   for this verified pair. Use **Fill** at 100% opacity.
3. Enter each zero-based stored voxel and press Enter. Record the value
   and label. Switch to **RAS voxel** and compare the coordinates. Switch
   back to **Stored voxel** before entering the next point.
4. Alternate **Neurological** and **Radiological**. Check that the axial
   and coronal views mirror horizontally while the selected anatomy, value
   and label stay fixed. Label zero leaves the underlying image visible.
   Switch to **Outline**, inspect both hemispheres and remove the layer.

| Stored voxel | RAS voxel | Value | Label |
| --- | --- | ---: | ---: |
| 126, 13, 78 | 129, 78, 242 | 15 | 0 |
| 150, 47, 89 | 105, 89, 208 | 110 | 2 |
| 157, 122, 124 | 98, 124, 133 | 74 | 3 |
| 103, 78, 102 | 152, 102, 177 | 110 | 41 |
| 95, 104, 86 | 160, 86, 151 | 75 | 42 |

These checks use NiBabel values from `cortex.json`. For an independent
anatomical review, choose additional asymmetric landmarks in a second
viewer before opening them here. Record the revision, browser, display
convention, coordinates, observed mismatch and whether it survives
reopening. Matching the five samples alone cannot establish alignment
elsewhere in the scan.

#### Check registered overlays through the API

The [registered overlay check](check-mgz-overlay.mjs) then loads the matching
`ribbon.mgz` through the bounded image reader on a fresh page. NiBabel selects
five locations with labels 0, 2, 3, 41 and 42. The check verifies the label,
base value, accessible description and slice pixels at each point. Applying
a known translation moves the right cortex probe to background. Removing
the layer and replaying the original JSON session must reproduce the
expected values and colours. The two files stay in the test browser.

Where WebGL2 is available, [NiBabel and NumPy](cortex.py) also supply
256 posterior rays through the canonical RAS arrays. The independent
reference integrates each whole 1 mm voxel from posterior to anterior
and colours nonzero ribbon labels red. A second pass removes the right
posterior superior octant at RAS voxel (128, 128, 128), including half
the voxel depth at the cut. Check all 512 RGB results within one byte
per channel. This tolerance covers rounding and the shader's 0.001
transmission stop. The reported first application time is one observation.

### Compare two viewer archives

After generating the inputs above, run the [paired benchmark](benchmark-mgz.mjs)
with two trusted viewer archives that support tinting. Check the SHA-256
hashes against each private inventory first. The test imports modules from
the archives with `tar` through a local browser route. No scan is served.

```sh
BB_REQUIRE_METAL=1 node test/registration/benchmark-mgz.mjs "$scratch/cortex" \
  build/viewer/brainbrowser-viewer-0.0.0-dev.43.tgz \
  build/viewer/brainbrowser-viewer-0.0.0-dev.53.tgz > comparison.json 2> device.log
```

Repeat with viewer dev.52 as the first archive to isolate candidate changes.

Omit `BB_REQUIRE_METAL` to use Playwright's default device. Both archives
load under separate module paths in a single browser page. The benchmark
checks that the two viewer factories are distinct. Each trial starts
a fresh mount with a new GL context, decodes both scans, checks the slice
landmarks and finishes the base render. The timed interval starts when the
host attaches the tint and ends after reading and checking all 256 posterior
rays. Each trial also checks the 256 cutaway rays before disposal. The
reports exclude decompression and physical display latency from that interval.

For performance comparisons require `pageLayout: "shared"` in the report.
Earlier runs with a separate page per build showed a timing difference
that followed the page when we reversed the archives on an Apple M3.
Their pixel checks still apply. Repeat with the archive arguments reversed
before attributing any timing difference to a code change.

After three warmup pairs the test alternates which archive goes first for
24 pairs. Side 0 is the first argument after the directory. Read the median
and nearest-rank p95 only when `status` is `verified`. Each trial records the
sum of distinct CPU staging buffer sizes observed at the GL boundary across
both uploads. This excludes driver copies, source arrays and GPU textures.
It measures the storage allocated for transfers during one mount. Peak
resident memory requires independent profiling.

The [registration workflow](../../.github/workflows/atlas.yml) requires
WebGL2 in Chromium and WebKit. Firefox runs twice on Linux. The headless
pass permits slice fallback and CPU mesh picks. The second pass uses a
virtual display and requires software WebGL2 for both checks.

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

The download is about 36 MiB. Each input is pinned by S3 version or
Git commit and SHA-256. Omit `--download` to regenerate from the six files offline.
Use a new directory to repeat with fresh downloads. The Python step
writes a notice and numerical references there. The Node step checks
compressed file digests before passing 4 KiB chunks through the gzip
stream reader. It reports counts and maximum absolute errors.

## Verify every sample

Start with [Reproduce](#reproduce) and [Individual cortical surfaces](#individual-cortical-surfaces)
using the same scratch directory. Keep the two tracked NIfTI demos in
`examples/models/`. In a clean checkout with the pinned Node and npm versions,
run `npm run setup` once. Build the private candidates and record the source
commit and archive digests.

```sh
npm run test:candidate &&
node scripts/candidate-inventory.mjs > "$scratch/inventory.json"
```

To replay a frozen candidate such as dev.53, skip that build and use its
trusted inventory and viewer archive. Pass the archive path as an optional
third argument after `--` below. Without it the check uses
`build/viewer/brainbrowser-viewer-<version>.tgz`. The inventory must come
from a trusted build of the candidate. A checksum from an untrusted download
cannot establish the origin of the code you run.

Run the comparison offline.

```sh
"$scratch/env/bin/python" -I test/registration/samples.py "$scratch" &&
npm run --silent test:samples -- "$scratch" "$scratch/inventory.json" \
  > "$scratch/verified-samples.json"
```

On Windows, once `samples.json` is ready, run the same check from PowerShell 7
using `npm.cmd` so Node can locate the npm CLI. Keep `--silent` for JSON output.

```powershell
npm.cmd run --silent test:samples -- "$scratch" "$scratch/inventory.json" | Set-Content -Encoding utf8NoBOM "$scratch/verified-samples.json"
```

The [NiBabel reference](samples.py) verifies the eight original file hashes
before decoding. It writes `samples.json` with dimensions and SHA-256 for
each stream of scaled values. Stored order follows the file grid. Closest
RAS order uses NiBabel's `as_closest_canonical` without interpolation.
Both orders vary X fastest and frame last. Compare little-endian binary64
values exactly, normalizing signed zero and rejecting missing or nonfinite samples.

The [Node check](check-samples.mjs) compares the fresh reference with the
[reviewed image digests](sample-digests.json), verifies the viewer archive
against the inventory and installs those exact bytes in a temporary npm
project with scripts disabled. It imports `@brainbrowser/viewer/geometry`
from that installation and calls `sample()` for every point in each order.
Expect `status` to be `verified` and `samplesPerOrder` to be
**91,962,338** across two demos (including all 137 functional frames),
four MNI volumes and two FreeSurfer volumes. A mismatch exits with an
error. The test checks scalar interpretation and ordering. Anatomical
correspondence requires [separate review](#reopen-landmarks-in-the-installed-viewer).

Retain `verified-samples.json` with the trusted inventory. CI uploads only
the report as `verified-samples-<commit>` for 30 days. It records the
candidate commit, viewer version and archive SHA-256, tool versions, source
digests, shapes and the two verified digests per image. The exported
`verifySamples(report, inventory)` checks a retained report without access to
scans or build outputs. Run `node --test test/registration-samples.test.mjs`
to exercise the failure cases offline. Review any proposed change to the
pinned digests against independent results before updating them.
Keep input volumes in place and follow the [source notices](#sources-and-notices)
and [demo provenance review](../../docs/research/provenance.md).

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

## Independent anatomical landmarks

The [AFIDs project](https://github.com/afids/afids-data) supplies human
annotations for the [asymmetric](https://github.com/afids/tpl-MNI152NLin2009cAsym/blob/a44e5a7f5227a6219416ef842f149c05961133ab/tpl-MNI152NLin2009cAsym_res-01_desc-groundtruth_afids.fcsv)
and [symmetric](https://github.com/afids/tpl-MNI152NLin2009cSym/blob/388592a148c981935e50c6ef69fe47466ae119c1/tpl-MNI152NLin2009cSym_res-1_desc-groundtruth_afids.fcsv)
2009c templates. The generator reads the pinned tables using
[Slicer's legacy RAS code 0](https://slicer.readthedocs.io/en/latest/developer_guide/modules/markups.html#markups-fiducial-point-list-file-format-fcsv).
It checks laterality and records the NiBabel voxel and intensity for each
observation. The Node test verifies those 64 samples, then reverses the
second list to test matching by protocol ID at the original unsnapped
points. The annotations play no part in estimating the field.

The [landmark report](../../src/geometry/qc.mts) measures the distance
between each mapped point and the independent observation in the target.
It must match SciPy and NumPy within 10⁻⁹ mm. In a local run on the
pinned inputs, the mean over 32 points went from 0.825 mm with the
identity control to 0.706 mm with TV-L1. Only 19 points improved.
The largest remaining distance was 2.037 mm. Inspect individual distances
before drawing conclusions about any region. These results describe a
single pair of population templates and an experimental field. They
establish neither scanner accuracy nor suitability for patient use.

### Reopen landmarks in the installed viewer

After [generating the references](#reproduce), use the same directory.
Install the browsers once, then run the [viewer check](check-afids-viewer.mjs)
offline. Record the printed package hash alongside the browser versions.

```sh
npm run browsers --prefix test -- chromium firefox webkit
node test/registration/check-afids-viewer.mjs "$scratch/atlas" chromium firefox webkit
```

The check builds and installs a fresh viewer tarball. It opens both T1
files, enters all 64 unrounded AFIDs in RAS millimetres and compares the
selected voxel, snapped world position and scaled intensity with NiBabel.
It saves each finding as JSON and reopens it on a fresh page. A finding
from the other scan must fail even though both grids match.

For each point the test projects the voxel centre onto three 512 px panels
using the known 1 mm grids. It checks direction labels and a gray pixel
with the cursor hidden, moves both in-plane coordinates away, then clicks
the pixel. The original sample must return under both conventions. The
asymmetric image matters here. A left-right flip can preserve intensities
on the symmetric template. Values refer to the pinned T1 files on the
corresponding template grids.

For independent review, first locate asymmetric landmarks in a second
viewer using the same T1 file. Record the source hash, RAS coordinates
and side before consulting the published points. In the [volume example](http://127.0.0.1:8011/viewer/)
served by `npm run review`, open that volume and choose **RAS (mm)**.
Enter the points, switch conventions and record the stored voxel and any
disagreement that survives reopening. For a separate control, use rows
17 and 18 of `Asym.fcsv` at full precision. They should fall on opposite
sides on axial slice 106. The automated test cannot judge anatomy.

## Sources and notices

See [MNI's description of the 2009 atlases](https://nist.mni.mcgill.ca/icbm-152-nonlinear-atlases-2009/),
[Fonov et al.](https://doi.org/10.1016/j.neuroimage.2010.07.033) and
[TemplateFlow](https://doi.org/10.1038/s41592-022-01681-2).
The [asymmetric](https://github.com/templateflow/tpl-MNI152NLin2009cAsym/blob/master/LICENSE)
and [symmetric](https://github.com/templateflow/tpl-MNI152NLin2009cSym/blob/master/LICENSE)
template notices apply to the downloaded data.

Copyright (C) 1993-2004 Louis Collins, McConnell Brain Imaging Centre,
Montreal Neurological Institute, McGill University.

The template coordinates are by [Taha et al. (2023)](https://doi.org/10.1038/s41597-023-02330-9),
released under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The test extracts coordinates, maps them and computes distances locally.
