# BrainBrowser roadmap

**Aim** — Select a point on a scan, follow it through time and across registered
images and surfaces, then reproduce the measurement in another application.
CBRAIN and BIDS Explorer are independent hosts. They own navigation, access,
archives, registration pipelines and persistence.

This is the active plan for the fork. See the [audit](docs/audit.md) for
evidence and the [acceptance criteria](docs/design/acceptance.md) for the
detailed P0–P3, surface, DICOM and release checks.

## What works on the fork

- The [classic viewers](docs/guides/classic.md) load slices and meshes.
  The fork tests source and bundle separately against known physical landmarks.
- The [private ESM package](src/geometry/README.md) supports JavaScript and
  TypeScript clients, including headless reports. The [scalar codec](docs/formats/nifti-codec.md)
  reads single-file NIfTI-1 and NIfTI-2. [Paged access](docs/formats/progressive.md)
  can keep just one frame or a group of stored slices in memory.
- The [research example](docs/guides/review.md) demonstrates paired findings,
  aligned comparisons, segmentation outlines, temporal inspection, dense
  surface picks and host-supplied displacement fields. Its fixtures are synthetic.
- [DICOM](docs/formats/dicom.md) is an optional regular-stack pilot. The
  classic Surface Viewer renders meshes. The [typed DOM viewer](src/viewer/README.md)
  supports linked slices, playback and optional WebGL2 volume rendering.
  Try [the local viewer](http://127.0.0.1:8011/viewer/) with `npm run review`.

## Milestone status

The identifiers refer to the [acceptance checks](docs/design/acceptance.md).
These results cover the fork's test inputs. Keep the release gates open
until their independent evidence is available.

| Workstream | Implemented and checked | Remaining validation or work |
| --- | --- | --- |
| P0 · Correctness | All 48 signed axis permutations, known shear and nonorthogonal landmarks, [inverse and format checks](test/README.md#inverse-transforms-and-loader-compatibility), independent MINC and SciPy references | Review real scanner geometry and outstanding [asset provenance](docs/research/inventory.md). Reconcile #374 separately if upstream work resumes. |
| P1 · Lifecycle | [Classic teardown](docs/guides/classic.md) covers workers, parser queues, URLs, events and draw loops. [Typed mounts](test/verify-viewer.mjs) cover two instances, supersession, abort, error, remount and nested CSP. | Measure multiple concurrent viewers in real hosts and audit host-owned listeners. |
| P1 · Toolchain and embedding | Locked classic build and offline jQuery 4 demo assets, QUnit 3, Playwright, strict TypeScript 7, two offline packages, checks of declarations and maps | Validate a real restricted webview, actual Safari, keyboard and assistive technology. |
| P2.1–5 · Large scans | [Sequential and paged NIfTI-1/2](docs/formats/progressive.md), native bounded gzip, snapshot ranges, cancellable seeks and sparse signals, provisional display, late corruption tests | Exercise deployment-specific transfer limits and seekable compression via host adapters. |
| S1 and D1–6 · Formats | MINC 1/2, MGH, PNG, overlays and regular [DICOM](docs/formats/dicom.md) with known sample values, refusal and privacy tests | Expand independent real-world coverage. Compressed and enhanced DICOM remain outside the supported pilot. |
| Review | Paired findings, [nonlinear registration](docs/guides/deformation.md), reslicing, QC and temporal inspection. Original indexed and expanded FreeSurfer picks on a 137,720-vertex mesh. | Obtain a shareable registered anatomical pair, expert-reviewed landmarks and motion transforms. |
| P2.6–11 · Slices and time | [Slices, Lightbox, PNG and export failure recovery](test/verify-slices.mjs), orientation, labels, zoom, session restore, signal and [playback](test/playback.test.mjs). [Benchmark](docs/guides/benchmark-viewer.md) covers 100 small cycles and a separate 256³ case. | Measure throttled remote latency, playback cadence and retained memory on target hardware. |
| P3 · Volume rendering | WebGL2 scalar raycasting, camera, crosshair-linked cutaways, [analytical rays and picking](test/verify-volume3d.mjs), texture limits and slice fallback | Validate integrated and discrete GPUs, large frames and oblique cuts in hosts. No full equivalence claim. |
| S2–3 · Surfaces | [Worker disposal](test/surface-lifecycle-test.js), GIFTI and MNI OBJ fixtures. [Optional r187 adapter](test/verify-modern-surface.mjs) matches original pick IDs and verifies opacity, wireframe and annotations. | Keep modified r69 until the replacement covers every supported loader, transform and interaction. Audit embedded GIFTI code. |
| R1 · Distribution | [Private builds and rollback](docs/guides/migration.md), matching package hashes, offline clients and preserved bundle credits | Resolve notices, maintainers, support windows, release signing, registry rights and host-specific license review. No public release. |

## Next decisions

1. Validate candidate files and real hardware using the [benchmark protocol](docs/design/acceptance.md#testing-and-benchmarking). Keep synthetic numerical regressions mandatory.
2. Migrate remaining legacy rendering and demo dependencies in isolated steps with parity checks. Preserve known working paths for all formats.
3. Check [host adoption](docs/research/README.md#bids-explorer-adoption-criteria) with each host team and agree on distribution responsibilities. Host defaults stay unchanged.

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
