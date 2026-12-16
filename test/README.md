# BrainBrowser browser tests

Open [source](nifti1-source-test.html) or [2.5.6 bundle](nifti1-bundle-test.html)
directly in a browser. Both run the same local QUnit suite with synthetic data.
The source page uses the existing test/brainbrowser symlink. The bundle page
deliberately targets the checked-in 2.5.6 artifact. No build or download is
required for either page. Grunt also discovers both through test/*.html.

## Command line

With Node and Playwright Chromium available, run from the repository root.

```sh
node test/run-qunit.cjs
```

To install the runner dependencies separately from the legacy Grunt tree
on macOS or Linux, use a temporary directory.

```sh
tools_dir=$(mktemp -d)
npm install --prefix "$tools_dir" playwright@1.62.1
"$tools_dir/node_modules/.bin/playwright" install chromium
export NODE_PATH="$tools_dir/node_modules"
node test/run-qunit.cjs
```

The runner visits each local *-test.html page in a fresh browser context and
exits nonzero on failed requests, uncaught page errors, missing results or
failed assertions. Each volume loader callback has a three-second deadline.
The two imaging pages each run 1,455 assertions. The legacy event and tree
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
come from the fixture definition. This suite does not establish oblique,
qform, slice-picking or rendered left/right correctness.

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

The checked-in volume bundle was regenerated with Grunt's
`concat:volume uglify:volume` tasks. The historical 2.5.6 bundle used in the
original comparison is available at commit 671e08b. Its checksum differs
from this development build.
