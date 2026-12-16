# BrainBrowser tests

Open [source](nifti1-source-test.html) or [2.5.6 bundle](nifti1-bundle-test.html)
directly in a browser. Both run the same local QUnit suite with synthetic data.
The source page uses the existing test/brainbrowser symlink. The bundle page
deliberately targets the checked-in 2.5.6 artifact. No build or download is
required for either page. Grunt also discovers both through test/*.html.

## Command line

The test directory has its own locked dependencies so the legacy Grunt
plugins are not needed. From the repository root, use Node 24.24.0 and
npm 11.21.3. The default engine is Chromium.

```sh
cd test
npm ci --ignore-scripts
npm run browsers -- chromium
npm test
```

For the other engines, run `npm run browsers -- firefox webkit`, then
`BROWSER_ENGINE=firefox npm test` or `BROWSER_ENGINE=webkit npm test`.
The [CI workflow](../.github/workflows/browser-tests.yml) runs each engine
in a separate job. Playwright WebKit provides engine coverage. It does
not replace testing in Safari.

The test command compiles [the geometry modules](../docs/formats/nifti-affine.md) with the
locked TypeScript compiler, checks the generated declarations against a strict
consumer and runs the Node tests before the browser suites. The browser
navigation checks use the [loaded-volume API](../docs/formats/nifti-volume.md)
on three known landmarks through the source and bundled NIfTI-1 loaders.
Playwright serves the compiled modules from local files via an intercepted
test origin. The tests cover frame bounds, mixed or absent forms, a negative
qfac, conflicting transforms, tied oblique axes and unavailable spatial units.

The runner visits each local *-test.html page in a fresh browser context and
exits nonzero on failed requests, uncaught page errors, missing results or
failed assertions. Each volume loader callback has a three-second deadline.
The two imaging pages each run 1,517 assertions. The legacy event and tree
pages add 83 and 7 respectively.

## What is checked

The 5 × 7 × 4 × 4 little-endian int16 phantom encodes each stored voxel as
1000t + 100k + 10j + i. Spacing is (2, 3, 4) mm with origin (10, 20, 30) mm.
The first three tests pair legacy XYZ input with hand-mapped RAS input for
positive, reflected and permuted affines. These mappings are test inputs,
not a built-in RAS conversion feature.

Six axis orders times eight sign combinations exercise all 48 axis-aligned
orientations. For each, verify header order, frame count, world coordinates
and four signal samples at every corner and an interior point. Expectations
come from the fixture definition. These axis-aligned fixtures alone cannot establish oblique, qform or rendered left/right correctness. Separate tests cover rotated unequal spacing, qform selection and review picks.

## Inverse transforms and loader compatibility

The 438 NIfTI inverse checks per page run by default. They use independently
calculated world points so matching mistakes in the two directions cannot
cancel out. For a Z, X, Y header, indices (3, 1, 2) map to (7, 24, 42) mm
in the permuted fixture. The inverse must return (3, 1, 2) in header order.

The [shared volume tests](volume-coordinates-test.js) also verify cursor
placement and intensity lookup using all six MINC axis orders, a two-layer
overlay, a big-endian MGH image with Y varying fastest and a single-slice
PNG. The MINC inputs use JSON headers and raw bytes, independently of
HDF5 or NetCDF decoding.

Additional tests exercise mixed static and dynamic layers, navigation at the last
pixel, overlay playback, truncated MINC frames, anisotropic zoom and known
oblique NIfTI and MGH positions. Repeated big-endian decodes must preserve
the input. The [converter tests](minc-converter.test.mjs) use Python 3 and
a POSIX shell with mock MINC executables. They skip Windows.

## Classic volume bundle

The checked-in volume bundle was regenerated with Grunt's
`concat:volume uglify:volume` tasks. The historical 2.5.6 bundle used in the
original comparison is available at commit 671e08b. Its checksum differs
from this development build.

To compare the committed sources with the checked-in bundle, use this
isolated build on macOS or Linux. The unused Grunt plugins will report
missing-module notices. Only the two requested tasks should run. The
legacy transitive dependencies are unlocked. Record the installed versions
when investigating a mismatch. Keep generated changes in their own commit.

```sh
work=$(mktemp -d)
git archive HEAD Gruntfile.js license-header.txt package.json src/brainbrowser | tar -x -C "$work"
(
  cd "$work" || exit 1
  npm pkg delete devDependencies
  npm install --ignore-scripts --legacy-peer-deps --no-fund --no-audit grunt@1.6.3 grunt-contrib-uglify@0.2.7 grunt-contrib-concat@0.3.0
  node_modules/.bin/grunt concat:volume uglify:volume
)
bundle=build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js
cmp "$bundle" "$work/$bundle"
```

## DICOM

The command-line runner also loads the [optional plugin](../docs/formats/dicom.md)
with pinned Daikon on both imaging pages. It checks 875 samples per page,
absolute RAS positions, inverse transforms, cursor and slice agreement,
rejected geometry, mixed series, rescaling and byte budgets. The bundle
page also exercises the viewer's three-panel loading callback.

For 315 axial, sagittal and oblique locations, an independently encoded NIfTI
image stores the same values in a different order. Check each absolute RAS
position within 0.00001 mm and use the DICOM world position to sample NIfTI.

## Research review

The default suite includes [state](viewer-state.test.mjs), [finding](finding.test.mjs)
and [comparison](comparison.test.mjs) tests. The [browser flow](verify-review.mjs)
starts a loopback server on an available port. It checks real slice pixels,
mirrored screen picks, independent and linked navigation, file export and
reopening after reload. Rejected imports must leave the selection unchanged.
Run [the same example](../docs/guides/review.md) interactively with `npm run review`
from this directory.

The [paired finding](paired-finding.test.mjs), [reslice](reslice.test.mjs)
and [QC](qc.test.mjs) tests cover physical registration, oblique planes,
anisotropic grids, masks and missing pixels. The browser switches cases and
zoom, checks checkerboard and flicker pixels, compares label outlines and
rejects altered measurements, source revisions, overlays or registrations.
It checks that notes require opt-in for export and stay out of the console.

[Temporal](temporal.test.mjs) and [acquisition](acquisition.test.mjs) tests
retain original extrema and frame identity through reordering and rotation.
The [mesh checks](surface-link.test.mjs) parse a synthetic FreeSurfer mesh
and scalar file with the classic workers. [Browser picks](verify-surface.mjs)
exercise registered and independent selection.

Run `npm run report --silent` here for the [headless report](report.mjs).
The [HTTP test](verify-remote.mjs) compares it against the classic bundle
and the progressive reader after cancellation and restart. It checks all
35 preview pixels and retains a changed column after completion. A separate
[gzip provider](progressive-stream.test.mjs) blocks the rest of its stream
until the first frame can be sampled. The [memory benchmark](../docs/formats/progressive.md#reproduce-the-measurements)
runs separately to keep large allocations out of the default tests.

[Codec checks](nifti-codec.test.mjs) exercise both NIfTI versions, byte
orders, scaling, extensions and qform precision. [Paged reads](series.test.mjs)
compare 108 samples against independent file offsets in the structural
and functional examples. [Deformation tests](deformation.test.mjs) check
analytic displacements and invalid support. Use the [surface benchmark](../docs/guides/surface-link.md#index-cost-and-benchmark)
to compare 256 indexed picks with exhaustive search on a folded mesh.
