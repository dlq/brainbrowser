# BrainBrowser roadmap

**Aim** — Select a point on a scan, follow it through time and across registered
images and surfaces, then reproduce the measurement in another application.
CBRAIN and BIDS Explorer are independent hosts. They own navigation, access,
archives, registration pipelines and persistence.

This is the active plan for the fork. See the [changelog](CHANGELOG.md),
[decision records](docs/design/decisions.md), [audit](docs/audit.md) and
[acceptance criteria](docs/design/acceptance.md).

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
and repeat the graphics tests on Safari and a discrete GPU. Distribution
still depends on example permissions, package ownership and support terms.

Viewer dev.31 releases the source on eight [stalled read paths](test/benchmark-retention.mjs),
including MGH, MGZ and indexed gzip. The classic viewers reject
[broken MINC 2 chunk links and ambiguous calibration](test/minc-loader.test.mjs)
and keep [wireframe opacity and colours](test/surface-lifecycle-test.js)
in sync when a worker finishes after a display change.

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
| P0 · Correctness | All 48 signed permutations, [mirrored slice ties](test/slice-layout.test.mjs), [oblique ties and adjacent samples](test/nifti1-test.js), shear and [loader inverses](test/README.md#inverse-transforms-and-loader-compatibility). [NIfTI-1/2 tests](test/nifti-codec.test.mjs) reject dependent sforms, and the classic [NIfTI](docs/formats/nifti-volume.md) and [MINC](docs/guides/classic.md#read-minc-values) readers preserve scaled sample precision. [Paired findings](test/paired-finding.test.mjs) and nearest overlays agree at half-voxel ties, including [different origins and both support edges](test/reslice.test.mjs). [NiBabel](test/nifti-reference/README.md), MINC and SciPy references. [Historical tests](docs/research/test-runner.md) pass on both pinned trees. Traced [all 39 historical example assets](docs/research/provenance.md) in Git. | Confirm redistribution rights and obtain independent anatomical review beyond the phantom checks. |
| P1 · Lifecycle | [Classic teardown](docs/guides/classic.md) covers workers, parser queues, URLs, events and draw loops. [Volume tests](test/volume-lifecycle-test.js) cover failed reads, immediate retry and replacement during panel creation. [Two installed mounts](docs/guides/embedding.md) cover playback, cancellation, [reentrant loads](test/verify-playback.mjs), stale reads, disposal and remount under CSP. [Failed draws](test/verify-playback.mjs) restore the prior measurement or clear an unreadable scan. Lightbox recovers on shorter stacks. The [retention test](test/benchmark-retention.mjs) checks collection of callback-owned bytes and detached documents even with retained cleanup handles or revoked image views, plus 32 cancelled requests queued behind a stalled transfer. The [portal replay](docs/guides/portal.md) exercises 100 AJAX replacements and independent mounts for the same file. | The [installed package](test/verify-embedding.mjs) alternates three reloads and three remounts during pending reads and releases them in reverse order. Repeat on target devices during accessibility review. |
| P1 · Toolchain and embedding | Locked classic builds, QUnit 3, Playwright, strict TypeScript 7 and two private packages. [Desktop VS Code and remote Code OSS](docs/guides/webview.md) validate range messages and PNG pixels. The [HTTPS extension test](docs/guides/webview.md#stream-a-public-scan-through-the-extension) cancels a preview, restores a 72-frame trace and checks 24 seeks. An [Explorer replay](test/explorer/README.md) uses the host’s own controls to recover the native, reflected and permuted probes across eight frames. The [native sidebar](test/explorer/README.md#native-imaging-sidebar) checks the RAS centre, all eight cuts, Lightbox and image export through the host controls. The [installed trial](test/explorer/README.md#installed-editor-trial) exercises the pinned preview manager, plain and gzip transport, inherited and irregular timing, missing and ambiguous sidecars, cancellation and truncation. An [editor finding in Rails](docs/guides/portal.md#reopen-an-editor-finding-in-rails) reproduces value 128 and rejects altered records and revoked access. [Browser](test/verify-accessibility.mjs) and [macOS accessibility checks](test/accessibility/README.md) cover slider numbering, focus and registered readouts across mounts. Desktop 1.96.0 and stable run on [three platforms](https://github.com/dlq/brainbrowser/actions/runs/50130798767). [Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/50195059166/job/154801826825) verified slice fallback on Intel macOS. | Check keyboard and screen reader use in the standalone embed with human reviewers. Repeat Safari checks on target hardware. |
| P2.1–5 · Large scans | [NIfTI-1/2](docs/formats/progressive.md), single-response preview, strong ETag ranges, bounded paging with short final pages, timer cancellation during immediate NIfTI, MGH and MGZ reads, sparse probes and indexed gzip members. Corrupt tails invalidate previews. A [live HTTPS check](docs/guides/benchmark-remote.md#live-https-transfer) cancels one request and checks a complete 72-frame acquisition against NiBabel. A separate [indexed trial](test/registration/ranges.md) repacks the scan on a host and verifies three frames, interrupted reads and revision changes across browser origins. | Repeat the [120-frame test](#large-scan-and-playback-checks) across target networks. Measure live decoder memory separately from host buffering. Ordinary gzip remains sequential. |
| S1 and D1–6 · Formats | MINC 1/2, MGH, PNG, overlays, [NiBabel GIFTI](test/gifti-reference/README.md) and regular [DICOM](docs/formats/dicom.md). Group selection, oblique positions, MONOCHROME polarity, windowing, unsigned implicit VR padding, size limits and cancellation. [Four physical phantom series](test/dicom/scanner/README.md) cover axial, sagittal and oblique planes, 16,842,752 samples and display pixels, all 83 origins and 676 RAS probes. | Seek independent anatomical review. Compressed and enhanced DICOM stay outside the pilot. |
| Review | [Two MNI templates](test/registration/README.md) cover 256 paired T1/T2 findings, a million-node warp, 32 human-rater landmark pairs and a 354,450-vertex tissue surface. [Frame-specific gradient rotations](docs/guides/inspection.md#preserve-diffusion-frame-identity) match SciPy after reordering. [Scanner and QSIPrep checks](test/registration/diffusion.md) cover three signed scanner directions, 2,016 gradient pairs and 41,664 signed triples. Two [image-only fits](test/registration/absolute.md) predict all 64 signed ACPC directions to within 0.051° on this acquisition. [Individual cortical surfaces](test/registration/README.md#individual-cortical-surfaces) match NiBabel at 295,519 midpoints. [Surface findings](docs/guides/surface-link.md#save-a-surface-finding) replay twelve browser picks headlessly and preserve distinct vertices that share a voxel. | Confirm the exact DWI registration if the original transform becomes available. Have experts review alignment and motion estimates. |
| P2.6–11 · Slices and time | [Linked slices and Lightbox](test/verify-slices.mjs), [three coordinate spaces and keyboard signal inspection](test/verify-voxel-entry.mjs), [header timing](docs/formats/nifti-codec.md#frame-times), [paged playback, pause and restore](test/verify-playback.mjs) and [captioned panel exports](test/verify-png.mjs). [Registered slice overlays](src/viewer/README.md#registered-slice-overlays) support fixed or linked frames, scalar maps, filled labels and boundaries. [Cortical labels](test/registration/check-mgz-overlay.mjs) check alignment, replay and canvas pixels. [Throttled HTTP](docs/guides/benchmark-remote.md) with withheld tails and measured cadence. [Paired classic and modern benchmarks](docs/guides/benchmark-baseline.md) verify visible picks. | Measure end-to-end latency and retained memory on representative hardware and networks. |
| P3 · Volume rendering | WebGL2 scalar raycasting with shared slice colour maps, [keyboard and pointer picking](docs/guides/embedding.md), camera, linked cutaways and [analytical rays](test/verify-volume3d.mjs) on oblique, reflected and sheared grids. [Registered 3D tint](src/viewer/README.md#tinting-a-volume) with independent whole-volume and cutaway rays on a 256³ FreeSurfer reconstruction. [256³ benchmark](docs/guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer), [paired MGZ measurements](test/registration/README.md#compare-two-viewer-archives), 4 MiB upload staging, context recovery and [slice fallback during cache eviction](test/verify-playback.mjs). [Native and world cuts](docs/guides/cutaway.md) with a comparison of 9,216 off-plane classifications against NiiVue. | Repeat the [Apple M3 Metal checks](docs/guides/benchmark-viewer.md#verify-a-registered-3d-tint) on target devices, including a discrete GPU. Check display latency and controls in the standalone viewer. |
| S2–3 · Surfaces | [Worker disposal, independent model colours and stale overlays](test/surface-lifecycle-test.js), [vertex and face checks](docs/guides/classic.md#surface-input-limits) and locked SAX for GIFTI. [Three r187](test/verify-modern-surface.mjs) covers six polygon worker formats, four scalar loaders, disconnected lines, colours, normals, picks, transparency and depth on shared buffers, wireframe, annotations, stereo and all [six classic view presets](src/viewer/README.md#whole-and-split-surface-views) on whole and split meshes. [Dense cortical picks](test/registration/README.md#pick-the-cortical-surfaces-in-a-browser) check original face and vertex IDs, thickness, annotations and linked MGZ samples across 591,030 triangles. [OrbitControls](test/verify-surface-controls.mjs) checks drag, wheel zoom, pan, reset, reprojection and remount. [Retention checks](test/surface-retention.test.mjs) verify that disposed handles and stale callbacks release mesh and annotation data. | Preserve r69 while applications migrate their own scene controls, UI and renderer integrations. |
| R1 · Distribution | [Clean private build and rollback](docs/guides/migration.md) covering plain, layered and tinted sessions from each previous build (dev.8–dev.30) to dev.31 and back. Independent TypeScript rebuilds verify installed modules, types and maps. Package checks validate installed README links. [Lockfile checks](scripts/locked-dependencies.mjs) cover all three dependency trees. The [advisory job](.github/workflows/geometry-package.yml) also checks development packages. [Full vendor notices](scripts/classic-notices.mjs) and a standalone license in the classic directory. Matching archive and [inventory hashes](docs/guides/candidate-inventory.md), notices and offline consumers. | Resolve example permissions, ownership, support windows, signing, registry control and deployment-specific licensing. No public release. |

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

For viewer dev.31 and geometry dev.24 at
[`6abd388`](https://github.com/dlq/brainbrowser/tree/6abd388b75ffeb258d683f08f1d13f8f1eb8ae49),
[Windows and Ubuntu](https://github.com/dlq/brainbrowser/actions/runs/50397911916)
and macOS produced identical archive and inventory hashes. The Linux job
also verified conversion with the MINC command-line tools, including a
single calibration pair for the entire volume. The [browser matrix](https://github.com/dlq/brainbrowser/actions/runs/50397911942)
checked both classic builds on [22 MINC fixtures](test/verify-formats.mjs).
The [upgrade checks](test/verify-upgrade.mjs) compare sessions and 81
reference tiles with 23 earlier builds. Check [boundary samples](test/verify-slices.mjs)
separately and reverify prior [paired findings](docs/guides/review.md#save-and-verify-the-pair).
Chromium, Firefox and WebKit reproduced every tile and restored sessions
when upgrading locally from dev.30 and rolling back. The
[hosted reference job](https://github.com/dlq/brainbrowser/actions/runs/50397911967/job/155492549115)
checks all 69 combinations of browser and previous version, the pinned
host scripts and live transfer behaviour.
The [four scanner series](test/dicom/scanner/README.md) cover 16,842,752
sample positions and 676 landmarks per browser and build, including
2,732,828 CT padding samples that must be marked missing. Compare the
source and bundle across all three browsers.

On an Apple M3, Chromium on Metal passed the [MGZ and surface checks](test/registration/README.md),
including 12 cortical picks. Chromium and WebKit both reproduced all 512
independent volume and cutaway rays within one channel level on dev.31.
In the earlier dev.29 and dev.30 comparison, 24 trials per archive order
showed a timing difference. The median time to attach the segmentation was
about 137 ms for the first archive and 191 ms for the second in either
order. Investigate this order effect before attributing it to a version.
Chromium and WebKit also verified
[five label samples](test/registration/README.md#reproduce-the-label-checks-by-hand)
through the demo in both display conventions. The [macOS accessibility
probe](docs/guides/embedding.md) passed in WKWebView. [VS Code and remote
Code OSS](https://github.com/dlq/brainbrowser/actions/runs/50397912200) passed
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

[Hosted Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/50397911942/job/155492550170)
passed registered picks, PNG, paged findings, disposal and slice fallback.
The minimal WebGL2 test lost its context. An earlier local Safari 27.3
run passed the five-voxel WebGL2 ray on the M3. Local Safari automation
was disabled during this round. Repeat the ray check on dev.31.

### Coverage reporting and test gaps

Run [`npm run test:coverage`](test/README.md#runtime-coverage) for the
annotated HTML, JSON and LCOV reports. The [Chromium job](.github/workflows/browser-tests.yml)
checks minimum line and branch coverage per component and summarizes the
results. At [`6abd388`](https://github.com/dlq/brainbrowser/tree/6abd388b75ffeb258d683f08f1d13f8f1eb8ae49)
Node and Chromium exercised **97.88% of lines, 94.17% of branches and
99.86% of functions** across 82 runtime files. At `0f7a5f8` the figures were
97.76%, 93.95% and 99.86%. The [Linux report](https://github.com/dlq/brainbrowser/actions/runs/50397911942/job/155492550194)
and local macOS run agreed on the covered or missed status of all 18,186
line, branch and function counters. Both exercised every measured classic
function and every branch of the optional DICOM plugin. The
[component minimums](test/README.md#runtime-coverage) now require 95% line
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
resource leaks. The table accounts for the 195 missed lines, 436 missed branch
outcomes and two uncalled functions at `6abd388`. Use `build/coverage/uncovered.md`
for individual locations. Both coverage runs exercised all measured
outcomes on the 71 changed runtime lines since [the previous roadmap](https://github.com/dlq/brainbrowser/commit/1c34e5fd11e1f71acf3f9a1a893a17902319d287).
The [MINC regressions](test/minc-loader.test.mjs) include a damaged tree
that silently replaced the final value of 240 with zero. A separate case
checks that a late calibration error publishes no partial scan and allows retry.

| Area | Lines missed | Branches missed | Functions missed | Next checks |
| --- | ---: | ---: | ---: | --- |
| [MINC 2 and HDF5](test/minc-loader.test.mjs) | 15 | 50 | 0 | Exercise variable-length metadata, heap and index limits and malformed datatype descriptors. Distinguish missing data from valid fill values. |
| [Other classic volume code](test/volume-lifecycle-test.js) | 34 | 108 | 0 | Check interrupted requests during panel replacement and late updates to linked overlay slices. |
| [Geometry and progressive access](test/nifti-codec.test.mjs) | 45 | 58 | 0 | Interrupt cache fills and probes at each asynchronous boundary. Check invalid transforms, reslicing, temporal data and finding replay against known values. |
| [DICOM](test/dicom/verify.cjs) | 0 | 0 | 0 | Keep the physical phantom and independent anatomy checks separate. The pilot remains limited to supported regular stacks. |
| [Typed viewer](src/viewer/README.md) | 63 | 92 | 2 | Check context loss during PNG export and pending restores. |
| [Classic surfaces and workers](test/surface-lifecycle-test.js) | 32 | 107 | 0 | Probe custom normal buffers during replacement and verify malformed model replies leave existing layers intact. |
| [Shared classic utilities](src/brainbrowser/lib) | 6 | 21 | 0 | Probe nested settings and removal of a target while an event is in flight. |

The two uncalled functions in [viewer input](src/viewer/input.mts) are
the rejection handler for closing an MGH iterator and the empty preview
callback passed by the standalone reader with previews disabled. Preserve
the [stream cleanup and retry checks](test/viewer-input.test.mjs) when
simplifying these paths. The totals exclude shader execution, vendor code,
host integrations and independent review.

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

The [throttled HTTP check](docs/guides/benchmark-remote.md) tested 20 paged
and 20 gzip loads per engine with 16 KiB writes spaced at least 8 ms apart.
Each browser verified all 21 frame advances at each of 1, 2, 5 and 10 fps.
At 10 fps the delivered rate was about 9.1–9.2 fps. The series is synthetic
and only eight frames long. Repeat on longer series and target networks
before setting a playback budget.

### Later work on speed and memory usage

**Current baseline.** In Chromium 160 on an Apple M3 using Metal, a 5°
keyboard turn of the resident [256³ reference MRI](test/registration/README.md)
took the following times. Each cell gives median / 95th percentile in
milliseconds for 288 turns. Four full rotations at 25° pitch, zoom √3 and
a 0–255 window returned to the same pixels without another texture upload.
The cutaway removed the right posterior superior octant at RAS voxel
(128, 128, 128). Archive order was reversed for the second pair.

| Drawing buffer | dev.29 full | dev.30 full | dev.30 cutaway |
| --- | ---: | ---: | ---: |
| 256 × 256 | 4.5 / 5.0 | 4.4 / 5.0 | 4.2 / 4.9 |
| 512 × 512 | 10.8 / 13.4 | 11.2 / 14.1 | 11.0 / 13.6 |
| 1024 × 1024 | 40.3 / 47.9 | 41.3 / 49.1 | 38.7 / 45.7 |

These times run from key dispatch through synchronous pixel readback.
They exclude loading and screen presentation. At 512² both versions fit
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

1. Use the [MGZ browser check](test/registration/README.md#open-the-same-mgz-in-the-browser) and [upgrade rehearsal](docs/guides/migration.md#rehearse-an-upgrade-and-rollback) on each candidate. Validate target hardware using the [benchmark protocol](docs/design/acceptance.md#testing-and-benchmarking). Keep synthetic numerical regressions mandatory.
2. Run the [screen-reader trial](docs/guides/embedding.md) and [independent landmark review](test/registration/README.md#reproduce-the-label-checks-by-hand). Compare classic and modern scenes in the library examples.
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
