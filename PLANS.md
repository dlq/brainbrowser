# BrainBrowser roadmap

**Aim** — Select a point on a scan, follow it through time and across registered
images and surfaces, then reproduce the measurement in another application.
CBRAIN and BIDS Explorer are independent hosts. They own navigation, access,
archives, registration pipelines and persistence.

**Project priorities** — Make BrainBrowser easy to use, embed and contribute
to. Give [open science and reproducibility](#open-science-and-reproducibility)
equal weight when choosing features, reviewing changes and preparing releases.
Someone outside the project should be able to check how we got a result.

This is the active plan for the fork. See the [changelog](CHANGELOG.md),
[decision records](docs/design/decisions.md), [audit](docs/audit.md) and
[acceptance criteria](docs/design/acceptance.md).

## Current phase · Stabilize the private build

Keep **dev.43** as the stable private reference. Its archived ZIP and
checksums give us a fixed point before the refactoring passes. Compare
also with [dev.51](https://github.com/dlq/brainbrowser/tree/cfc2675ca505911d6c11906528e6b5c86dbc540b)
(geometry dev.36) to isolate changes since the last pass. The
[module boundaries](docs/design/architecture.md#module-boundaries) apply
to the [private candidate](docs/guides/candidate-inventory.md#assemble-the-dev52-evaluation-kit)
at [`18d7e49`](https://github.com/dlq/brainbrowser/tree/18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5)
with viewer dev.52 and geometry dev.37. Run the [migration checks](docs/guides/migration.md#rehearse-an-upgrade-and-rollback)
against both before considering a change to the evaluation pin.

To reproduce the dev.52 ZIP, start at that exact commit. The
[Linux, Windows and macOS builders](https://github.com/dlq/brainbrowser/actions/runs/50536349467)
matched the local SHA-256
`092d6f4282ab0fd1646517edefa27ed86a99de1e88650de6ddd77fb8acf06fac`.
Later roadmap edits leave the [package hashes](docs/design/package-review.md)
unchanged but produce a different ZIP because it records the checkout.

Independent anatomy and screen-reader trials and a discrete GPU replay
remain open. Keep the evaluation ZIP, its source revision and its hashes intact.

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

| Workstream | Evidence | Open decision or check |
| --- | --- | --- |
| P0 · Coordinates | [Physical landmarks](test/nifti-reference/README.md), 48 signed permutations and half-voxel ties | Independent anatomical review, including oblique images |
| P1 · Embedding | [Lifecycle, accessibility and offline installs](docs/guides/embedding.md) | Repeat keyboard, screen-reader and remount trials on deployment devices |
| P2 · Large scans | [Paged and progressive loading](docs/formats/progressive.md), [network trials](docs/guides/benchmark-remote.md) | Repeat 120-frame playback on target networks and isolate decoder memory |
| P2 · Slices and time | [Navigation, signals, Lightbox and export](test/README.md) | Measure latency and retention on representative hardware |
| Review | [Linked findings, registration, QC and diffusion](docs/design/acceptance.md#research-review-priorities) | Expert review of alignment and motion estimates. Confirm DWI registration if the original transform becomes available |
| P3 · Volume | [Camera replay, cutaways, picks and fallback](docs/guides/benchmark-viewer.md) | Discrete GPU, physical sleep recovery and target display checks |
| S1–S3 · Formats and surfaces | [Format checks](test/verify-formats.mjs), [mesh picking and colour](docs/guides/surface-link.md) | Retain r69 during migration. Compare vertex alpha before retiring the classic scene. Then [complete GIFTI and CIFTI-2 support](#surface-formats-after-stabilization) |
| D1–D6 · DICOM | [Series and patient geometry](test/dicom/README.md) | Independent review. Compressed and enhanced images stay outside the pilot |
| R1 · Distribution | [Rebuild, install and roll back](docs/guides/candidate-inventory.md) | Example rights, release and security owners, support windows, signing, registry control and deployment-specific licensing |

The [validation history](docs/research/validation.md) records earlier builds,
individual regression tests, device details and measurements.

## Open science and reproducibility

**Acceptance question** — Can another researcher reproduce the measurement
from documented inputs, explain what it means and tell when it is invalid?
Apply this to numerical changes, examples, benchmarks and published claims.

- **Make the first result checkable.** Give users a generated sample and an
  expected answer. At stored voxel (24, 24, 24) the [playback example](docs/guides/examples.md#playback)
  gives 144, 160, 176 and 192. For developers, the separate synthetic
  `npm run report --silent` example maps (1, 2, 3) to (12, 26, 42) mm
  and returns 321 and 3321 at zero-based frames 0 and 3.
- **Explain the measurement.** Document how to save and independently
  replay a [finding](docs/guides/examples.md#reproducible-findings). Record
  input and transform revisions, coordinate space, units, frame, registration
  direction, interpolation, missing values and software versions. Show a
  changed input being rejected. Keep the record usable outside the UI.
- **Make the evidence repeatable.** Ask contributors for a minimal fixture,
  a command, expected values and justified tolerances. Prefer an analytical
  answer or an independent tool. Turn the [dev.52 whole-image comparison](docs/research/validation.md#viewer-dev52)
  into a repeatable check against NiBabel in stored and RAS order. Report
  disagreements, skipped cases and hardware limits alongside successes.
- **Respect data access and credit.** Prefer synthetic inputs. For public
  data, record the source, version, checksum, citation and reuse terms.
  Provide download steps when redistribution is restricted. Keep private
  scans, paths, identifiers and sensitive findings out of public examples,
  logs and reports. Use a synthetic substitute for confidential cases.
- **Make releases citable.** Before public distribution, add a reviewed
  `CITATION.cff`, credit software and dataset contributors and plan a
  durable archive with a version-specific DOI. Link each release to its
  source, locked tools, [build inventory](docs/guides/candidate-inventory.md),
  checksums, methods and machine-readable results. Ask an independent
  contributor to reproduce a finding from a clean checkout and record gaps.

## User and developer experience

Make it easy to try a real task, embed the component, diagnose a problem
and trust the result. Keep the [consumer guides](docs/README.md#use-the-library)
and installed examples in step with every private build.

- **Now** — Require a successful [installed consumer check](test/README.md#library-consumers)
  on Linux, macOS and Windows. Keep framework dependencies in the isolated
  cookbook tests. Preserve a working plain HTML path.
- **Next** — Test the [same user and developer tasks](docs/design/positioning.md#make-the-first-use-worth-comparing)
  with first-time participants using BrainBrowser and a pinned NiiVue build.
  Aim for a correct first image within five minutes with the offline guide.
  Record source setup separately. Investigate any wrong result, failed recovery
  or inaccessible control before treating speed as a success.
- **Before distribution** — Recheck the [release decisions](docs/guides/migration.md#release-decisions-still-required).
  Compare actual onboarding results before making public usability claims.

### Deferred error handling and troubleshooting

Schedule a separate review after the private release rehearsal. The
[code audit](docs/audit.md) covered individual failures. Trace each failure
from the typed and classic loaders, workers and renderers through the public
API to the controls, readouts and announcements in the examples.

- Record which calls throw, reject, emit an event or fall back to slices.
  Check cancellation, duplicate reports and failures after a preview or
  successful load. Specify which measurements remain valid and when to
  clear them. Keep raw causes, file names and private URLs out of messages.
- Start with three cases reproduced on dev.51. A truncated file gets advice
  to try a smaller scan. A simulated loss of a slice canvas stops the playback
  example without an explanation. A custom clock that throws while scheduling
  playback can leave `viewer.playing` true.
- Test one actionable, accessible message per failure, quiet replacement
  of superseded requests, accurate controls and successful retry. Include
  keyboard and [screen reader trials](#accessibility-before-release).
- Expand [Troubleshooting](docs/guides/troubleshooting.md) by symptom.
  Show how to diagnose failed imports, incomplete reads, memory limits,
  playback, 3D fallback and failed exports. Include a tested host example
  that handles both events and rejected operations without reporting twice.

## Versions and revisions

Use the viewer version as shorthand for a private evaluation. Always record
both full package versions, the Git commit and the SHA-256 of each archive
and review ZIP in the release evidence. Keep the role of a build separate
from its number. Promoting a tested build changes the evaluation pin
without rebuilding the packages.

| Role | Viewer | Standalone geometry |
| --- | --- | --- |
| Stable private reference | `0.0.0-dev.43` | `0.0.0-dev.29` |
| Comparison | `0.0.0-dev.51` | `0.0.0-dev.36` |
| Next private evaluation | `0.0.0-dev.52` | `0.0.0-dev.37` |

- **Git revisions** identify the checkout. Tests, CI and site-only edits
  can advance the revision without changing either package.
- **Package versions** identify immutable archives. Increment each
  `dev.N` independently when its contents change, including packaged docs,
  license notices or metadata. A geometry change that ships inside the
  viewer also needs a viewer bump. Rebuilding identical bytes keeps the
  same version. Preserve previous hashes for upgrade and rollback tests.
- **Evaluation ZIPs** have their own checksums. A new review guide can
  change the ZIP while leaving both package versions alone.
- **Public releases** depend on the name and ownership decision below.
  For a new `@brainbrowser/viewer` package, propose `1.0.0-beta.1` under
  `next`, then `1.0.0` under `latest` after evaluation and support sign-off.
  Keep classic BrainBrowser at `2.5.6`. If ACES instead chooses to replace
  the classic package under its existing name, propose a `3.0.0` major
  release with a migration guide. Follow the [API versioning and deprecation
  policy](docs/design/public-api.md#versioning-and-deprecation) for supported releases.

## npm release strategy

Keep previews private and prepare a reproducible release candidate on the
fork. **Agree on ownership with ACES before publishing to npm.** That
discussion can proceed while [upstream code integration](#upstream-contributions)
is deferred. A public beta can precede a full merge if ACES agrees on the
source repository and release process.

1. **Agree on a permanent package name.** Propose a shared npm organization
   with multiple maintainers. Prefer `@brainbrowser/viewer` over a personal
   `@dlq` release. Confirm control of the scope, release authority, security
   contact and support policy with ACES. The current names are provisional.
   See [the earlier npm ownership discussion](https://github.com/aces/brainbrowser/issues/341).
2. **Prepare the viewer first.** The [support policy](docs/design/public-api.md)
   covers the viewer and its bundled geometry root. Keep the standalone
   package private for headless use and 3D experimental. Preserve existing
   preview imports. Complete the [outstanding validation](#milestone-status)
   for supported features.
3. **Rehearse publication.** Verify the package metadata, run `npm publish --dry-run`
   on the release candidate and test the exact archive in a clean app. Set up trusted publishing
   with release approval and provenance. Document how to roll back.
4. **Start with a beta under the `next` tag.** Reserve `latest` for a supported
   release after external evaluation. Verify the documentation and installed
   package at each stage.

### Private release rehearsal

From a clean checkout after setup, run `npm run test:release`. It checks
the [private archives](docs/design/package-review.md), the
[public API baseline](docs/design/public-api.md), npm's offline dry run
and fresh installs of each package. Keep [release evidence and rollback
instructions](docs/guides/candidate-inventory.md#rehearse-a-private-release)
with the candidate. The rehearsal grants no publishing authority.

The [archive and licensing review](docs/design/package-review.md) found
that minification can drop every BrainBrowser notice. Run the [bundle
test](test/README.md#library-consumers) on each release build. Before a
beta, confirm attribution, review the dated notices in both archives,
verify access to matching source and review the intended distribution.
Keep independent anatomy, accessibility, discrete GPU and ownership checks
open. Revisit the standalone [implementation helpers](docs/design/public-api.md#implementation-helpers)
only if preparing a separate geometry package for publication.

### npm release checklist

For each package published to npm, update the installation **and usage**
instructions as part of the same release.

- [ ] Confirm the published name, version, distribution tag and supported
  environments. Lead with the verified `npm install` command in the
  [README](README.md), [overview](docs/guides/overview.md), [quick start](docs/guides/getting-started.md)
  and package READMEs. Keep archive instructions for offline users and
  checkout instructions in [Contributing](CONTRIBUTING.md).
- [ ] Verify imports, type declarations, geometry access, loading and disposal
  in the [recipes](docs/guides/integrations.md), [plain HTML guide](docs/guides/embedding.md)
  and API examples. Document `npx` only if the package ships an executable.
- [ ] Install the published version in a fresh app without a BrainBrowser
  checkout. Run the documented JavaScript and TypeScript examples, confirm
  the sample voxel value, test a clean reinstall and verify the live
  [documentation](https://dlq.ca/brainbrowser/) and npm README.

## Accessibility before release

- Run the [installed viewer checks](docs/guides/embedding.md) on each candidate.
  Verify keyboard-only navigation, focus across layout changes and disposal,
  frame and voxel readouts, narrow layouts and forced colours. Repeat the
  [native macOS check](test/accessibility/README.md#check-the-macos-accessibility-tree)
  where available.
- Run the [manual screen reader trial](test/accessibility/README.md#manual-screen-reader-trial)
  with VoiceOver and Safari, then NVDA and Firefox on Windows. Record the
  actual speech, shortcut conflicts, unexpected repetitions and focus traps.
- Follow the [low vision and motor access checklist](test/accessibility/README.md#manual-release-checklist)
  for zoom, reflow, contrast, non-colour feedback, reduced motion and
  alternatives to dragging. Check 3D rotation separately for pointer-only use.
  Record untested combinations and distinguish library issues from host controls.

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

Run [the embedding tests](docs/guides/embedding.md) against the installed
package and compare [saved records and pixels](docs/guides/migration.md#rehearse-an-upgrade-and-rollback)
in both directions. See the [browser and host results](docs/research/validation.md#library-candidate-checks)
for limitations of specific devices.

## Coverage reporting and test gaps

Run [`npm run test:coverage`](test/README.md#runtime-coverage) for
the component reports. Read `build/coverage/uncovered.md` alongside the
[historical gaps](docs/research/validation.md#coverage-reporting-and-test-gaps).
Prioritize wrong measurements, stale results and leaks. Keep checks for
shaders, workers and assistive technology separate from JavaScript totals.
Raise minimums when coverage is repeatable.

For each group, review the remaining uncovered functions and branches after
the first regression. Add a failing case for each defect before fixing it.
Remove obsolete paths where safe and document unreachable or environment-specific
cases. Rerun ordinary tests and coverage together and record the remaining gaps.

## Surface formats after stabilization

**Goal** — Fully support GIFTI and CIFTI-2 in the typed library and viewer.
Start with [fMRIPrep outputs](https://fmriprep.org/en/stable/outputs.html).
Keep existing FreeSurfer and MNI OBJ meshes working. The [classic GIFTI
worker](docs/guides/classic.md) already reads triangles and a single scalar
or label array. It skips coordinate transforms and metadata. CIFTI-2 is
planned. Deliver and verify each step independently.

1. **FreeSurfer compatibility.** Preserve [MGH and MGZ](docs/formats/mgh.md)
   volumes and surface RAS registration. Support [per-vertex MGH measurements](https://surfer.nmr.mgh.harvard.edu/fswiki/mris_preproc)
   separately from voxel samples. Verify white, pial and inflated surfaces,
   thickness, curvature and annotation tables against the original vertex IDs.
2. **GIFTI geometry and overlays.** Expose typed readers for `.surf.gii`,
   `.shape.gii`, `.label.gii` and `.func.gii`. Preserve every array, intent,
   hemisphere, [coordinate transform](https://nipy.org/nibabel/reference/nibabel.gifti.html),
   metadata field, sparse vertex index, label and colour. Handle both byte
   orders, array orders and inline encodings. Resolve external arrays only
   through files supplied by the host. Test multiple maps and time points.
3. **CIFTI-2 dense maps.** Read the NIfTI-2 container and its XML mappings.
   Start with `.dscalar.nii`, `.dlabel.nii` and `.dtseries.nii`. Map both
   hemispheres to matched external meshes and subcortical samples to their
   voxel grid. Preserve omitted vertices as missing, including the medial
   wall. Validate structure, space, vertex order and mesh revision.
4. **Parcels and connectivity.** Cover the [Workbench mappings](https://www.humanconnectome.org/software/workbench-command/-cifti-help)
   for parcel scalars and time series, dense and parcellated connectivity,
   and mixed axes. Test both matrix directions. Load a selected row or column
   with bounded reads and support cancellation during replacement.
5. **Linked inspection.** Pick a vertex, parcel or voxel to inspect its label,
   scalar, time course or connectivity. Synchronize slices, mesh overlays and
   playback. Reopen a [finding](docs/guides/surface-link.md#save-a-surface-finding)
   with its original structure, vertex or voxel, map, frame and source revisions.
   Keep dataset discovery and authorization in host applications.

Require asymmetric synthetic fixtures and independent NiBabel and Connectome
Workbench comparisons. Test swapped hemispheres, wrong registrations, sparse
maps, malformed files, cancellation and disposal. Verify headless and browser
results agree across Chromium, Firefox and WebKit. Publish examples and a
format coverage table listing supported intents, encodings and limitations
before claiming full support.

## Large scan and playback checks

The [measured results](docs/research/validation.md#large-scan-and-playback-checks)
describe specific machines and data sources. Repeat the [remote protocol](docs/guides/benchmark-remote.md)
and [viewer disposal checks](docs/guides/benchmark-viewer.md) when changing
loading, frame selection or resource ownership.

## Later work on speed and memory usage

Performance work stays deferred. Keep the [graphics measurements](docs/research/validation.md#historical-graphics-measurements)
for comparison on similar hardware.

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

## Revisit the BrainBrowser license

Keep AGPL-3.0-or-later for now and continue the [release checks](#private-release-rehearsal).
When we discuss long-term stewardship with ACES and McGill, compare keeping
the current license with MPL-2.0, Apache-2.0 and MIT. Weigh ease of adoption
in research portals, desktop extensions and commercial applications against
how much we want improvements to BrainBrowser to remain open.

Use the [provenance review](docs/design/package-review.md#license-text-and-provenance)
to identify rights holders and permissions needed for the classic code and
the typed library separately. Record the decision and its rationale.
Obtain the necessary approvals before changing any license terms.

## Next decisions

1. Repeat the [T1 landmark checks](test/registration/README.md#reopen-landmarks-in-the-installed-viewer), [MGZ browser check](test/registration/README.md#open-the-same-mgz-in-the-browser) and [upgrade rehearsal](docs/guides/migration.md#rehearse-an-upgrade-and-rollback) on each candidate. Run the [camera replay](docs/guides/benchmark-viewer.md#repeat-the-volume-camera-regression) on a discrete GPU. Keep synthetic numerical regressions mandatory.
2. Run the [screen-reader trial](test/accessibility/README.md#manual-screen-reader-trial) and [independent landmark review](test/registration/README.md#reproduce-the-label-checks-by-hand). Compare classic and modern scenes in the library examples.
3. Repeat the [compatibility checks](#compatibility-with-host-applications) on candidate changes. Publish supported capabilities, limitations and migration steps with the candidate evidence.

## Upstream contributions

**Code integration is deferred.** Keep development on the fork. The
[npm ownership discussion](#npm-release-strategy) with ACES can start
before the proposed sequence of upstream changes below.

The [upstream queue](https://github.com/aces/brainbrowser/pulls) was checked
on 16 December 2026. The upstream default was `master`. The fork uses
`dev` for development and keeps `main` aligned with upstream. Recheck
the upstream default before branching. A PR should be understandable
from a fresh upstream checkout.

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
6. **Offer documentation hosting to ACES.** Once the library and build
   changes are accepted, validate the [Pages workflow](docs/design/pages.md)
   in `aces/brainbrowser`. Move the canonical links after deployment.
   Coordinate migration of the McGill widget, demos and downloads with
   their maintainers before retiring any service.

Use the [contribution checklist](CONTRIBUTING.md#prepare-an-upstream-change).
Recheck this plan after upstream decisions or a verified milestone. Keep
execution logs in CI and benchmark procedures in the guides.
