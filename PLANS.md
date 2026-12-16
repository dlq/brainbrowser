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
  classic Surface Viewer renders geometry. GPU volume rendering and
  crosshair-linked octant cutaways remain open.

## Next changes in priority order

Each row should produce one independently testable result. Work on fixtures
and maintenance can proceed alongside the viewer work.

| Priority | Deliverable | How to decide it is done |
| --- | --- | --- |
| 1 · Correctness | Close outstanding classic transform gaps and characterize unfamiliar files | A sheared NIfTI and a nonorthogonal MINC grid map known world landmarks correctly or report explicit lack of support. Include cross-format checks with independently produced files. |
| 2 · Lifecycle | Give each classic viewer a scoped event owner and an idempotent dispose operation | Mount twice, focus one, abort a load, remove both during playback, then remount. Count callbacks, workers, object URLs and live render loops. |
| 3 · Embedding | Extract a typed, independently installable slice viewer alongside the geometry package | A plain web page and an offline webview use the same public methods, local worker URLs and documented cleanup under a restrictive content policy. |
| 4 · Large scans | Add cancellable sampling across nonresident frames, bounded gzip expansion and revision-aware remote reads | Exercise cancellation, changing content, late corruption and rapid scrolling. Report bytes to first display, peak and retained bytes, and p95 interaction latency. |
| 5 · Formats | Validate real MINC conversion, HDF5 and NetCDF data, MGH, PNG and additional DICOM cases | Compare samples and spacings with independent readers. Reject unsupported pixel formats or inconsistent geometry. Add fixtures only with known redistribution terms. |
| 6 · Review | Validate anatomical cortical data and external displacement fields. Connect the indexed probe to classic mesh picking | Recover original vertex IDs, known distances, labels and paired samples in both directions. Test absent inverse fields and invalid support. |
| 7 · Slice and time controls | Finish three-plane and single-plane layouts, radiological labels, Lightbox, windowing, screenshots, playback and signal selection | Keep the same selected sample through rotation, layout changes, 4D navigation, export and restore. Support keyboard operation and test focus order. |
| 8 · GPU and surfaces | Prototype optional WebGL2 scalar raycasting, then linked octant cuts and picking. Upgrade the mesh renderer separately | Use known phantoms, all eight cutaways, context loss, texture budgets and a 2D fallback. Preserve FreeSurfer, GIFTI and OBJ picks. |
| 9 · Distribution | Resolve asset provenance, dependency upgrades, versioning, ownership and migration support | Rebuild and install from a clean checkout, document unsupported cases, agree on maintainers and review release contents. |

Start the GPU feasibility experiment once the coordinate contract is stable.
Evaluate migration in each host only after its [adoption checks](docs/research/README.md#bids-explorer-adoption-criteria)
pass. Keep public package names and stable API promises provisional.

## Upstream contributions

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
