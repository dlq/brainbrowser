# BrainBrowser roadmap

**Aim** — Select a point on a scan, follow it through time and across registered
images and surfaces, then reproduce the measurement in another application.
CBRAIN and BIDS Explorer are independent hosts. They own navigation, access,
archives, registration pipelines and persistence.

This is the active plan for the fork. See the [changelog](CHANGELOG.md),
[decision records](docs/design/decisions.md), [audit](docs/audit.md) and
[acceptance criteria](docs/design/acceptance.md).

## Current phase · Stabilize the private build

Use [`7b02c3b`](https://github.com/dlq/brainbrowser/tree/7b02c3b6d4fa727818a26e9236eb9269eb69973a)
for private evaluation of viewer dev.43 and geometry dev.29. Keep
[dev.42](https://github.com/dlq/brainbrowser/tree/c8a60953eb0c81d85a543e519e8558906778d61d)
available for rollback. Keep changes focused on defects
in existing behaviour, regression tests, compatibility, documentation
and reproducible builds. Defer new features and [speed and memory
optimization](#later-work-on-speed-and-memory-usage). A crash, a leak or
a failed load is a reliability defect and stays in scope.

To reproduce the baseline, check out that revision with Node 24.24.0 and
npm 11.21.3. Run `npm run setup` followed by `npm run test:candidate`.
Compare the [inventory](docs/guides/candidate-inventory.md) and both
package hashes with the [Windows and Linux builds](https://github.com/dlq/brainbrowser/actions/runs/50486865337).
A fresh macOS checkout with an empty npm cache reproduced both archives,
all 15 classic files and the complete inventory byte for byte. Use the
[private ZIP recipe](docs/guides/candidate-inventory.md#reproduce-the-private-zip)
to check the entire 21-file evaluation ZIP using a separate clean checkout.
The expected inventory content digest is
`af6a91618f048a1cf584db644799806fc99285978a5801d32f590b407fc1fe28`.

| Private package | Archive SHA-256 |
| --- | --- |
| Viewer dev.43 | `34dbe7c4f777f2edbeeb56be1eb6c01f75f39e3f9d76cd4a545d5df680a8bf50` |
| Geometry dev.29 | `07552d2ca881b110f957031fbfb4d9fc5ff92160404a8963c7a12925253964a1` |

Viewer dev.43 rejects [PNG exports](test/verify-png.mjs) if the browser
clears a slice bitmap without a loss event. Repaint the view and retry.
A [surface pick](test/surface-retention.test.mjs) now skips a hidden
annotation material, including a single face group over a wireframe.
On dev.42 inspect each exported panel and hide marker objects directly.
The geometry package and all 15 classic files are unchanged.

## What works on the fork

- The [classic viewers](docs/guides/classic.md) load slices and meshes.
  The fork tests source and bundle separately against known physical landmarks.
- The [private ESM package](src/geometry/README.md) supports JavaScript and
  TypeScript clients, including headless reports. The [scalar codec](docs/formats/nifti-codec.md)
  reads single-file NIfTI-1 and NIfTI-2. [Paged access](docs/formats/progressive.md)
  can keep just one frame or a group of stored slices in memory.
  The typed viewer also reads [MGH and MGZ](docs/formats/mgh.md) and
  borrows decoded MINC and DICOM [scalar images](src/geometry/README.md#other-scalar-sources).
- The [research example](docs/guides/review.md) demonstrates paired findings,
  aligned comparisons, segmentation outlines, temporal inspection, dense
  surface picks and host-supplied displacement fields. Its fixtures are synthetic.
- [DICOM](docs/formats/dicom.md) is an optional regular-stack pilot. The
  classic Surface Viewer renders meshes. The [typed DOM viewer](src/viewer/README.md)
  supports linked slices, registered overlays, playback and optional WebGL2 volume rendering.
  [Save and reopen a finding](docs/guides/review.md#reopen-a-voxel-in-the-volume-viewer)
  on the same scan, including when the file has been renamed.
  Try [the local viewer](http://127.0.0.1:8011/viewer/) with `npm run review`.

## Milestone status

The [acceptance checks](docs/design/acceptance.md) cover 32 core items
and six DICOM items. Each has implementation or evaluation evidence.
**The fork is ready for controlled evaluation.** Keep the packages
private while independent reviewers check anatomy and accessibility,
and repeat the graphics tests on a discrete GPU. Distribution
still depends on example permissions, package ownership and support terms.

Geometry dev.29 and viewer dev.40 keep [probes, labels and paired findings](test/paired-finding.test.mjs)
consistent when cropping a scan or moving a slice changes an unrelated
axis. A stored cursor just below a voxel boundary can round to an exact
tie in world coordinates. Preserve the stored cursor for replay. A point
given only as an exact world tie selects the higher stored index.

The viewer [cancels a file load](test/verify-load-lifecycle.mjs)
even if the first two bytes never arrive during gzip detection.
The optional [DICOM plugin](src/plugins/dicom.js) preserves the first
slice's patient position at [oblique voxel boundaries](test/dicom/pilot.cjs).
The plugin is available separately in the source checkout.
[Memory samples](test/dicom/README.md#sampled-decoder-memory) cover the
two historical DICOM candidates. Their sagittal errors persisted with
and without the debugger. These small phantoms cannot set a file limit.

The viewer keeps a [snapshot of an overlay grid](test/verify-overlay.mjs)
after the host releases its arrays. A lost 2D canvas blocks [PNG export](test/verify-png.mjs)
until a successful repaint. [Playback tests](test/verify-playback.mjs)
exercise recovery while a frame is being replaced. The [classic volume
viewer](test/volume-lifecycle-test.js) ends gestures on focus loss and
revokes shortcuts when a panel is replaced.

The classic [MINC 2 reader](test/minc-loader.test.mjs) rejects shortened
chunk indexes and symbol tables that hid voxels or calibration. The
[surface viewer](test/verify-classic.mjs) restores the original pixels
after an export at a temporary zoom. The classic demo clears stale labels
and values when a picked mesh has no scalar data. Its tests also check
editing in scientific notation during a colour update.

The viewer rejects [invalid stream settings](test/viewer-input.test.mjs)
before opening a connection. Pass the [load signal to fetch](docs/formats/progressive.md#one-http-response)
so replacement also stops the transfer. [Ten stalled read paths](test/benchmark-retention.mjs)
release the source on cancellation. The [classic volume viewer](test/volume-lifecycle-test.js)
refreshes dependent overlays when a source changes frame. The [surface viewer](test/surface-lifecycle-test.js)
updates picks before the next draw and ignores controls for retired shapes.
[OBJ hard edges](test/surface-text-worker.test.mjs)
preserve original vertex IDs and authored normals. Missing corners in a
partially specified mesh use the triangle winding.

The [installed viewer test](test/registration/README.md#reopen-landmarks-in-the-installed-viewer)
checks 64 published landmarks across two T1 templates. It reopens each
finding and checks the pixel, directions and pointer selection on three
planes in both display conventions. Independent review remains open.

The 3D suite checks [camera replay, oblique sampling and voxel-face ties](test/verify-volume-camera.mjs)
alongside [3D readouts and fallback](test/verify-volume-failures.mjs).
A cursor change during upload must reach the cutaway and the visible
slices. If neither renderer can draw, the viewer clears the image and
refuses export until reload.
The [coverage plan](#coverage-reporting-and-test-gaps) tracks gaps in the
Node, Chromium and worker checks. Recent regressions cover [two active touch
panels](test/volume-lifecycle-test.js), [listeners added during a relay](test/event-model-test.js),
[PNG decoding and MINC dimensions](test/volume-lifecycle-test.js).

| Workstream | Implemented and checked | Remaining validation or work |
| --- | --- | --- |
| P0 · Correctness | All 48 signed permutations, [mirrored slice ties](test/slice-layout.test.mjs), [oblique ties and adjacent samples](test/nifti1-test.js), shear and [loader inverses](test/README.md#inverse-transforms-and-loader-compatibility). [NIfTI-1/2 tests](test/nifti-codec.test.mjs) reject dependent sforms, and the classic [NIfTI](docs/formats/nifti-volume.md) and [MINC](docs/guides/classic.md#read-minc-values) readers preserve scaled sample precision. [Paired findings](test/paired-finding.test.mjs) and nearest overlays agree at half-voxel ties, including [different origins and both support edges](test/reslice.test.mjs). [NiBabel](test/nifti-reference/README.md), MINC and SciPy references. [Historical tests](docs/research/test-runner.md) pass on both pinned trees. Chromium also replays the [original six coordinate checks](test/verify-historical-coordinates.mjs) against the historical bundle. Traced [all 39 historical example assets](docs/research/provenance.md) in Git. | Confirm redistribution rights and obtain independent anatomical review beyond the phantom checks. |
| P1 · Lifecycle | [Classic teardown](docs/guides/classic.md) covers workers, parser queues, URLs, events and draw loops. [Volume tests](test/volume-lifecycle-test.js) cover failed reads, immediate retry and replacement during panel creation. [Two installed mounts](docs/guides/embedding.md) cover playback, cancellation, [reentrant loads](test/verify-playback.mjs), stale reads, disposal and remount under CSP. [Failed draws](test/verify-playback.mjs) restore the prior measurement or clear an unreadable scan. Lightbox recovers on shorter stacks. The [retention test](test/benchmark-retention.mjs) checks collection of callback-owned bytes and detached documents even with retained cleanup handles or revoked image views, plus 32 cancelled requests queued behind a stalled transfer. The [portal replay](docs/guides/portal.md) exercises 100 AJAX replacements and independent mounts for the same file. | The [installed package](test/verify-embedding.mjs) alternates three reloads and three remounts during pending reads and releases them in reverse order. Repeat on target devices during accessibility review. |
| P1 · Toolchain and embedding | Locked classic builds, QUnit 3, Playwright, strict TypeScript 7 and two private packages. [Desktop VS Code and remote Code OSS](docs/guides/webview.md) validate range messages and PNG pixels. The [HTTPS extension test](docs/guides/webview.md#stream-a-public-scan-through-the-extension) cancels a preview, restores a 72-frame trace and checks 24 seeks. An [Explorer replay](test/explorer/README.md) uses the host’s own controls to recover the native, reflected and permuted probes across eight frames. The [native sidebar](test/explorer/README.md#native-imaging-sidebar) checks the RAS centre, all eight cuts, Lightbox and image export through the host controls. The [installed trial](test/explorer/README.md#installed-editor-trial) exercises the pinned preview manager, plain and gzip transport, inherited and irregular timing, missing and ambiguous sidecars, cancellation and truncation. An [editor finding in Rails](docs/guides/portal.md#reopen-an-editor-finding-in-rails) reproduces value 128 and rejects altered records and revoked access. [Browser](test/verify-accessibility.mjs) and [macOS accessibility checks](test/accessibility/README.md) cover slider numbering, focus and registered readouts across mounts. Desktop 1.96.0 and stable run on [three platforms](https://github.com/dlq/brainbrowser/actions/runs/50130798767). [Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/50195059166/job/154801826825) verified slice fallback on Intel macOS. | Check keyboard and screen reader use in the standalone embed with human reviewers. Repeat the [target browser check](docs/guides/embedding.md#verify-the-package-in-a-browser) on deployment hardware. |
| P2.1–5 · Large scans | [NIfTI-1/2](docs/formats/progressive.md), single-response preview, strong ETag ranges, bounded paging with short final pages, timer cancellation during immediate NIfTI, MGH and MGZ reads, sparse probes and indexed gzip members. Corrupt tails invalidate previews. A [live HTTPS check](docs/guides/benchmark-remote.md#live-https-transfer) cancels one request and checks a complete 72-frame acquisition against NiBabel. A separate [indexed trial](test/registration/ranges.md) repacks the scan on a host and verifies three frames, interrupted reads and revision changes across browser origins. | Repeat the [120-frame test](#large-scan-and-playback-checks) across target networks. Check peak decoder memory separately from browser buffering. Ordinary gzip remains sequential. |
| S1 and D1–6 · Formats | MINC 1/2, MGH, PNG, overlays, [NiBabel GIFTI](test/gifti-reference/README.md) and regular [DICOM](docs/formats/dicom.md). [Frame-of-reference isolation](test/dicom/verify.cjs), [session and export privacy](test/dicom/pilot.cjs), oblique positions, MONOCHROME polarity, windowing, unsigned implicit VR padding, size limits and cancellation. [Four physical phantom series](test/dicom/scanner/README.md) cover axial, sagittal and oblique planes, 16,842,752 samples and display pixels, all 83 origins and 676 RAS probes. | Seek independent anatomical review. Compressed and enhanced DICOM stay outside the pilot. |
| Review | [Two MNI templates](test/registration/README.md) cover 256 paired T1/T2 findings, a million-node warp, 32 human-rater landmark pairs and a 354,450-vertex tissue surface. [Frame-specific gradient rotations](docs/guides/inspection.md#preserve-diffusion-frame-identity) match SciPy after reordering. [Scanner and QSIPrep checks](test/registration/diffusion.md) cover three signed scanner directions, 2,016 gradient pairs and 41,664 signed triples. Two [image-only fits](test/registration/absolute.md) predict all 64 signed ACPC directions to within 0.051° on this acquisition. [Individual cortical surfaces](test/registration/README.md#individual-cortical-surfaces) match NiBabel at 295,519 midpoints. [Surface findings](docs/guides/surface-link.md#save-a-surface-finding) replay twelve browser picks headlessly and preserve distinct vertices that share a voxel. | Confirm the exact DWI registration if the original transform becomes available. Have experts review alignment and motion estimates. |
| P2.6–11 · Slices and time | [Linked slices and 24-tile Lightbox](test/verify-slices.mjs), [resident and paged signals in three orientations](test/verify-navigation.mjs), [three coordinate spaces and keyboard signal inspection](test/verify-voxel-entry.mjs), [header timing](docs/formats/nifti-codec.md#frame-times), [paged playback, pause and restore](test/verify-playback.mjs) and [captioned panel exports](test/verify-png.mjs). [Registered slice overlays](src/viewer/README.md#registered-slice-overlays) support fixed or linked frames, scalar maps, filled labels and boundaries. [Cortical labels](test/registration/check-mgz-overlay.mjs) check alignment, replay and canvas pixels. [Throttled HTTP](docs/guides/benchmark-remote.md) with withheld tails and measured cadence. [Paired classic and modern benchmarks](docs/guides/benchmark-baseline.md) verify visible picks. | Measure end-to-end latency and retained memory on representative hardware and networks. |
| P3 · Volume rendering | WebGL2 scalar raycasting with shared slice colour maps, [keyboard and pointer picking](docs/guides/embedding.md), camera, linked cutaways and [analytical rays](test/verify-volume3d.mjs) on oblique, reflected and sheared grids. [Registered 3D tint](src/viewer/README.md#tinting-a-volume) with independent whole-volume and cutaway rays on a 256³ FreeSurfer reconstruction. [256³ benchmark](docs/guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer), [paired MGZ measurements](test/registration/README.md#compare-two-viewer-archives), 4 MiB upload staging, context recovery and [slice fallback during cache eviction](test/verify-playback.mjs). [Native and world cuts](docs/guides/cutaway.md) with a comparison of 9,216 off-plane classifications against NiiVue. | Repeat the [Apple M3 Metal checks](docs/guides/benchmark-viewer.md#verify-a-registered-3d-tint) on target devices, including a discrete GPU. Check display latency and controls in the standalone viewer. |
| S2–3 · Surfaces | [Live worker disposal](test/verify-mesh.mjs), [independent model colours and stale overlays](test/surface-lifecycle-test.js), [vertex and face checks](docs/guides/classic.md#surface-input-limits) and locked SAX for GIFTI. [Three r187](test/verify-modern-surface.mjs) covers six polygon worker formats, four scalar loaders, disconnected lines, colours, normals, picks, transparency and depth on shared buffers, wireframe, annotations, stereo and all [six classic view presets](src/viewer/README.md#whole-and-split-surface-views) on whole and split meshes. [Dense cortical picks](test/registration/README.md#pick-the-cortical-surfaces-in-a-browser) check original face and vertex IDs, thickness, annotations and linked MGZ samples across 591,030 triangles. [OrbitControls](test/verify-surface-controls.mjs) checks drag, wheel zoom, pan, reset, reprojection and remount. [Retention checks](test/surface-retention.test.mjs) verify that disposed handles and stale callbacks release mesh and annotation data. | Preserve r69 while applications migrate their scene controls and UI. Check [vertex alpha](docs/guides/surface-link.md) when matching r69 opacity. |
| R1 · Distribution | [Clean private build and rollback](docs/guides/migration.md) covers plain and layered sessions from dev.8 through dev.42 to dev.43 and back. Dev.8 refuses unsupported tint, and later versions restore it. Independent TypeScript rebuilds verify installed modules, types and maps. Package checks validate installed README links. [Lockfile checks](scripts/locked-dependencies.mjs) cover all three dependency trees. The [advisory job](.github/workflows/geometry-package.yml) also checks development packages. [Full vendor notices](scripts/classic-notices.mjs) and a standalone license in the classic directory. Matching archive and [inventory hashes](docs/guides/candidate-inventory.md), notices and offline consumers. | Resolve example permissions, ownership, support windows, signing, registry control and deployment-specific licensing. No public release. |

## Compatibility with host applications

**BrainBrowser owns the library and its compatibility tests.** BIDS Explorer
and CBRAIN each own their integration, including adapters, UI, navigation,
authentication, package pins, defaults, deployment and rollout. Their
adoption decisions are independent of a BrainBrowser release.

Use the installed packages in isolated fixtures. Keep both host checkouts
read-only. When a replay exposes a problem, reduce it to a public API call
and a synthetic scan. Fix library failures here. Record application-specific
observations separately in the [host trial results](docs/research/host-trials.md).

| Exercise | What BrainBrowser must demonstrate |
| --- | --- |
| [Editor and sidebar](test/explorer/README.md) | The public API supports stored and RAS coordinates, a physical point, linked slices, frame selection, signal inspection, Lightbox, cutaways and PNG export. Check reflected and permuted landmarks across eight frames. |
| [Portal-style replacement](docs/guides/portal.md) | Two mounts of the same scan remain independent. Replacing one stops its reads and releases its resources while the other still works. A new mount can use the same container. |
| [Cross-application findings](docs/guides/portal.md#reopen-an-editor-finding-in-rails) | Reopen an authorized revision and reproduce its value. Reject changes to the source revision, geometry or sample. The application decides access. |

### Library candidate checks

[Windows and Ubuntu](https://github.com/dlq/brainbrowser/actions/runs/50486865337)
and macOS produced identical archive and inventory hashes at `7b02c3b`.
The [package workflow](.github/workflows/geometry-package.yml) now also
compares the Linux and Windows content digests automatically. The Linux job
also verified conversion with the MINC command-line tools, including a
single calibration pair for the entire volume. The [browser matrix](https://github.com/dlq/brainbrowser/actions/runs/50486865311)
checked both classic builds on [22 MINC fixtures](test/verify-formats.mjs).
The [upgrade checks](test/verify-upgrade.mjs) compare sessions and 81
reference tiles with 35 earlier builds. Chromium, Firefox and WebKit
reproduced every tile and restored sessions across all 105 combinations
in the [Linux reference job](https://github.com/dlq/brainbrowser/actions/runs/50486865398/job/155780701312).
The [paired finding check](test/verify-paired-rollback.mjs) exchanged
1,750 records in both directions using the installed geometry modules in
Node. It confirmed 1,234 matching partners and correctly rejected 516
changed partners at historical rounding boundaries. The test deliberately
targets these boundaries, so the counts cannot estimate how often older
findings need review.

The pinned host scripts verified all eight cutaways in Chromium and WebKit. Firefox
used the slice fallback.
The [four scanner series](test/dicom/scanner/README.md) cover 16,842,752
sample positions and 676 landmarks per browser and build, including
2,732,828 CT padding samples that must be marked missing. Compare the
source and bundle across all three browsers.

On an Apple M3, Chromium on Metal passed the [MGZ and surface checks](test/registration/README.md),
including 12 cortical picks. Chromium and WebKit both reproduced all 512
independent volume and cutaway rays within one channel level on dev.40.
On dev.43, the [Linux checks](https://github.com/dlq/brainbrowser/actions/runs/50486865386/job/155780699075)
repeated these 512 comparisons in Chromium, Firefox and WebKit within the
same tolerance. The [camera replay](docs/guides/benchmark-viewer.md#repeat-the-volume-camera-regression)
on Apple M3 Metal preserved all 45,312,000 pick IDs. Hosted Safari 27.2
verified slice fallback. Repeat native Safari 3D and sleep recovery on
an active desktop. The PNG regression simulates a silent bitmap reset.

In the earlier dev.29 and dev.30 comparison, 24 trials per archive order
showed a timing difference. The median time to attach the segmentation was
about 137 ms for the first archive and 191 ms for the second in either
order. With the identical dev.31 archive on both sides of 24 pairs,
the two positions again differed (136 and 191 ms). Treat this as a
benchmark setup effect until the cause is isolated.
Chromium and WebKit also verified
[five label samples](test/registration/README.md#reproduce-the-label-checks-by-hand)
through the demo in both display conventions. The [macOS accessibility
probe](docs/guides/embedding.md) passed in WKWebView. [VS Code and remote
Code OSS](https://github.com/dlq/brainbrowser/actions/runs/50434762796) passed
all seven webview jobs. Human speech and focus trials remain open.

The [camera test](test/verify-volume-camera.mjs) checks four exact voxel
picks, two volume edges and two oblique rays at 1× and 2×. On an M3, a
79-view replay with dev.28 changed two picks and brightness by up to 25
levels. Dev.29 fixed the picks. On a reflected, sheared ramp two pixels
still changed by five levels when a ray switched between five and six
samples. Dev.30 counts half-voxel steps directly from the ray's path
through the image. Across 295 views per geometry (identity, oblique and
permuted), all 45,312,000 pick IDs matched after replay. Brightness
varied by at most one level. Repeat on a discrete GPU. Keep exact
comparisons for slice tiles.

[Hosted Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/50486865311/job/155616599119)
passed registered picks, PNG, paged findings, disposal and slice fallback.
The hosted WebGL2 context was lost. Local Safari 27.3 on an Apple M3
[verified the same package](docs/guides/embedding.md#verify-the-package-in-a-browser)
with `node test/safari.mjs --local`. Its five-voxel ray returned RGBA
(253, 253, 253, 255). A simulated slice loss kept the selected value
122, then the same 3D pick selected 102 after recovery. The native
[accessibility test](test/accessibility/README.md) verified the tinted
ray (253, 92, 92, 255) and cutaway (234, 234, 234, 255) in WKWebView.

### Coverage reporting and test gaps

Run [`npm run test:coverage`](test/README.md#runtime-coverage) for the
annotated HTML, JSON and LCOV reports. The [Chromium job](.github/workflows/browser-tests.yml)
checks minimum line and branch coverage per component and summarizes the
results. At [`7772192`](https://github.com/dlq/brainbrowser/commit/777219233134f225162a215842ad6ff0466cc0d3),
Node and Chromium exercised **98.18% of lines,
95.09% of branches and 100% of functions** across 82 runtime files.
The local suite passed 459 Node tests and 504 classic browser tests
(5,281 assertions). The [Linux converter job](https://github.com/dlq/brainbrowser/actions/runs/50486865337/job/155616599865)
ran the MINC command-line test skipped locally.

The [installed package](test/verify-embedding.mjs) runs independently
of instrumentation. The [source test](test/verify-volume3d.mjs)
also checks linked and hidden panels at both pixel densities.
Compare the 18,967 coverage counters across Linux and macOS. The [camera test](test/verify-volume-camera.mjs)
forces redraws at the same size and after resizing. Only a resize should
cancel aiming. The [component minimums](test/README.md#runtime-coverage) now require 95% line
and 88% branch coverage for classic code and 99% of each for plugins.

CI keeps reports for 30 days. [Source links and comparisons](test/coverage/report.mjs)
connect missed locations to the original source, verify totals against LCOV
and show file and component changes when the exact base report exists.
The [first automated comparison](https://github.com/dlq/brainbrowser/actions/runs/50353532476/job/155336756450)
matched the clean local checkout. The [GPU checks](test/verify-volume-failures.mjs)
now control when 3D startup resumes after cancellation or frame eviction.

The [branch history](https://github.com/dlq/brainbrowser/actions/runs/50356893765/job/155348487822)
keeps up to ten revisions when the previous report is available. The
[patch check](test/coverage/changes.mjs) flags untested source changes
even without an earlier report. Default branch trends begin when this
workflow reaches that branch. Raise component minimums as repeatable tests
land. Keep hardware, accessibility and independent image checks visible.

**Test priorities** start with incorrect measurements, stale results and
resource leaks. The table accounts for 174 missed lines and 386 missed
branch outcomes. Use `build/coverage/uncovered.md` for individual
locations. All measured outcomes on the six runtime lines changed
since [the last baseline](https://github.com/dlq/brainbrowser/commit/fac816a4f0c62dcf85c896f30410d2c5be8e3531)
ran in the local suite.
The [MINC regressions](test/minc-loader.test.mjs) cover shortened
HDF5 indexes that changed 240 to zero or 1,073,741,828 to one. Both
builds reproduced 48,000 values from [16 valid h5py files](test/formats/minc-layouts.py)
after overwrites, resizing and symbol deletion.

| Area | Lines missed | Branches missed | Functions missed | Next checks |
| --- | ---: | ---: | ---: | --- |
| [MINC 2 and HDF5](test/minc-loader.test.mjs) | 15 | 50 | 0 | Exercise variable-length metadata, heap and index limits and malformed datatype descriptors. Distinguish missing data from valid fill values. |
| [Other classic volume code](test/volume-lifecycle-test.js) | 33 | 101 | 0 | Check interleaved pointer, keyboard and touch input while a linked panel is being replaced. |
| [Geometry and progressive access](test/nifti-codec.test.mjs) | 33 | 42 | 0 | Interrupt cache fills and probes at each asynchronous boundary. Check invalid transforms, reslicing, temporal data and finding replay against known values. |
| [DICOM](test/dicom/verify.cjs) | 0 | 0 | 0 | Keep the physical phantom and independent anatomy checks separate. The pilot remains limited to supported regular stacks. |
| [Typed viewer](src/viewer/README.md) | 58 | 81 | 0 | Check layer changes during recovery and frame replacement with several lost canvases. |
| [Classic surfaces and workers](test/surface-lifecycle-test.js) | 29 | 92 | 0 | Exercise failures during scene replacement, allocation limits and unusual annotation and line geometry. |
| [Shared classic utilities](src/brainbrowser/lib) | 6 | 20 | 0 | Probe nested settings and removal of a target while an event is in flight. |

The [NIfTI-2 checks](test/nifti-codec.test.mjs) feed a scaled, big-endian scan
one compressed byte at a time. They verify preview geometry and samples
before the gzip trailer arrives and reject a bad checksum on completion.
The [paged reader checks](test/series.test.mjs) cancel a split scalar
and a short final page before it can evict valid samples. The
[two-panel recovery checks](test/verify-playback.mjs) compare the visible
slices, saved selection and exported PNG after a layer or frame changes.
The [HTTP checks](test/benchmark-remote.mjs) interrupt a two-byte sample
after one incorrect byte. The viewer must discard that byte and retry.
On a [72-frame diffusion scan](test/registration/ranges.md) repacked as
indexed gzip, Chromium, Firefox and WebKit closed the stalled response
for frame 0, displayed frame 71 and recovered the two endpoint values
108 and 109 without fetching frame 71 again.

Every instrumented function ran.
The totals exclude shader execution, vendor code, host integrations and
independent review.

For each group, review the remaining uncovered functions and branches after
the first regression. Add a failing case for each defect before fixing it.
Remove obsolete paths where safe and document unreachable or environment-specific
cases. Rerun ordinary tests and coverage together and record the remaining gaps.

### Large scan and playback checks

The [browser benchmark](docs/guides/benchmark-viewer.md) now covers the
128 × 128 × 64 × 120 int16 series. Chromium, WebKit and Firefox verified
a reflected landmark, its world coordinates, and the sequence 0 → 119 → 0
with values 9200 → −2700 → 9200. The same click and seeks passed with a
fixed opaque mask in Chromium. Sampling outside the label caught a
deliberately stale axial image that still showed the correct red marker.

On an M3 with Chromium 160 using software rendering, two runs in opposite
order gave these results. Each run had 20 measured cycles per mode and
a new viewer per cycle. The host kept the same 240 MiB source in memory.
Read totals below exclude the 352-byte header. Storage estimates subtract
the disposed page's backing storage after forced collection from the
corresponding live measurement in the last warmup.

| Access | Payload read by ready | Total after both seeks | Live storage above baseline at ready and last frame |
| --- | ---: | ---: | ---: |
| Sequential | 240 MiB | 240 MiB | 240 MiB |
| Paged | 2 MiB | 6 MiB | 2 MiB |

While the sequential reader waited for its first tail range it held 10 MiB,
including the next 8 MiB block. Both modes verified the first axial pixel
in about 32 ms at the median, including two animation callbacks. Paged
readiness covers one frame. Sequential readiness includes the deliberate
preview hold and the rest of the scan. Neither time measures screen presentation.
Backing storage after disposal returned to its warmup level in all four runs.
These samples cannot capture all transient allocations or GPU memory.

With dev.43, Chromium, Firefox and WebKit each ran the [eight-frame
fixture](test/benchmark-viewer.mjs) 100 times in each of three modes
(sequential, paged and paged with a registered mask). Each also ran 20
cycles with a 256³ volume and mask. All 960 measured disposals left zero
pending reads, playback callbacks, host children or workers. The browser
script hashes matched the modules in the private viewer archive and the
fixture at `7b02c3b`. In Chromium, backing storage, node count and
listener count were unchanged between the last warmup and final disposal
after garbage collection. The heap grew by 198.5–294.4 KiB across the
four runs. These counters exclude GPU memory.

In the [longer check](docs/guides/benchmark-viewer.md) on dev.36, Chromium
completed 1,000 cycles per mode. Every disposal cleared the same four
resources. Backing storage, node count and listener count stayed constant
across 101 samples per mode. After garbage collection, heap usage rose by
310 KiB without the mask and 401 KiB with it over the full run. Over the
last 100 cycles the changes were +0.5 KiB and −0.2 KiB respectively.
These measurements cover one browser and exclude GPU memory.

The [throttled HTTP check](docs/guides/benchmark-remote.md) tested 20 paged
and 20 gzip loads per engine with 16 KiB writes spaced at least 8 ms apart.
Each browser verified all 21 frame advances at each of 1, 2, 5 and 10 fps.
At 10 fps the delivered rate was about 9.1–9.2 fps on this eight-frame fixture.

On the [120-frame HTTP fixture](docs/guides/benchmark-remote.md#large-series),
Chromium, Firefox and WebKit verified the complete byte ranges and gzip
payload, rejected a changed revision and corrupt trailer, and stopped a
held HTTP response on disposal. The paged sequence loaded frames 0 and
119, interrupted frame 118 after half the cache had been replaced and
recovered on frame 1. The server sent 7,405,920 bytes including the header.
The full gzip response was 5,203,615 bytes for this highly compressible ramp.

Chromium on loopback showed all 119 advances at 1, 2 and 5 fps in two
dev.33 trials and one dev.35 trial. At 10 fps, dev.33 delivered 9.93 fps
without skips and 9.65 fps with three skips. Dev.35 delivered 9.52 fps
and skipped zero-based frames 15, 35, 60 and 84. These runs show that
playback can skip frames. They cannot establish a difference between
versions. The default [playback clock](src/viewer/playback.mts) follows
elapsed time. All displayed frames were in order and matched the expected
voxel and pixels.

For sequential review use `viewer.play(10, "every-frame")`. With dev.36,
the [HTTP trial](docs/guides/benchmark-remote.md#playback) delayed frame 1
by 350 ms. Chromium, Firefox and WebKit verified the value and two linked
pixels at all 119 advances. Each browser requested the entire source once
in ascending ranges. Elapsed time was 24–27 seconds because each 100 ms
interval starts after a successful draw. In a separate indexed gzip trial
on the [public diffusion scan](test/registration/ranges.md), a 350 ms delay
during frame 35 still yielded all 72 axial pixels and the NiBabel trace in
each engine. Use `await viewer.setFrame(i)` for manual stepping. These
checks cannot measure screen presentation or compositor drops.

In Chromium, live page backing storage above baseline was about 2 MiB at
both ends of the paged seek, 10.3 MiB during the held gzip preview and
240 MiB after gzip completion. Storage returned to within 1 KiB of baseline
after disposal. These snapshots include stream buffers visible to V8 and
exclude the server's source, GPU allocations and peaks between samples.
Repeat on target networks and hardware before setting playback budgets.

### Later work on speed and memory usage

**Current baseline.** In Chromium 160 on an Apple M3 using Metal, a 5°
keyboard turn of the resident [256³ reference MRI](test/registration/README.md)
took the following times. Each cell gives median / 95th percentile in
milliseconds for 288 turns. Four full rotations at 25° pitch, zoom √3 and
a 0–255 window returned to the same pixels without another texture upload.
The cutaway removed the right posterior superior octant at RAS voxel
(128, 128, 128). Each dev.35 run visited all three sizes in ascending
and descending order, reversing the order of full and cutaway views.

| Drawing buffer | dev.30 full | dev.35 full | dev.35 cutaway |
| --- | ---: | ---: | ---: |
| 256 × 256 | 4.4 / 5.0 | 4.4 / 5.0 | 4.2 / 4.9 |
| 512 × 512 | 11.2 / 14.1 | 11.1 / 13.6 | 10.5 / 12.8 |
| 1024 × 1024 | 41.3 / 49.1 | 39.1 / 46.0 | 37.4 / 44.0 |

These times run from key dispatch through synchronous pixel readback.
They exclude loading and screen presentation. Dev.30 is a historical
reference from a separate run. At 512² both versions fit
inside 16.7 ms at the 95th percentile on this scan. At 1024² both
exceeded that budget at the median. The [synthetic slab benchmark](docs/guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer)
also tests long rays through mostly empty space. Its dev.30 medians were
4.5, 17.7 and 75.8 ms for a 180° turn at the same three resolutions.

Keep voxel identities and cut boundaries as release checks. For later
optimization use the [benchmark protocol](docs/design/acceptance.md#testing-and-benchmarking)
to compare the same scans, builds and hardware under matched conditions.

1. **Speed.** Measure time to usable preview, complete load and displayed
   frame after a seek. Separate two-dimensional slices from layouts with
   3D enabled. Profile decoding, texture uploads and drawing before choosing
   an optimization. Report median and p95 across repeated paired runs.
2. **Memory.** Measure peak and retained memory during 4D loading, playback,
   cancellation, viewer switches and repeated panel replacements. Track
   decoded copies, browser buffers and GPU resources separately where
   measurable. Compare equivalent start and end states after disposal.
3. **Validation.** Recheck landmarks, intensities, frame order, cancellation
   and rollback on every candidate. Treat stale data, broken
   disposal and failures to open supported scans as correctness issues
   whenever they surface.

## Next decisions

1. Repeat the [T1 landmark checks](test/registration/README.md#reopen-landmarks-in-the-installed-viewer), [MGZ browser check](test/registration/README.md#open-the-same-mgz-in-the-browser) and [upgrade rehearsal](docs/guides/migration.md#rehearse-an-upgrade-and-rollback) on each candidate. Run the [camera replay](docs/guides/benchmark-viewer.md#repeat-the-volume-camera-regression) on a discrete GPU. Keep synthetic numerical regressions mandatory.
2. Run the [screen-reader trial](test/accessibility/README.md#manual-screen-reader-trial) and [independent landmark review](test/registration/README.md#reproduce-the-label-checks-by-hand). Compare classic and modern scenes in the library examples.
3. Repeat the [compatibility checks](#compatibility-with-host-applications) on candidate changes. Publish supported capabilities, limitations and migration steps with the candidate evidence.

## Upstream contributions

**Deferred.** Keep this work on the personal fork. The queue below records
the proposed sequence if upstream work resumes.

The [upstream queue](https://github.com/aces/brainbrowser/pulls) was checked
on 16 December 2026. The upstream default was `master` and the fork default
was `main`. Recheck both before branching. Keep the integration branch on
the fork. A PR should be understandable from a fresh upstream checkout.

1. **Finish existing reviews.** Keep [#378](https://github.com/aces/brainbrowser/pull/378)
   limited to cyclic axis order in `worldToVoxel()`. Leave the administrative
   rename with [#377](https://github.com/aces/brainbrowser/pull/377) and the
   upstream maintainers. A PR alone cannot change the repository setting.
2. **Offer one small regression and fix at a time.** Start with keyboard
   bounds and mixed static/dynamic playback. Follow with overlay frame
   selection and boundary pixels. Each can use a minimal classic QUnit page.
   Neither requires the new package. See the [porting notes](docs/audit.md#upstream-porting-notes).
3. **Separate storage from geometry.** Port NIfTI byte handling without the
   fork's metadata API. Submit MGH storage and axis spacing with their own
   fixtures. Test shared oblique step normalization in both loaders. Review
   reflected cursor and general inverse changes separately from #378.
4. **Coordinate existing work.** Share the DICOM spacing and sagittal evidence
   with [#376](https://github.com/aces/brainbrowser/pull/376) before offering a
   competing loader. Align any runner changes with [#374](https://github.com/aces/brainbrowser/pull/374)
   and setup instructions with [#369](https://github.com/aces/brainbrowser/pull/369).
   Treat the MINC converters as a separate tooling discussion.
5. **Seek design agreement first** on lifecycle, module boundaries, dependencies
   and licensing. Keep preview APIs, the research example and branch-specific
   documentation on the fork until a maintainer wants a scoped proposal.

Use the [contribution checklist](CONTRIBUTING.md#prepare-an-upstream-change).
Recheck this plan after upstream decisions or a verified milestone. Keep
execution logs in CI and benchmark procedures in the guides.
