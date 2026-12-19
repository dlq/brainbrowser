# Validation history through viewer dev.53

This record preserves results for the builds and environments named below.
See the [active plan](../../PLANS.md) for pending decisions, the
[acceptance criteria](../design/acceptance.md) for test requirements
and the [refactor audit](../audit.md) for comparisons with dev.43.

## Viewer dev.53

The [candidate archives](../design/package-review.md) pair viewer dev.53
with unchanged geometry dev.37. The [error review](../design/errors.md)
covers playback recovery and classic surface diagnostics. Tests compare
saved selections and rendered tiles against dev.43 and dev.52.

The [whole-image comparison](../../test/registration/README.md#verify-every-sample)
now runs as part of the registration workflow. The packaged viewer matched
NiBabel on all 91,962,338 scalar values per order in both stored and
closest-RAS traversals. MNI and FreeSurfer results matched dev.52 exactly.
Each of Chromium, Firefox and WebKit reopened 64 independent anatomical
landmarks and matched 288 oblique panel pixels. Metal on the integrated
Apple M3 GPU checked 49,152 measured rays against the two references.
The maximum difference was one level per colour channel.

On the synthetic examples, the three engines passed the 320 CSS pixel
layout, keyboard focus, reduced motion and retry checks. Chromium also
exercised forced colours. The WKWebView accessibility tree check passed
on macOS. See [open manual and device trials](../../PLANS.md#accessibility-before-release).

## Viewer dev.52

Compare [viewer dev.52 and geometry dev.37](https://github.com/dlq/brainbrowser/blob/18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5/docs/design/package-review.md)
with dev.51 and the fixed dev.43 reference. The [regression cases](https://github.com/dlq/brainbrowser/commit/b62168fdd5a66be3d2f6285e0aa2236b872137f9)
exercise sheared half-voxel ties in both registration directions, missing
reslice samples, invalidated paired findings, malformed NIfTI-1 and NIfTI-2
qforms, world-coordinate overflow and classic DICOM window thresholds.

On macOS, the following automated checks passed with all three viewer
archives. The [reference data and procedures](../../test/registration/README.md)
use public scans and annotations. No images are included in the kit.

- NiBabel 5.5.0 and SciPy 1.18.1 reproduced the [NIfTI fixtures](../../test/nifti-reference/README.md)
  and deformation references. A separate comparison streamed the decoded
  values in stored order as little-endian doubles, normalizing signed zero.
  All eight digests matched NiBabel across 91,962,338 samples, including
  the 137-frame scan. The dev.52 traversal in closest RAS order also matched.
- The MNI atlas checks reproduced 256 paired findings and 225 displacement
  probes. Maximum absolute intensity differences for two oblique planes
  were below 8 × 10⁻¹¹. The test warp brought 19 of 32 landmark pairs closer.
  Agreement with reference sampling alone cannot validate that registration.
- The FreeSurfer reconstruction matched expected samples and labels at
  295,519 cortical midpoints. All 512 reverse probes agreed within
  2 × 10⁻¹⁶ mm. Chromium, Firefox and WebKit each reopened 64 independently
  annotated landmarks on two templates and checked three planes in both
  display conventions. Full and cutaway volume pixels agreed within one
  level per colour channel.
- With Metal on the integrated Apple M3 GPU, 24 measured pairs against
  each reference checked 49,152 full and cutaway rays. Maximum error
  was one level per RGB channel. This leaves discrete GPUs untested.
- Dev.52 read and returned saved sessions to each reference in all three
  engines. All 81 [slice tiles](../../test/verify-raster.mjs) matched
  byte for byte per comparison. The [macOS accessibility test](../../test/accessibility/README.md)
  also passed on dev.52. Keep independent anatomy, screen-reader and
  physical device trials open.

## Viewer dev.44

The [candidate](https://github.com/dlq/brainbrowser/tree/deb53e2d64035cb95bd6d776f98b008d9391d031)
uses viewer dev.44 and geometry dev.30. The [evaluation reference](../../PLANS.md#current-phase--stabilize-the-private-build)
remains viewer dev.43 and geometry dev.29. The [upgrade workflow](https://github.com/dlq/brainbrowser/actions/runs/50506181625)
rebuilt 36 previous viewers. All 108 combinations of archive and browser
engine passed the findings, rollback and slice pixel checks.

Both builds reopened the [64 T1 landmarks](../../test/registration/README.md#reopen-landmarks-in-the-installed-viewer)
in Chromium, Firefox and WebKit, on three planes in both display conventions.
A separate local check encoded two T1 crops in all 48 signed orientations
as NIfTI-1 sform and NIfTI-2 qform. Each build matched the independent
reader at 6,144 points. Across both directions all 12,288 findings reopened
and all 12,288 altered values failed verification. These checks address
coordinates and replay. A reviewer still needs to judge anatomical alignment.

The [native Safari trial](../guides/embedding.md#verify-the-package-in-a-browser)
on macOS 27.3 with an Apple M3 verified the dev.44 package. The five-voxel
ray returned RGBA (253, 253, 253, 255). During simulated slice loss, the
selection stayed at 122. The retry selected 102 after recovery. A separate
Safari replay started from a fixed camera at 2× display scale. Each build
retained all 45,312,000 pick IDs and all colour channels after resetting
and restoring the viewer. Chromium on Metal also passed the [interactive
camera replay](../guides/benchmark-viewer.md#repeat-the-volume-camera-regression)
and 512 registered MGZ rays within one colour level. Hosted Safari 27.2
verified the slice fallback. Physical sleep recovery and a discrete GPU
remain untested.

The [macOS accessibility probe](../../test/accessibility/README.md) passed.
Across the three browser engines, each of 19 automated keyboard and readout
checkpoints matched the reference. On macOS WebKit, Tab alone skipped
buttons in both builds. Option+Tab reached them. The [manual trial](../../test/accessibility/README.md#manual-screen-reader-trial)
still needs a person to assess speech, keyboard routing and focus.

## Correctness and lifecycle

Geometry dev.29 and viewer dev.40 keep [probes, labels and paired findings](../../test/paired-finding.test.mjs)
consistent when cropping a scan or moving a slice changes an unrelated
axis. A stored cursor just below a voxel boundary can round to an exact
tie in world coordinates. Preserve the stored cursor for replay. A point
given only as an exact world tie selects the higher stored index.

The viewer [cancels a file load](../../test/verify-load-lifecycle.mjs)
even if the first two bytes never arrive during gzip detection.
The optional [DICOM plugin](../../src/plugins/dicom.js) preserves the first
slice's patient position at [oblique voxel boundaries](../../test/dicom/pilot.cjs).
The plugin is available separately in the source checkout.
[Memory samples](../../test/dicom/README.md#sampled-decoder-memory) cover the
two historical DICOM candidates. Their sagittal errors persisted with
and without the debugger. These small phantoms cannot set a file limit.

The viewer keeps a [snapshot of an overlay grid](../../test/verify-overlay.mjs)
after the host releases its arrays. A lost 2D canvas blocks [PNG export](../../test/verify-png.mjs)
until a successful repaint. [Playback tests](../../test/verify-playback.mjs)
exercise recovery while a frame is being replaced. The [classic volume
viewer](../../test/volume-lifecycle/focus.js) ends gestures on focus loss and
revokes shortcuts when a panel is replaced.

The classic [MINC 2 reader](../../test/minc-loader.test.mjs) rejects shortened
chunk indexes and symbol tables that hid voxels or calibration. The
[surface viewer](../../test/verify-classic.mjs) restores the original pixels
after an export at a temporary zoom. The classic demo clears stale labels
and values when a picked mesh has no scalar data. Its tests also check
editing in scientific notation during a colour update.

The viewer rejects [invalid stream settings](../../test/viewer-input.test.mjs)
before opening a connection. Pass the [load signal to fetch](../formats/progressive.md#one-http-response)
so replacement also stops the transfer. [Ten stalled read paths](../../test/benchmark-retention.mjs)
release the source on cancellation. The [classic volume viewer](../../test/volume-lifecycle/overlays.js)
refreshes dependent overlays when a source changes frame. The [surface viewer](../../test/surface-lifecycle-test.html)
updates picks before the next draw and ignores controls for retired shapes.
[OBJ hard edges](../../test/surface-text-worker.test.mjs)
preserve original vertex IDs and authored normals. Missing corners in a
partially specified mesh use the triangle winding.

The [installed viewer test](../../test/registration/README.md#reopen-landmarks-in-the-installed-viewer)
checks 64 published landmarks across two T1 templates. It reopens each
finding and checks the pixel, directions and pointer selection on three
planes in both display conventions. Independent review remains open.

The 3D suite checks [camera replay, oblique sampling and voxel-face ties](../../test/verify-volume-camera.mjs)
alongside [3D readouts and fallback](../../test/verify-volume-failures.mjs).
A cursor change during upload must reach the cutaway and the visible
slices. If neither renderer can draw, the viewer clears the image and
refuses export until reload.
The [coverage plan](#coverage-reporting-and-test-gaps) tracks gaps in the
Node, Chromium and worker checks. Recent regressions cover [two active touch
panels](../../test/volume-lifecycle/rendering.js), [listeners added during a relay](../../test/event-model-test.js),
[PNG decoding and MINC dimensions](../../test/volume-lifecycle/formats.js).

| Workstream | Implemented and checked | Remaining validation or work |
| --- | --- | --- |
| P0 · Correctness | All 48 signed permutations, [mirrored slice ties](../../test/slice-layout.test.mjs), [oblique ties and adjacent samples](../../test/nifti1-test.js), shear and [loader inverses](../../test/README.md#inverse-transforms-and-loader-compatibility). [NIfTI-1/2 tests](../../test/nifti-codec.test.mjs) reject dependent sforms, and the classic [NIfTI](../formats/nifti-volume.md) and [MINC](../guides/classic.md#read-minc-values) readers preserve scaled sample precision. [Paired findings](../../test/paired-finding.test.mjs) and nearest overlays agree at half-voxel ties, including [different origins and both support edges](../../test/reslice.test.mjs). [NiBabel](../../test/nifti-reference/README.md), MINC and SciPy references. [Historical tests](../research/test-runner.md) pass on both pinned trees. Chromium also replays the [original six coordinate checks](../../test/verify-historical-coordinates.mjs) against the historical bundle. Traced [all 39 historical example assets](../research/provenance.md) in Git. | Confirm redistribution rights and obtain independent anatomical review beyond the phantom checks. |
| P1 · Lifecycle | [Classic teardown](../guides/classic.md) covers workers, parser queues, URLs, events and draw loops. [Volume tests](../../test/volume-lifecycle/loading.js) cover failed reads, immediate retry and replacement during panel creation. [Two installed mounts](../guides/embedding.md) cover playback, cancellation, [reentrant loads](../../test/verify-playback.mjs), stale reads, disposal and remount under CSP. [Failed draws](../../test/verify-playback.mjs) restore the prior measurement or clear an unreadable scan. Lightbox recovers on shorter stacks. The [retention test](../../test/benchmark-retention.mjs) checks collection of callback-owned bytes and detached documents even with retained cleanup handles or revoked image views, plus 32 cancelled requests queued behind a stalled transfer. The [portal replay](../guides/portal.md) exercises 100 AJAX replacements and independent mounts for the same file. | The [installed package](../../test/verify-embedding.mjs) alternates three reloads and three remounts during pending reads and releases them in reverse order. Repeat on target devices during accessibility review. |
| P1 · Toolchain and embedding | Locked classic builds, QUnit 3, Playwright, strict TypeScript 7 and two private packages. [Desktop VS Code and remote Code OSS](../guides/webview.md) validate range messages and PNG pixels. The [HTTPS extension test](../guides/webview.md#stream-a-public-scan-through-the-extension) cancels a preview, restores a 72-frame trace and checks 24 seeks. An [Explorer replay](../../test/explorer/README.md) uses the host’s own controls to recover the native, reflected and permuted probes across eight frames. The [native sidebar](../../test/explorer/README.md#native-imaging-sidebar) checks the RAS centre, all eight cuts, Lightbox and image export through the host controls. The [installed trial](../../test/explorer/README.md#installed-editor-trial) exercises the pinned preview manager, plain and gzip transport, inherited and irregular timing, missing and ambiguous sidecars, cancellation and truncation. An [editor finding in Rails](../guides/portal.md#reopen-an-editor-finding-in-rails) reproduces value 128 and rejects altered records and revoked access. [Browser](../../test/verify-accessibility.mjs) and [macOS accessibility checks](../../test/accessibility/README.md) cover slider numbering, focus and registered readouts across mounts. Desktop 1.96.0 and stable run on [three platforms](https://github.com/dlq/brainbrowser/actions/runs/50130798767). [Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/50195059166/job/154801826825) verified slice fallback on Intel macOS. | Check keyboard and screen reader use in the standalone embed with human reviewers. Repeat the [target browser check](../guides/embedding.md#verify-the-package-in-a-browser) on deployment hardware. |
| P2.1–5 · Large scans | [NIfTI-1/2](../formats/progressive.md), single-response preview, strong ETag ranges, bounded paging with short final pages, timer cancellation during immediate NIfTI, MGH and MGZ reads, sparse probes and indexed gzip members. Corrupt tails invalidate previews. A [live HTTPS check](../guides/benchmark-remote.md#live-https-transfer) cancels one request and checks a complete 72-frame acquisition against NiBabel. A separate [indexed trial](../../test/registration/ranges.md) repacks the scan on a host and verifies three frames, interrupted reads and revision changes across browser origins. | Repeat the [120-frame test](#large-scan-and-playback-checks) across target networks. Check peak decoder memory separately from browser buffering. Ordinary gzip remains sequential. |
| S1 and D1–6 · Formats | MINC 1/2, MGH, PNG, overlays, [NiBabel GIFTI](../../test/gifti-reference/README.md) and regular [DICOM](../formats/dicom.md). [Frame-of-reference isolation](../../test/dicom/verify.cjs), [session and export privacy](../../test/dicom/pilot.cjs), oblique positions, MONOCHROME polarity, windowing, unsigned implicit VR padding, size limits and cancellation. [Four physical phantom series](../../test/dicom/scanner/README.md) cover axial, sagittal and oblique planes, 16,842,752 samples and display pixels, all 83 origins and 676 RAS probes. | Seek independent anatomical review. Compressed and enhanced DICOM stay outside the pilot. |
| Review | [Two MNI templates](../../test/registration/README.md) cover 256 paired T1/T2 findings, a million-node warp, 32 human-rater landmark pairs and a 354,450-vertex tissue surface. [Frame-specific gradient rotations](../guides/inspection.md#preserve-diffusion-frame-identity) match SciPy after reordering. [Scanner and QSIPrep checks](../../test/registration/diffusion.md) cover three signed scanner directions, 2,016 gradient pairs and 41,664 signed triples. Two [image-only fits](../../test/registration/absolute.md) predict all 64 signed ACPC directions to within 0.051° on this acquisition. [Individual cortical surfaces](../../test/registration/README.md#individual-cortical-surfaces) match NiBabel at 295,519 midpoints. [Surface findings](../guides/surface-link.md#save-a-surface-finding) replay twelve browser picks headlessly and preserve distinct vertices that share a voxel. | Confirm the exact DWI registration if the original transform becomes available. Have experts review alignment and motion estimates. |
| P2.6–11 · Slices and time | [Linked slices and 24-tile Lightbox](../../test/verify-slices.mjs), [resident and paged signals in three orientations](../../test/verify-navigation.mjs), [three coordinate spaces and keyboard signal inspection](../../test/verify-voxel-entry.mjs), [header timing](../formats/nifti-codec.md#frame-times), [paged playback, pause and restore](../../test/verify-playback.mjs) and [captioned panel exports](../../test/verify-png.mjs). [Registered slice overlays](../../src/viewer/README.md#registered-slice-overlays) support fixed or linked frames, scalar maps, filled labels and boundaries. [Cortical labels](../../test/registration/check-mgz-overlay.mjs) check alignment, replay and canvas pixels. [Throttled HTTP](../guides/benchmark-remote.md) with withheld tails and measured cadence. [Paired classic and modern benchmarks](../guides/benchmark-baseline.md) verify visible picks. | Measure end-to-end latency and retained memory on representative hardware and networks. |
| P3 · Volume rendering | WebGL2 scalar raycasting with shared slice colour maps, [keyboard and pointer picking](../guides/embedding.md), camera, linked cutaways and [analytical rays](../../test/verify-volume3d.mjs) on oblique, reflected and sheared grids. [Registered 3D tint](../../src/viewer/README.md#tinting-a-volume) with independent whole-volume and cutaway rays on a 256³ FreeSurfer reconstruction. [256³ benchmark](../guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer), [paired MGZ measurements](../../test/registration/README.md#compare-two-viewer-archives), 4 MiB upload staging, context recovery and [slice fallback during cache eviction](../../test/verify-playback.mjs). [Native and world cuts](../guides/cutaway.md) with a comparison of 9,216 off-plane classifications against NiiVue. | Repeat the [Apple M3 Metal checks](../guides/benchmark-viewer.md#verify-a-registered-3d-tint) on target devices, including a discrete GPU. Check display latency and controls in the standalone viewer. |
| S2–3 · Surfaces | [Live worker disposal](../../test/verify-mesh.mjs), [independent model colours and stale overlays](../../test/surface-lifecycle/overlays.js), [vertex and face checks](../guides/classic.md#surface-input-limits) and locked SAX for GIFTI. [Three r187](../../test/verify-modern-surface.mjs) covers six polygon worker formats, four scalar loaders, disconnected lines, colours, normals, picks, transparency and depth on shared buffers, wireframe, annotations, stereo and all [six classic view presets](../../src/viewer/README.md#whole-and-split-surface-views) on whole and split meshes. [Dense cortical picks](../../test/registration/README.md#pick-the-cortical-surfaces-in-a-browser) check original face and vertex IDs, thickness, annotations and linked MGZ samples across 591,030 triangles. [OrbitControls](../../test/verify-surface-controls.mjs) checks drag, wheel zoom, pan, reset, reprojection and remount. [Retention checks](../../test/surface-retention.test.mjs) verify that disposed handles and stale callbacks release mesh and annotation data. | Preserve r69 while applications migrate their scene controls and UI. Check [vertex alpha](../guides/surface-link.md) when matching r69 opacity. |
| R1 · Distribution | [Clean private build and rollback](../guides/migration.md) covers plain and layered sessions from dev.8 through dev.42 to dev.43 and back. Dev.8 refuses unsupported tint, and later versions restore it. Independent TypeScript rebuilds verify installed modules, types and maps. Package checks validate installed README links. [Lockfile checks](../../scripts/locked-dependencies.mjs) cover all three dependency trees. The [advisory job](../../.github/workflows/geometry-package.yml) also checks development packages. [Full vendor notices](../../scripts/classic-notices.mjs) and a standalone license in the classic directory. Matching archive and [inventory hashes](../guides/candidate-inventory.md), notices and offline consumers. | Resolve example permissions, ownership, support windows, signing, registry control and deployment-specific licensing. No public release. |

## Library candidate checks

[Windows and Ubuntu](https://github.com/dlq/brainbrowser/actions/runs/50486865337)
and macOS produced identical archive and inventory hashes at `7b02c3b`.
The [package workflow](../../.github/workflows/geometry-package.yml) now also
compares the Linux and Windows content digests automatically. The Linux job
also verified conversion with the MINC command-line tools, including a
single calibration pair for the entire volume. The [browser matrix](https://github.com/dlq/brainbrowser/actions/runs/50486865311)
checked both classic builds on [22 MINC fixtures](../../test/verify-formats.mjs).
The [upgrade checks](../../test/verify-upgrade.mjs) compare sessions and 81
reference tiles with 35 earlier builds. Chromium, Firefox and WebKit
reproduced every tile and restored sessions across all 105 combinations
in the [Linux reference job](https://github.com/dlq/brainbrowser/actions/runs/50486865398/job/155780701312).
The [paired finding check](../../test/verify-paired-rollback.mjs) exchanged
1,750 records in both directions using the installed geometry modules in
Node. It confirmed 1,234 matching partners and correctly rejected 516
changed partners at historical rounding boundaries. The test deliberately
targets these boundaries, so the counts cannot estimate how often older
findings need review.

The pinned host scripts verified all eight cutaways in Chromium and WebKit. Firefox
used the slice fallback.
The [four scanner series](../../test/dicom/scanner/README.md) cover 16,842,752
sample positions and 676 landmarks per browser and build, including
2,732,828 CT padding samples that must be marked missing. Compare the
source and bundle across all three browsers.

On an Apple M3, Chromium on Metal passed the [MGZ and surface checks](../../test/registration/README.md),
including 12 cortical picks. Chromium and WebKit both reproduced all 512
independent volume and cutaway rays within one channel level on dev.40.
On dev.43, the [Linux checks](https://github.com/dlq/brainbrowser/actions/runs/50486865386/job/155780699075)
repeated these 512 comparisons in Chromium, Firefox and WebKit within the
same tolerance. The [camera replay](../guides/benchmark-viewer.md#repeat-the-volume-camera-regression)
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
[five label samples](../../test/registration/README.md#reproduce-the-label-checks-by-hand)
through the demo in both display conventions. The [macOS accessibility
probe](../guides/embedding.md) passed in WKWebView. [VS Code and remote
Code OSS](https://github.com/dlq/brainbrowser/actions/runs/50434762796) passed
all seven webview jobs. Human speech and focus trials remain open.

The [camera test](../../test/verify-volume-camera.mjs) checks four exact voxel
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
[verified the same package](../guides/embedding.md#verify-the-package-in-a-browser)
with `node test/safari.mjs --local`. Its five-voxel ray returned RGBA
(253, 253, 253, 255). A simulated slice loss kept the selected value
122, then the same 3D pick selected 102 after recovery. The native
[accessibility test](../../test/accessibility/README.md) verified the tinted
ray (253, 92, 92, 255) and cutaway (234, 234, 234, 255) in WKWebView.

## Coverage reporting and test gaps

Run [`npm run test:coverage`](../../test/README.md#runtime-coverage) for the
annotated HTML, JSON and LCOV reports. The [Chromium job](../../.github/workflows/browser-tests.yml)
checks minimum line and branch coverage per component and summarizes the
results. At [`7772192`](https://github.com/dlq/brainbrowser/commit/777219233134f225162a215842ad6ff0466cc0d3),
Node and Chromium exercised **98.18% of lines,
95.09% of branches and 100% of functions** across 82 runtime files.
The local suite passed 459 Node tests and 504 classic browser tests
(5,281 assertions). The [Linux converter job](https://github.com/dlq/brainbrowser/actions/runs/50486865337/job/155616599865)
ran the MINC command-line test skipped locally.

The [installed package](../../test/verify-embedding.mjs) runs independently
of instrumentation. The [source test](../../test/verify-volume3d.mjs)
also checks linked and hidden panels at both pixel densities.
Compare the 18,967 coverage counters across Linux and macOS. The [camera test](../../test/verify-volume-camera.mjs)
forces redraws at the same size and after resizing. Only a resize should
cancel aiming. The [component minimums](../../test/README.md#runtime-coverage) now require 95% line
and 88% branch coverage for classic code and 99% of each for plugins.

CI keeps reports for 30 days. [Source links and comparisons](../../test/coverage/report.mjs)
connect missed locations to the original source, verify totals against LCOV
and show file and component changes when the exact base report exists.
The [first automated comparison](https://github.com/dlq/brainbrowser/actions/runs/50353532476/job/155336756450)
matched the clean local checkout. The [GPU checks](../../test/verify-volume-failures.mjs)
now control when 3D startup resumes after cancellation or frame eviction.

The [branch history](https://github.com/dlq/brainbrowser/actions/runs/50356893765/job/155348487822)
keeps up to ten revisions when the previous report is available. The
[patch check](../../test/coverage/changes.mjs) flags untested source changes
even without an earlier report. Default branch trends begin when this
workflow reaches that branch. Raise component minimums as repeatable tests
land. Keep hardware, accessibility and independent image checks visible.

**Test priorities** start with incorrect measurements, stale results and
resource leaks. The table accounts for 174 missed lines and 386 missed
branch outcomes. Use `build/coverage/uncovered.md` for individual
locations. All measured outcomes on the six runtime lines changed
since [the last baseline](https://github.com/dlq/brainbrowser/commit/fac816a4f0c62dcf85c896f30410d2c5be8e3531)
ran in the local suite.
The [MINC regressions](../../test/minc-loader.test.mjs) cover shortened
HDF5 indexes that changed 240 to zero or 1,073,741,828 to one. Both
builds reproduced 48,000 values from [16 valid h5py files](../../test/formats/minc-layouts.py)
after overwrites, resizing and symbol deletion.

| Area | Lines missed | Branches missed | Functions missed | Next checks |
| --- | ---: | ---: | ---: | --- |
| [MINC 2 and HDF5](../../test/minc-loader.test.mjs) | 15 | 50 | 0 | Exercise variable-length metadata, heap and index limits and malformed datatype descriptors. Distinguish missing data from valid fill values. |
| [Other classic volume code](../../test/volume-lifecycle-test.html) | 33 | 101 | 0 | Check interleaved pointer, keyboard and touch input while a linked panel is being replaced. |
| [Geometry and progressive access](../../test/nifti-codec.test.mjs) | 33 | 42 | 0 | Interrupt cache fills and probes at each asynchronous boundary. Check invalid transforms, reslicing, temporal data and finding replay against known values. |
| [DICOM](../../test/dicom/verify.cjs) | 0 | 0 | 0 | Keep the physical phantom and independent anatomy checks separate. The pilot remains limited to supported regular stacks. |
| [Typed viewer](../../src/viewer/README.md) | 58 | 81 | 0 | Check layer changes during recovery and frame replacement with several lost canvases. |
| [Classic surfaces and workers](../../test/surface-lifecycle-test.html) | 29 | 92 | 0 | Exercise failures during scene replacement, allocation limits and unusual annotation and line geometry. |
| [Shared classic utilities](../../src/brainbrowser/lib) | 6 | 20 | 0 | Probe nested settings and removal of a target while an event is in flight. |

The [NIfTI-2 checks](../../test/nifti-codec.test.mjs) feed a scaled, big-endian scan
one compressed byte at a time. They verify preview geometry and samples
before the gzip trailer arrives and reject a bad checksum on completion.
The [paged reader checks](../../test/series.test.mjs) cancel a split scalar
and a short final page before it can evict valid samples. The
[two-panel recovery checks](../../test/verify-playback.mjs) compare the visible
slices, saved selection and exported PNG after a layer or frame changes.
The [HTTP checks](../../test/benchmark-remote.mjs) interrupt a two-byte sample
after one incorrect byte. The viewer must discard that byte and retry.
On a [72-frame diffusion scan](../../test/registration/ranges.md) repacked as
indexed gzip, Chromium, Firefox and WebKit closed the stalled response
for frame 0, displayed frame 71 and recovered the two endpoint values
108 and 109 without fetching frame 71 again.

Every instrumented function ran.
The totals exclude shader execution, vendor code, host integrations and
independent review.

## Large scan and playback checks

The [browser benchmark](../guides/benchmark-viewer.md) now covers the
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
fixture](../../test/benchmark-viewer.mjs) 100 times in each of three modes
(sequential, paged and paged with a registered mask). Each also ran 20
cycles with a 256³ volume and mask. All 960 measured disposals left zero
pending reads, playback callbacks, host children or workers. The browser
script hashes matched the modules in the private viewer archive and the
fixture at `7b02c3b`. In Chromium, backing storage, node count and
listener count were unchanged between the last warmup and final disposal
after garbage collection. The heap grew by 198.5–294.4 KiB across the
four runs. These counters exclude GPU memory.

In the [longer check](../guides/benchmark-viewer.md) on dev.36, Chromium
completed 1,000 cycles per mode. Every disposal cleared the same four
resources. Backing storage, node count and listener count stayed constant
across 101 samples per mode. After garbage collection, heap usage rose by
310 KiB without the mask and 401 KiB with it over the full run. Over the
last 100 cycles the changes were +0.5 KiB and −0.2 KiB respectively.
These measurements cover one browser and exclude GPU memory.

The [throttled HTTP check](../guides/benchmark-remote.md) tested 20 paged
and 20 gzip loads per engine with 16 KiB writes spaced at least 8 ms apart.
Each browser verified all 21 frame advances at each of 1, 2, 5 and 10 fps.
At 10 fps the delivered rate was about 9.1–9.2 fps on this eight-frame fixture.

On the [120-frame HTTP fixture](../guides/benchmark-remote.md#large-series),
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
versions. The default [playback clock](../../src/viewer/playback.mts) follows
elapsed time. All displayed frames were in order and matched the expected
voxel and pixels.

For sequential review use `viewer.play(10, "every-frame")`. With dev.36,
the [HTTP trial](../guides/benchmark-remote.md#playback) delayed frame 1
by 350 ms. Chromium, Firefox and WebKit verified the value and two linked
pixels at all 119 advances. Each browser requested the entire source once
in ascending ranges. Elapsed time was 24–27 seconds because each 100 ms
interval starts after a successful draw. In a separate indexed gzip trial
on the [public diffusion scan](../../test/registration/ranges.md), a 350 ms delay
during frame 35 still yielded all 72 axial pixels and the NiBabel trace in
each engine. Use `await viewer.setFrame(i)` for manual stepping. These
checks cannot measure screen presentation or compositor drops.

In Chromium, live page backing storage above baseline was about 2 MiB at
both ends of the paged seek, 10.3 MiB during the held gzip preview and
240 MiB after gzip completion. Storage returned to within 1 KiB of baseline
after disposal. These snapshots include stream buffers visible to V8 and
exclude the server's source, GPU allocations and peaks between samples.
Repeat on target networks and hardware before setting playback budgets.

## Historical graphics measurements

**Measured baseline.** In Chromium 160 on an Apple M3 using Metal, a 5°
keyboard turn of the resident [256³ reference MRI](../../test/registration/README.md)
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
exceeded that budget at the median. The [synthetic slab benchmark](../guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer)
also tests long rays through mostly empty space. Its dev.30 medians were
4.5, 17.7 and 75.8 ms for a 180° turn at the same three resolutions.
