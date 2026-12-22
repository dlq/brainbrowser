# BrainBrowser tests

Run these commands from the repository root on `dev`. Use Node 24 and
npm 11. See the [setup guide](../CONTRIBUTING.md#set-up-a-checkout)
for the exact versions and the live development server.

```sh
npm run doctor
npm run setup
npm run browsers -- chromium
npm test
```

## Choose a test run

| Command | What it checks | Browsers to install |
| --- | --- | --- |
| `npm run test:unit` | TypeScript, Node tests, module boundaries and retained memory | None |
| `npm run test:browser` | Classic and modern viewer interactions on synthetic data | Chromium |
| `npm run test:integration` | Synthetic streams, package consumers and live reload after valid and broken edits | Chromium |
| `npm test` | Lint, formatting, classic bundles, docs, unit and browser tests, synthetic streams and packages | Chromium |
| `npm run test:extended` | Default suite, live reload, Firefox and WebKit checks and [coverage](#runtime-coverage) | Chromium, Firefox and WebKit |

Install all three with `npm run browsers -- chromium firefox webkit`.
For a shorter loop, run one test file after compiling the relevant package.
For example, after a geometry-only change:

```sh
npm run build:geometry --prefix test
node --test test/temporal.test.mjs
```

For viewer changes, compile with `npm run build:viewer --prefix test`.
Recompile after each TypeScript edit; Node tests import emitted modules
from `build/`, not the source. See the [worked example](../CONTRIBUTING.md#your-first-contribution).
After a classic edit, run `npm run build:classic` before `npm test` so
the source and bundle agree. The external reference checks below are
separate from these commands.

## Library consumers

The [failure and recovery review](../docs/design/errors.md) maps errors
to tests and recovery steps. Public examples exercise narrow
layouts, keyboard focus and failure recovery. Run the [whole-image check](registration/README.md#verify-every-sample)
separately with its pinned public inputs.
From a clean checkout after setup, `npm run test:release` rehearses the
[private release](../docs/guides/candidate-inventory.md#rehearse-a-private-release)
without a browser. It checks the [API baseline](../docs/design/public-api.md),
the exact tarballs, npm installation and a clean reinstall in a second app.
Then `npm run test:registry` checks named installs and rollback on loopback.
See [release evidence](../docs/guides/candidate-inventory.md#collect-the-release-report)
to combine the results for a specific revision.

After `npm run setup`, use `node scripts/docs.mjs status` to locate
changed sections. Run `node scripts/docs.mjs check` before publication.
For changed prose, [compare both languages](../docs/design/localization.md#update-a-translation)
and update only the sections you reviewed. For a [fact mismatch](../scripts/docs/facts.mjs),
compare the guide with the source declaration, for example the decoded
size limit in MiB (English) and Mio (French). Accepting a section cannot
resolve a mismatch. [Human review](../docs/design/localization.md#review-before-a-major-release)
assesses scientific meaning and language.

After setup and Chromium installation, `npm run test:pages` builds and
checks the [public site](../docs/design/pages.md) under a project path.
It checks the published files, links, both API searches, the gallery and
the examples. The [language tests](locales.mjs) pair every Canadian English
page with its Canadian French translation, compare bookmarks, code and
signatures, and exercise keyboard navigation, search and sample handoffs.
Use `node test/pages.mjs https://dlq.ca/brainbrowser/`
to repeat the browser checks against the deployed fork. Set `BROWSER_ENGINE`
to `firefox` or `webkit` to check the same build in those engines. The
[accessibility checks](consumer-access.mjs) cover contrast, keyboard focus
and reflow with enlarged text. Actual screen-reader output needs a manual trial.

Run `npm run test:consumer` after setup and Chromium installation. This
builds the guides, downloads both private packages from a local server
and installs them offline. Before installing the separate geometry package,
it runs [the measurement and format recipes](consumer-guides.mjs) and
builds the [HTML starter](consumer-starters.mjs) from the served script.
This catches imports that would fail in an app with only the viewer.
It then checks the [geometry](consumer-geometry.mjs) and
[viewer](consumer-viewer.mjs) examples directly from the installed READMEs
with known inputs, including a host-supplied copy of Three.js.
It also checks the gallery, paired QC and the plain JavaScript and TypeScript hosts. The extended suite includes this run.

For framework changes, run these additional commands after the consumer
check. The separate lockfile keeps React, Vue and the example bundler out
of the normal install and the published code.

```sh
npm ci --prefix test/integrations --ignore-scripts
npm run test:frameworks
npm run test:notices
```

The framework suite generates and builds the TypeScript, React and Vue
[starter projects](../docs/guides/integrations.md#start-a-new-project)
using the locked tools. Chromium checks a failed load, recovery, keyboard
navigation and closing each app. TypeScript checks the React component
and Vue setup script. Vue compiles the template. Chromium also replaces a
pending read and checks unmounting in both frameworks. The [notice check](../docs/design/package-review.md#bundle-experiment)
installs both packages separately and verifies the minified chunks, credits,
license and corresponding package files. It needs the archives from
`npm run test:consumer` or `npm run pack:local`. CI runs these checks on all
three operating systems. The [comparison protocol](../docs/design/positioning.md#make-the-first-use-worth-comparing)
describes the separate human evaluation.

## Find the right test

| Change | Start here |
| --- | --- |
| Imports, re-exports, classic globals or worker dependencies | `npm run test:boundaries` checks the [policy](../module-boundaries.json) against source files and invalid examples |
| Scalar values, transforms and range reads | Node tests in `*.test.mjs`. Use independent expectations like [the scaled qform fixture](nifti-codec.test.mjs) |
| Classic events or loaders | [QUnit runner](run-qunit.cjs), [events](event-model-test.js) and [loader tests](loader-test.js) |
| Classic volume lifetime | [Page and script order](volume-lifecycle-test.html), [fixtures](volume-lifecycle-test.js), [loading](volume-lifecycle/loading.js), [navigation](volume-lifecycle/navigation.js) and [rendering](volume-lifecycle/rendering.js) |
| Classic surface lifetime | [Page and script order](surface-lifecycle-test.html), [fixtures](surface-lifecycle-test.js), [interaction](surface-lifecycle/interactions.js), [meshes](surface-lifecycle/meshes.js), [overlays](surface-lifecycle/overlays.js) and [annotations](surface-lifecycle/annotations.js) |
| Input cancellation and resource lifetime | [Viewer input](viewer-input.test.mjs), [snapshot and stream](progressive-stream.test.mjs), [shared wait](input-wait.test.mjs), [retention benchmark](benchmark-retention.mjs) |
| Viewer interactions | [Browser checks](verify-viewer.mjs), [synthetic server](review-server.mjs) and [demo](../examples/review/) |
| Public package | [Typed client](viewer-types.mts), [surface host](surface-types.mts) and [geometry client](../src/geometry/scripts/consumer.mts) |
| Offline embedding | [Archive installation](embedding/install.mjs), [shared local assets](embedding/assets.mjs) and [two independent mounts](verify-embedding.mjs) |
| Compatibility | [Version matrix](verify-upgrade.mjs), [session exchange](verify-rollback.mjs) and [pixel comparison](verify-raster.mjs) |

Keep expected coordinates and pixel values independent of the implementation.
Share setup and teardown across tests. The [benchmark helpers](benchmark.mjs)
record the browser environment, loaded scripts and timing distributions.

## Command line

The root command defaults to Chromium. After the initial build, rerun the
browser suite alone with `node test/run-qunit.cjs`. Install other engines
with `npm run browsers -- firefox webkit`, then run
`BROWSER_ENGINE=firefox node test/run-qunit.cjs` or substitute `webkit`.
Recompile typed changes with `npm run build:viewer --prefix test` first.

The QUnit runner serves only the declared scripts and styles through
Playwright interception. To debug the synthetic NIfTI cases interactively,
open the [source](nifti1-source-test.html) or [bundle](nifti1-bundle-test.html)
page in a browser. The source page uses the `test/brainbrowser` symlink.

The [CI workflow](../.github/workflows/browser-tests.yml) runs each engine
in a separate job on pushes and pull requests. The nightly cron at 06:23
UTC covers all three Playwright engines. [GitHub schedules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
depend on the workflow being enabled on the default branch. A feature
branch alone will only run on its configured events such as a push.
Native Safari runs separately on pushes, pull requests and manual runs.

Slice and volume tests run at device scales 1 and 2. A 101 px square
has one centre pixel at the first scale and four around the centre at
the second. Local runs accept the documented slice fallback when WebGL2
is unavailable. Set `BB_REQUIRE_WEBGL2=1` to fail on missing ray checks.
Chromium and WebKit require this in Linux CI. Firefox runs headless first,
then repeats the browser checks with a virtual display and software GL.
On Linux with Xvfb and the build from `npm test`, repeat the latter from
the test directory with

```sh
BROWSER_ENGINE=firefox BB_HEADED=1 BB_REQUIRE_WEBGL2=1 LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a node run-qunit.cjs
```

The [external browser checks](../.github/workflows/reference-browsers.yml)
run on manual dispatch and on pushes that match the workflow's path
filters. These include the reference tests, DICOM plugin, release tools,
CI configuration, Node version and root, viewer and geometry manifests.
The checks [rehearse an upgrade](../docs/guides/migration.md#rehearse-an-upgrade-and-rollback), replay
[pinned CBRAIN scripts](../docs/guides/portal.md) with synthetic responses
and Rails QC form submissions, [reopen a VS Code finding in Rails](../docs/guides/portal.md#reopen-an-editor-finding-in-rails), run [Explorer controls](explorer/README.md)
and compare licensed [physical phantoms](dicom/scanner/README.md)
with SimpleITK. They also [test live HTTPS](../docs/guides/benchmark-remote.md#live-https-transfer)
on one pinned public diffusion series. The [indexed range trial](registration/ranges.md)
seeks within a trusted host's copy. No deployed portal or scanner access is required.
The [registration checks](registration/README.md) include a separate
FreeSurfer reconstruction. None of these downloads run in `npm test`.

Use the [BIDS Explorer replay](explorer/README.md) with a read-only local
checkout to test the prototype's real controls, original coordinate
discrepancies and extension stream reader. An optional NiiVue control uses
the host's existing pinned bundle. The [editor trial](explorer/README.md#installed-editor-trial)
uses the preview manager, metadata resolver and sidebar in a temporary extension.
The default suite runs [finding capture and replay](verify-findings.mjs)
without either host. It tests interrupted reads, mutable host coordinates,
file identity after renaming and detection of a changed voxel elsewhere in the scan.
The [3D tint tests](verify-tint.mjs) verify registered cutaway pixels,
picking, cache invalidation and fallback. See the [GPU protocol](../docs/guides/benchmark-viewer.md#verify-a-registered-3d-tint)
for hardware verification and texture timings.

The test command compiles [the geometry modules](../docs/formats/nifti-affine.md) with the
locked TypeScript compiler, checks the generated declarations against a strict
consumer and runs the Node tests before the browser suites. The browser
navigation checks use the [loaded-volume API](../docs/formats/nifti-volume.md)
on three known landmarks through the source and bundled NIfTI-1 loaders.
Playwright serves the compiled modules from local files via an intercepted
test origin. The tests cover frame bounds, mixed or absent forms, a negative
qfac, conflicting transforms, tied oblique axes and unavailable spatial units.
An isolated [retention test](benchmark-retention.mjs) runs with explicit
garbage collection to catch retained readers and host callbacks after
disposal and cancellation. It keeps revoked image views, detached samplers
and unsubscribe functions alive while testing collection. [Surface retention](surface-retention.test.mjs)
keeps disposed handles and stale annotation callbacks alive across collection.
The [webview bridge](vscode-transfer.test.mjs) uses mocked responses here.
See the [optional live trial](../docs/guides/webview.md#stream-a-public-scan-through-the-extension)
for streaming through an installed editor.

Run the [MNI and AFIDs comparison](registration/README.md) separately
to check paired measurements, tissue surface probes, nonlinear reslicing
and landmark distances against independent tools. It uses public reference
files in a temporary directory. The [paired browser benchmark](../docs/guides/benchmark-baseline.md)
and [offline raster comparison](../docs/guides/migration.md#rehearse-an-upgrade-and-rollback)
exercise the historical viewer and the pinned private package versions respectively.

The runner visits each local *-test.html page in a fresh browser context and
exits nonzero on failed requests, uncaught page errors, missing results or
failed assertions. Each volume loader callback has a three-second deadline.
The source and bundle pages run the same [NIfTI tests](nifti1-test.js)
and [cross-loader checks](volume-coordinates-test.js). The runner prints
test and assertion counts for each page, then repeats
loader and lifecycle checks against the generated bundles and verifies
the [standalone viewer](verify-viewer.mjs), [classic demos](verify-classic.mjs),
[GPU rays](verify-volume3d.mjs) and [mesh picks](verify-mesh.mjs).
The [camera check](verify-volume-camera.mjs) drags, rotates and zooms a
5 × 5 × 5 ramp, saves the session and reopens it in a fresh WebGL context.
It compares the full 320 × 160 raster within one channel level. Four
keyboard picks must return the exact sample before and after replay,
including two exact voxel-face ties. Parallel rays just inside and
outside the box check that the lower edge is included and the upper
edge excluded. The same screen rays run at both display scales.
On a reflected, sheared ramp, two adjacent zoom settings require five
and six samples per ray. The test checks the resulting brightness on
opposite sides of the volume before and after restoring each view.
The [review example](verify-surface.mjs) exports an exact dense vertex,
reopens it from JSON and rejects a stale surface before applying UI changes.
The [headless checks](surface-finding.test.mjs) cover both anchor directions,
including ambiguous nearest vertices. The [slice checks](slice-layout.test.mjs)
cover half-voxel picks in all 48 signed permutations. [Browser tests](verify-slices.mjs)
also check the rendered intensity, segmentation label and readout.
The [surface tests](verify-modern-surface.mjs) always exercise CPU-only picks
and controls. Set `BB_REQUIRE_WEBGL2=1` to require stereo, projected pixels
and the comparison between classic WebGL and modern WebGL2 surfaces.
The [viewer benchmark](../docs/guides/benchmark-viewer.md) is opt-in.

The default command also runs the correctness cases from the
[HTTP benchmark](../docs/guides/benchmark-remote.md). A real loopback
response holds its gzip tail until a pixel and selection are verified.
It also tests changed ETags, cancellation and invalid trailers.
Full timing runs remain opt-in.

### Installed package and editor

The [offline browser test](verify-embedding.mjs) installs a clean tarball
under a nested path with CSP, keyboard, touch, cancellation, two independent
mounts and remounting. It alternates three reloads with three remounts
during pending frame reads. The reads finish in reverse order. Each must
be cancelled without changing the current selection or its sibling.
Run `npm run test:package` from the repository root
to test packed JS imports, strict TypeScript clients and
[Three.js declaration emission](surface-types.mts). Use the
[webview guide](../docs/guides/webview.md) for isolated VS Code checks and
the [embedding guide](../docs/guides/embedding.md) for Safari. The
[historical runner comparison](../docs/research/test-runner.md) is separate
from the current suite.

The [NiBabel volume reference](nifti-reference/README.md) pins both
tracked scans and checks qform, sform, units, frame time and values at
known indices. The [GIFTI reference](gifti-reference/README.md) covers
mesh, shape and label files. Regeneration needs Python. The normal test
run uses the recorded references.

## Runtime coverage

From the repository root, run `npm run setup`, `npm run browsers -- chromium`
and `npm run test:coverage`. Chromium needs WebGL2. Open
`build/coverage/index.html` to inspect uncovered lines and branches.
`uncovered.md` links missed lines, branches and functions to the original
TypeScript or classic source. `report.md` records the revision, tool
versions and component totals. The runner checks file totals in
`coverage-summary.json` against individual `lcov.info` records.
If compilation or a test fails before the runner prints the report path,
the local report still describes the previous run.

The Chromium CI job keeps the report as `coverage-<commit>` for 30 days.
On a push it looks for the previous branch tip. On a pull request it looks
for the base commit on the target branch. If that exact report exists, the
summary includes changes by component and file in percentage points, including
added and removed files. Each report carries up to ten revisions in
`history.json`. A missing or expired report starts a new series. To compare
locally, save the earlier JSON outside the output directory, then run
`BB_COVERAGE_BASE=/path/to/coverage-summary.json npm run test:coverage`.

The [patch check](coverage/changes.mjs) works even without a previous
coverage report. When the base commit is available, `report.md` flags
changed source lines with any untested statement, branch outcome or
function. A line counts once even if several counters start there. Lines
without counters, such as type declarations and comments, do not contribute.
This check guides review and has no pass threshold. To review a local branch
run `BB_COVERAGE_DIFF=origin/dev npm run test:coverage`. Without an explicit
base, local edits are compared to HEAD, including new untracked source files.

The [runner](coverage/run.mjs) copies the working files to a temporary
tree, compiles the TypeScript modules and instruments the emitted JavaScript,
classic scripts, workers and plugins with Istanbul. It rebuilds both classic
bundles there. The source and bundle tests count each source file once.
Files with no hits stay in the totals. The Node tests, retention probe and
Chromium suite contribute counts. CI also runs the ordinary tests on the
unmodified builds.

| Component | Minimum lines | Minimum branches |
| --- | ---: | ---: |
| Geometry | 99% | 98% |
| Viewer | 97% | 95% |
| Classic including workers | 98% | 93% |
| Plugins | 99% | 99% |

The runner fails if an entire source of counts goes missing (Node,
browser pages or workers). Use the analytical fixtures below to judge
correctness. The percentages exclude vendored libraries, examples, shaders,
build scripts and host code. The separate clean package install, network
benchmark and other browsers contribute no hits.
The [coverage roadmap](../PLANS.md#coverage-reporting-and-test-gaps)
lists the outstanding tests and reporting improvements by component.

## What is checked

The 5 × 7 × 4 × 4 little-endian int16 phantom encodes each stored voxel as
1000t + 100k + 10j + i. Spacing is (2, 3, 4) mm with origin (10, 20, 30) mm.
The first three tests pair legacy XYZ input with hand-mapped RAS input for
positive, reflected and permuted affines. These mappings are test inputs,
not a built-in RAS conversion feature.

With full Git history, run `node test/verify-historical-coordinates.mjs`
from the repository root to replay the [standalone phantom](../docs/research/coordinates.html)
against the original [2.5.6 bundle](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4/build/brainbrowser-2.5.6).
The Chromium CI job checks all six rows offline. The regular source and
bundle tests use this checkout and work in shallow clones.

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
PNG. Some MINC inputs use JSON headers and raw bytes. A second
[format check](verify-formats.mjs) exercises 576 scalar samples and 24 RGB
voxels in twenty-two [independently generated files](formats/generate-minc.py)
through HDF5 and NetCDF. It repeats the direct read to check input reuse,
then loads each scan through a browser file input. NiBabel verifies seventeen
files' affines and values, including one MINC 1 calibration pair shared
across slices, adjacent doubles separated by 2⁻⁴⁰, a finite value above the
Float32 range and clipped integer codes with distinct per-slice offsets.
The [MINC 1 cases](minc-loader.test.mjs) also read two frames of three
short integers from a libnetcdf fixture with an unpadded record stride.
They reject ambiguous dimensions, duplicate names, overlapping variable
storage and inconsistent offsets before loading an image.
A multi-resolution MINC 2 file places a compressed thumbnail before the
full-resolution image. Its dimension order and calibration range are stored
in a direct HDF5 heap block. Both readers must use level zero and its calibration.
Another MINC 2 image mixes raw and DEFLATE chunks, padded edges, big-endian
data and an integer range attribute followed by alignment padding.
Another stores 26 metadata entries across two HDF5 heap blocks. The
reader must skip the first block's 16 zero bytes and still reject a
missing link or damaged padding. A third stores axis and image attributes
in split indexes, with creation order tracked on the image. Two more
exercise different widths for file addresses and object lengths, a two-level
symbol table and a deeper index with 702 attributes. A three-frame scan
stores 72 compressed chunks in reverse frame order across three leaf nodes.
Its time step, coordinates and signal must match the acquisition order. The
[loader tests](minc-loader.test.mjs) corrupt child addresses, record
counts, five-byte heap offsets and a large external dimension-order attribute.
Both builds must reject damaged data, including numeric reads and metadata
indexes beyond the declared end of the file, misplaced attribute blocks
and unsupported nested heaps. Four legacy
contiguous calibration layouts must match all 24 values from MINC 1.
The RGB image splits colour
triplets across compressed chunks. All 72 pixels across its three planes
must match known channel values without a scalar colour map.

The Linux MINC job also [generates 16 temporary scans](formats/minc-layouts.py)
with shuffled chunk writes, symbol removal, compression, overwrites and
resizing. Both classic builds must reproduce all 48,000 values read back
by h5py, including zeros and unwritten slices. With NumPy and h5py installed,
run `BB_H5PY=python3 node --test test/minc-loader.test.mjs` from the repository
root. `BB_H5PY` selects the Python executable. The ordinary Node suite uses
the checked-in fixtures without requiring those Python packages.
Two sparse images match NiBabel for NaN and signed fill values, including
calibration using unwritten minimum and maximum tables.
The other three files encode integer bounds in the image storage type.
NumPy verifies the raw values and bounds. NiBabel 5.5.0 treated the unsigned
16- and 32-bit upper limits as −1. The loader follows
[libminc's signedness convention](https://github.com/BIC-MNI/libminc/blob/master/libsrc/minc_convenience.c#L313-L347).
The [loader tests](minc-loader.test.mjs) also reject inconsistent scale
tables and run without a host `Array.prototype.find`.

Additional tests exercise mixed static and dynamic layers, navigation at the last
pixel, overlay playback, truncated MINC frames, anisotropic zoom and known
oblique NIfTI and MGH positions. Repeated big-endian decodes must preserve
the input. The [converter tests](minc-converter.test.mjs) use Python 3 and
a POSIX shell with mock MINC executables. The real converter test uses
`mincinfo` and `minctoraw` on PATH. CI requires the binaries in a dedicated
Ubuntu job. To require them locally use `BB_REQUIRE_MINC_TOOLS=1`.

## Classic volume bundle

From the repository root after `npm run setup`, run `npm run test:classic`
for a read-only byte comparison. `npm run build:classic` regenerates pako,
both viewers and twelve worker files with [locked tools](../scripts/build-classic.mjs).
Commit the matching artifacts after changing classic source. Preserve
the [historical baseline](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4/build/brainbrowser-2.5.6)
for comparisons. Both trees retain the 2.5.6 directory name.

The [surface worker tests](worker-formats.test.mjs) compare transferred
arrays from both source and minified scripts. Cases include GIFTI XML,
binary endianness, gzip and zlib trailers, output limits, labels and MNI
OBJ triangle and polyline topology. [Modern surface checks](verify-modern-surface.mjs)
compare Three.js r187 and r69 using the same worker-decoded hemisphere.

## DICOM

The command-line runner also loads the [optional plugin](../docs/formats/dicom.md)
with pinned Daikon on both imaging pages. It checks 875 samples per page,
absolute RAS positions, inverse transforms, cursor and slice agreement,
rejected geometry, mixed series, rescaling and byte budgets. The bundle
page also exercises the viewer's three-panel loading callback.

The [grouping check](dicom/verify.cjs) uses eleven MR planes from seven
groups. Raw bytes and frozen Daikon images must yield identical groups and
samples in patient order. Adjacent slices in the same series require an
explicit choice when their frame of reference differs. The test also
separates overlapping echo lists, distinguishes missing and zero time
identifiers and rejects malformed values.

For 420 axial, sagittal, reflected and oblique locations, an independently encoded NIfTI
image stores the same values in a different order. Check each absolute RAS
position within 0.00001 mm and use the DICOM world position to sample NIfTI.
The [export checks](dicom/pilot.cjs) capture a viewer session, reopen a
JSON finding and decode the exported PNG. They check all three for synthetic
identifiers, private tag values, filenames and directory paths. Text already
burned into the pixels can still be visible.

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
