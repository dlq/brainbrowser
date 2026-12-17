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
| P0 · Correctness | All 48 signed permutations, shear and [loader inverses](test/README.md#inverse-transforms-and-loader-compatibility). [NiBabel](test/nifti-reference/README.md), MINC and SciPy references. [Historical tests](docs/research/test-runner.md) pass on both pinned trees. | Check independent scanner landmarks and review [asset provenance](docs/research/inventory.md). |
| P1 · Lifecycle | [Classic teardown](docs/guides/classic.md) covers workers, parser queues, URLs, events and draw loops. [Two installed mounts](docs/guides/embedding.md) cover playback, cancellation, stale reads, disposal and remount under CSP. | Measure multiple viewers and host-owned listeners in the intended portals. |
| P1 · Toolchain and embedding | Locked classic builds, QUnit 3, Playwright, strict TypeScript 7 and two private packages. [VS Code](docs/guides/webview.md) 1.96.0 and stable passed on [macOS, Linux and Windows](https://github.com/dlq/brainbrowser/actions/runs/49956400414). [Native Safari 27.2](https://github.com/dlq/brainbrowser/actions/runs/49958215038/job/153986652358) on Intel macOS verified packaged viewer pixels, landmarks, PNG export and disposal. | Check a remote editor session, physical assistive technology and host-specific policies. Repeat the Safari check on target hardware. |
| P2.1–5 · Large scans | [NIfTI-1/2](docs/formats/progressive.md), single-response preview, strong ETag ranges, bounded paging, sparse probes and indexed gzip members. Corrupt tails invalidate previews. | Measure deployment-specific transport and decoder budgets. Ordinary gzip remains sequential. |
| S1 and D1–6 · Formats | MINC 1/2, MGH, PNG, overlays, [NiBabel GIFTI](test/gifti-reference/README.md) and regular [DICOM](docs/formats/dicom.md). Group selection, oblique positions, MONOCHROME polarity, windowing, padding, size limits and cancellation. | Expand independently reviewed scanner coverage. Compressed and enhanced DICOM stay outside the pilot. |
| Review | Paired findings, [nonlinear registration](docs/guides/deformation.md), reslicing, QC and temporal inspection. Indexed and expanded FreeSurfer picks on a 137,720-vertex mesh. | Obtain a shareable registered anatomical pair, expert-reviewed landmarks and motion transforms. |
| P2.6–11 · Slices and time | [Keyboard navigation, linked slices, Lightbox, PNG](test/verify-slices.mjs), session restore, [header timing](docs/formats/nifti-codec.md#frame-times), voxel plots and playback. [Throttled HTTP](docs/guides/benchmark-remote.md) with withheld tails and measured cadence. | Verify end-to-end latency and retained memory on host hardware and real networks. |
| P3 · Volume rendering | WebGL2 scalar raycasting, camera, linked cutaways and [analytical rays](test/verify-volume3d.mjs) on oblique, reflected and sheared grids. [256³ benchmark](docs/guides/benchmark-viewer.md#measure-the-webgl2-volume-renderer), context recovery and slice fallback. | Compare integrated and discrete target GPUs, physical display latency and host-specific octant semantics. |
| S2–3 · Surfaces | [Worker disposal](test/surface-lifecycle-test.js), locked SAX replacing the old GIFTI bundle. [Three r187](test/verify-modern-surface.mjs) covers six polygon worker formats, four scalar loaders, disconnected lines, colours, normals, picks, transparency, wireframe, annotations and stereo. [OrbitControls](test/verify-surface-controls.mjs) checks drag, wheel zoom, pan, reset, reprojection and remount. | Preserve r69 until classic scene interactions and dependent applications pass migration tests. |
| R1 · Distribution | [Clean private build and rollback](docs/guides/migration.md). Matching archive and [inventory hashes](docs/guides/candidate-inventory.md), notices and offline consumers. | Resolve example permissions, ownership, support windows, signing, registry control and deployment-specific licensing. No public release. |

## Next decisions

1. Validate candidate files and real hardware using the [benchmark protocol](docs/design/acceptance.md#testing-and-benchmarking). Keep synthetic numerical regressions mandatory.
2. Exercise accessible navigation with a screen reader and verify the remaining classic scene interactions before changing defaults.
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
