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
failed assertions. Each NIfTI loader callback has a three-second deadline.
The two imaging pages each run 972 assertions. The legacy event and tree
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

## Reproduce the inverse transform defect

```sh
node test/run-qunit.cjs --roundtrip
```

Alternatively append `?roundtrip=1` to either imaging page URL. This adds
438 checks per page against known world points. At 671e08b, 130 fail per
page and the command exits nonzero. Keep this diagnostic separate from the
default suite while the existing implementation is under review.

For the permuted example, header order is Z, X, Y. Header indices (3, 1, 2)
map to (7, 24, 42) mm. Passing those millimetres to worldToVoxel returns
(2, 3, 1), which selects a different voxel. This is independent of whether
a host chooses stored or RAS-oriented navigation.

In [the shared volume implementation](../src/brainbrowser/volume-viewer/volume-loaders/minc.js#L371),
the inverse matrix produces X, Y, Z components. The final assignment uses
the opposite permutation from the one needed for header order. Reading XYZ
by header order in an isolated source copy passed all 1,410 assertions.
Before adopting a fix, check other users of the shared volume implementation,
including MINC, then enable inverse checks by default for corrected builds.
