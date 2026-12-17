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

The identifiers refer to the [acceptance checks](docs/design/acceptance.md).
These results cover the fork's test inputs. Keep the release gates open
until their independent evidence is available.

| Workstream | Implemented and checked | Remaining validation or work |
| --- | --- | --- |
| P0 · Correctness | All 48 signed permutations, [mirrored slice ties](test/slice-layout.test.mjs), shear and [loader inverses](test/README.md#inverse-transforms-and-loader-compatibility). [NIfTI-1/2 tests](test/nifti-codec.test.mjs) reject dependent sforms, and the [classic loader](docs/formats/nifti-volume.md) preserves scaled sample precision. [Paired findings](test/paired-finding.test.mjs) and nearest overlays agree at half-voxel ties, including [different origins and both support edges](test/reslice.test.mjs). [NiBabel](test/nifti-reference/README.md), MINC and SciPy references. [Historical tests](docs/research/test-runner.md) pass on both pinned trees. Traced [all 39 historical example assets](docs/research/provenance.md) in Git. | Confirm redistribution rights and obtain independent anatomical review beyond the phantom checks. |
| P1 · Lifecycle | [Classic teardown](docs/guides/classic.md) covers workers, parser queues, URLs, events and draw loops. [Two installed mounts](docs/guides/embedding.md) cover playback, cancellation, [reentrant loads](test/verify-playback.mjs), stale reads, disposal and remount under CSP. [Failed draws](test/verify-playback.mjs) restore the prior measurement or clear an unreadable scan. Lightbox recovers on shorter stacks. The [retention test](test/benchmark-retention.mjs) checks collection of callback-owned bytes and detached documents even with retained cleanup handles or revoked image views, plus 32 cancelled requests queued behind a stalled transfer. The [CBRAIN replay](docs/guides/portal.md) exercises the pinned controller action and templates during 100 AJAX replacements. Opening the same file twice exposes a duplicate ID. The [Rails trial](docs/guides/portal.md#exercise-rails-and-jquery-ujs) reproduces a relative template path failure and lost panel targets. A fixture-only partial lookup allows 100 UJS submissions with access checks. | Verify template lookup, persistent panel IDs, file plugins and access controls in a deployment. |
| P1 · Toolchain and embedding | Locked classic builds, QUnit 3, Playwright, strict TypeScript 7 and two private packages. [Desktop VS Code and remote Code OSS](docs/guides/webview.md) validate range messages and PNG pixels. The [HTTPS extension test](docs/guides/webview.md#stream-a-public-scan-through-the-extension) cancels a preview, restores a 72-frame trace and checks 24 seeks. An [Explorer replay](test/explorer/README.md) uses the host’s own controls to recover the native, reflected and permuted probes across eight frames. The [native sidebar](test/explorer/README.md#native-imaging-sidebar) checks the RAS centre, all eight cuts, Lightbox and image export through the host controls. The [installed trial](test/explorer/README.md#installed-editor-trial) exercises the pinned preview manager, plain and gzip transport, inherited and irregular timing, missing and ambiguous sidecars, cancellation and truncation. An [editor finding in Rails](docs/guides/portal.md#reopen-an-editor-finding-in-rails) reproduces value 128 and rejects altered records and revoked access. [Browser](test/verify-accessibility.mjs) and [macOS accessibility checks](test/accessibility/README.md) cover slider numbering, focus and registered readouts across mounts. Desktop 1.96.0 and stable run on [three platforms](https://github.com/dlq/brainbrowser/actions/runs/49962031521). [Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/49958215038/job/153986652358) runs on Intel macOS. | Check the deployed remote editor over a real network. Verify physical assistive technology and host-specific policies. Repeat Safari checks on target hardware. |
| P2.1–5 · Large scans | [NIfTI-1/2](docs/formats/progressive.md), single-response preview, strong ETag ranges, bounded paging with short final pages, timer cancellation during immediate NIfTI, MGH and MGZ reads, sparse probes and indexed gzip members. Corrupt tails invalidate previews. A [live HTTPS check](docs/guides/benchmark-remote.md#live-https-transfer) cancels one request and checks a complete 72-frame acquisition against NiBabel. A separate [indexed trial](test/registration/ranges.md) repacks the scan on a host and verifies three frames, interrupted reads and revision changes across browser origins. | Measure deployment-specific transport and decoder budgets. Ordinary gzip remains sequential. |
| S1 and D1–6 · Formats | MINC 1/2, MGH, PNG, overlays, [NiBabel GIFTI](test/gifti-reference/README.md) and regular [DICOM](docs/formats/dicom.md). Group selection, oblique positions, MONOCHROME polarity, windowing, unsigned implicit VR padding, size limits and cancellation. [Four physical phantom series](test/dicom/scanner/README.md) cover axial, sagittal and oblique planes, 16,842,752 samples and display pixels, all 83 origins and 676 RAS probes. | Seek independent anatomical review. Compressed and enhanced DICOM stay outside the pilot. |
| Review | [Two MNI templates](test/registration/README.md) cover 256 paired T1/T2 findings, a million-node warp, 32 human-rater landmark pairs and a 354,450-vertex tissue surface. [Frame-specific gradient rotations](docs/guides/inspection.md#preserve-diffusion-frame-identity) match SciPy after reordering. [Scanner and QSIPrep checks](test/registration/diffusion.md) cover three signed scanner directions, 2,016 gradient pairs and 41,664 signed triples. Two [image-only fits](test/registration/absolute.md) predict all 64 signed ACPC directions to within 0.051° on this acquisition. [Individual cortical surfaces](test/registration/README.md#individual-cortical-surfaces) match NiBabel at 295,519 midpoints. [Surface findings](docs/guides/surface-link.md#save-a-surface-finding) replay twelve browser picks headlessly and preserve distinct vertices that share a voxel. | Confirm the exact DWI registration if the original transform becomes available. Have experts review alignment and motion estimates. |
| P2.6–11 · Slices and time | [Linked slices and Lightbox](test/verify-slices.mjs), [three coordinate spaces and keyboard signal inspection](test/verify-voxel-entry.mjs), [header timing](docs/formats/nifti-codec.md#frame-times), [paged playback, pause and restore](test/verify-playback.mjs) and [captioned panel exports](test/verify-png.mjs). [Registered slice overlays](src/viewer/README.md#registered-slice-overlays) support fixed or linked frames, scalar maps, filled labels and boundaries. [Cortical labels](test/registration/check-mgz-overlay.mjs) check alignment, replay and canvas pixels. [Throttled HTTP](docs/guides/benchmark-remote.md) with withheld tails and measured cadence. [Paired classic and modern benchmarks](docs/guides/benchmark-baseline.md) verify visible picks. | Verify end-to-end latency and retained memory on host hardware and real networks. |
| P3 · Volume rendering | WebGL2 scalar raycasting with shared slice colour maps, [keyboard and pointer picking](docs/guides/embedding.md), camera, linked cutaways and [analytical rays](test/verify-volume3d.mjs) on oblique, reflected and sheared grids. [Registered 3D tint](src/viewer/README.md#tinting-a-volume) with independent whole-volume and cutaway rays on a 256³ FreeSurfer reconstruction. [256³ benchmark](docs/guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer), [paired MGZ measurements](test/registration/README.md#compare-two-viewer-archives), 4 MiB upload staging, context recovery and [slice fallback during cache eviction](test/verify-playback.mjs). [Native and world cuts](docs/guides/cutaway.md) with a comparison of 9,216 off-plane classifications against NiiVue. | Repeat the [Apple M3 Metal checks](docs/guides/benchmark-viewer.md#verify-a-registered-3d-tint) on target devices, including a discrete GPU. Check physical display latency and final controls in each application. |
| S2–3 · Surfaces | [Worker disposal and stale overlays](test/surface-lifecycle-test.js), [vertex and face checks](docs/guides/classic.md#surface-input-limits) and locked SAX for GIFTI. [Three r187](test/verify-modern-surface.mjs) covers six polygon worker formats, four scalar loaders, disconnected lines, colours, normals, picks, transparency and depth on shared buffers, wireframe, annotations, stereo and all [six classic view presets](src/viewer/README.md#whole-and-split-surface-views) on whole and split meshes. [Dense cortical picks](test/registration/README.md#pick-the-cortical-surfaces-in-a-browser) check original face and vertex IDs, thickness, annotations and linked MGZ samples across 591,030 triangles. [OrbitControls](test/verify-surface-controls.mjs) checks drag, wheel zoom, pan, reset, reprojection and remount. [Retention checks](test/surface-retention.test.mjs) verify that disposed handles and stale callbacks release mesh and annotation data. | Preserve r69 while applications migrate their own scene controls, UI and renderer integrations. |
| R1 · Distribution | [Clean private build and rollback](docs/guides/migration.md) covering plain, layered and tinted sessions across dev.8 through dev.17. Independent TypeScript rebuilds verify installed modules, types and maps. Package checks validate installed README links. [Lockfile checks](scripts/locked-dependencies.mjs) cover all three dependency trees. The [advisory job](.github/workflows/geometry-package.yml) also checks development packages. [Full vendor notices](scripts/classic-notices.mjs) and a standalone license in the classic directory. Matching archive and [inventory hashes](docs/guides/candidate-inventory.md), notices and offline consumers. | Resolve example permissions, ownership, support windows, signing, registry control and deployment-specific licensing. No public release. |

## Host pilots and adoption

**Correctness and working workflows come first.** Keep NiiVue as the
BIDS Explorer default and the registered CBRAIN viewer as the portal
default. Verify each opt-in path in the running application.

- Check stored IJK, RAS voxel indices, world millimetres, frame numbers and
  scaled values against an independent reference on reflected, oblique and
  4D scans. Repeat after changing orientation, contrast and layout.
- Cancel during preview and just after completion. Reject truncated files
  and stale or unauthorized reads. Verify that a new image can be opened,
  navigated and played without displaying values from a previous load.
- Open the same scan on both sides of CBRAIN QC. Verify independent controls,
  intact notes and a usable original viewer after switching back. Repeat
  with the pilot disabled and with an installed custom QC plugin.

### Library candidate checks

The [upgrade checks](test/verify-upgrade.mjs) compared viewer dev.17
with all nine archives from dev.8 through dev.16. Session rollback and
the 81 reference tiles passed in Chromium 160 and WebKit 27.2 on macOS
and Firefox 162 on Linux. The [new boundary fixture](test/verify-slices.mjs)
separately checks corrected pixels at exact half-voxel ties. Linux
Firefox used software WebGL2. Native macOS Firefox could not start its
temporary profile on this machine.

On 17 December 2026, viewer dev.17 and geometry dev.18 passed the
[Explorer control comparison](test/explorer/README.md) and the
[portal template replay](docs/guides/portal.md#same-file-in-both-panels)
in Chromium and WebKit. Explorer reproduced the three landmarks and all
eight cutaways. Each portal replay completed 100 replacements with 105
disposals and zero stale writes using the fixture's scoped IDs.
The [MNI references](test/registration/README.md) and
[registered MGZ checks](test/registration/README.md#open-the-same-mgz-in-the-browser)
also passed, including 512 cutaway and full-volume rays on Apple M3 Metal.
Repeat the checks below with the new package before wider adoption.

### Production-mode checks and open issues

Local checks on 17 December 2026 used the private viewer dev.16 and public
scans. Both host checkouts stayed unchanged. Keep the following checks in
the [host acceptance process](docs/design/acceptance.md#release-gates-and-project-practice).

- **BIDS Explorer `00360cf`.** Test the installed VSIX separately from the
  development extension. On VS Code 1.96 and 1.151 the ordinary package
  fell back to NiiVue when the pilot was requested. A disposable installation
  with separately staged pilot files exercised both renderers. Recheck
  playback with other windows open after a timeout on 1.96. The Volume
  slider still needs its own accessible name in the host.
- **CBRAIN `d0699037d`.** Exercise signed-in requests, precompiled assets,
  QC and denied reads with the deployment's URL prefix. The classic neuro
  plugin lost its colour map under `/portal`. Scratch changes fixed asset
  paths, labelled the classic controls and aligned the pilot slider with
  the displayed frame. The combined changes passed on local production
  Rails and MariaDB with Chromium, Firefox and WebKit. Verify the fixes
  in the host and plugin before wider use.
- **Still open.** Run a moderated keyboard and [screen reader trial](docs/guides/embedding.md)
  in both hosts. Check focus after Play and Pause, navigation at high zoom
  and return to the original viewer. Repeat on native Safari where applicable
  and on approved remote workspaces and deployed portal infrastructure.

### Later work on speed and memory usage

Once the workflows above pass, use the [benchmark protocol](docs/design/acceptance.md#testing-and-benchmarking)
to compare the same scans, builds and hardware under matched conditions.

1. **Speed.** Measure time to usable preview, complete load and displayed
   frame after a seek. Separate two-dimensional slices from layouts with
   3D enabled. Profile decoding, texture uploads and drawing before choosing
   an optimization. Report median and p95 across repeated paired runs.
2. **Memory.** Measure peak and retained memory during 4D loading, playback,
   cancellation, viewer switches and repeated QC replacements. Track
   decoded copies, browser buffers and GPU resources separately where
   measurable. Compare equivalent start and end states after disposal.
3. **Validation.** Recheck landmarks, intensities, frame order, access
   checks and rollback on every candidate. Treat stale data, broken
   disposal and failures to open supported scans as correctness issues
   whenever they surface.

## Next decisions

1. Use the [MGZ browser check](test/registration/README.md#open-the-same-mgz-in-the-browser) and [upgrade rehearsal](docs/guides/migration.md#rehearse-an-upgrade-and-rollback) on each candidate. Validate target hardware using the [benchmark protocol](docs/design/acceptance.md#testing-and-benchmarking). Keep synthetic numerical regressions mandatory.
2. Run the [screen-reader trial](docs/guides/embedding.md) and compare classic and modern scenes in the intended applications before changing defaults.
3. Repeat the isolated [Explorer trial](test/explorer/README.md) on candidate changes. Check [host adoption](docs/research/README.md#bids-explorer-adoption-criteria) with each host team and agree on distribution responsibilities. Host defaults stay unchanged.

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
