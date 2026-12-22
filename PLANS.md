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

**Automated preparation passed. The public beta is still on hold.** Keep
both npm packages private. Continue private verification, [hardware testing](#hardware-testing)
and [decisions with ACES](#discussion-with-aces). [Human scientific and linguistic
approval](#human-review) is deferred, not waived.

- **Stable reference** — [dev.43 with geometry dev.29](#reproduce-the-stable-reference).
  Use [dev.52](https://github.com/dlq/brainbrowser/tree/18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5)
  only to isolate changes from the previous evaluation.
- **Frozen evaluation** — [dev.53 with geometry dev.37](https://github.com/dlq/brainbrowser/tree/3888a226a79d40d6482b5cde644ae32f7650822b).
  Rebuild the [private kit](docs/guides/candidate-inventory.md#assemble-the-dev53-evaluation-kit)
  at `3888a22` and verify the [pinned hashes](test/private-build/references.json).
  Its ZIP SHA-256 is `48b011fcb7ddcc4896e0cb0c128da71a380973eb20510e6fd15f88f43bc4a71d`.
- **Private development** — Viewer dev.58 on geometry dev.37 is the current
  private development baseline at [7d2e1f1](https://github.com/dlq/brainbrowser/tree/7d2e1f1e8bcf82dca39c5746ec6f477986823117).
  All 38 applicable dev jobs passed, including Pages and CodeQL.
  Test [viewer languages](src/viewer/README.md#change-the-viewer-language)
  against frozen dev.53 before promoting any new evaluation. Keep the same
  anonymous measurements and findings through each language switch.
- **Verified guides and tests** — [`a7de1771`](https://github.com/dlq/brainbrowser/tree/a7de177149ad4144c59f70323c1139b355e0eeb5)
  kept both npm archives byte-identical. At 200% text size the number of
  overflowing layouts dropped from 39 of 90 to zero. Use this revision for
  repeatable onboarding and accessibility trials. The frozen ZIP retains
  its earlier guides. Record the UI revision separately for trials of
  the [live MRI examples](docs/guides/examples.md).

### Completed automated checks

At `a7de1771` all **33 jobs in seven workflows** passed. The
[release report](docs/guides/candidate-inventory.md#collect-the-release-report)
records the exact revision, hashes, results and open reviews. Keep it private.

- [Independent builds](https://github.com/dlq/brainbrowser/actions/runs/50558596887)
  reproduced the kits, rebuilt from a source download and rehearsed
  withdrawal and rollback on a local registry. [Package checks](https://github.com/dlq/brainbrowser/actions/runs/50558596895)
  covered clean installs. Real npm permissions remain untested.
- The [installed viewer](https://github.com/dlq/brainbrowser/actions/runs/50558596926)
  matched NiBabel on 91,962,338 samples across eight images in each of
  stored and closest RAS order. [Upgrade and rollback](https://github.com/dlq/brainbrowser/actions/runs/50558596882)
  passed for 45 prior versions in three browser engines, with 10,935 identical tiles.
- [Browsers and Safari](https://github.com/dlq/brainbrowser/actions/runs/50558596858),
  [VS Code fixtures](https://github.com/dlq/brainbrowser/actions/runs/50558596884)
  and [Pages guides and examples](https://github.com/dlq/brainbrowser/actions/runs/50558596840)
  passed. Host adoption remains with BIDS Explorer and CBRAIN.

### Combined integration

The localization head [0436f37](https://github.com/dlq/brainbrowser/tree/0436f37f456ef1038673288f4d9b6b42a167096e) passed 47 applicable jobs across push and pull request (three intentional skips); the compatibility head [8927b4d](https://github.com/dlq/brainbrowser/tree/8927b4d3d7be4b88dc64dfb527412b3a15d368e8) passed 31 applicable push jobs (two intentional skips). Both descend from dev at f86eae2. The combined preview passed CI and was fast-forwarded into dev at 47dee62 with maintainer approval; the frozen evaluation and human approvals are unchanged.

### CodeQL remediation

The first default-setup scan on dev.57 identified six alerts: one
cache-poisoning warning in the private-build workflow, four in documentation
processing and one dynamic GIFTI reader URL. Isolate frozen reproduction
from cached builds, pin its checkout, keep the parser independent of worker
messages, and improve markup token handling. Run the full applicable CI and
review CodeQL findings on the branch before any merge. The remediation is
now in dev.58; six alerts were closed and none remained open at 7d2e1f1.
Static-analysis findings are not evidence of exploitation. Human reviews remain pending.

### Simplification pass

The separate refactor/simplification branch consolidates classic surface demo
handlers, documentation structure and duplicated validation and input-wait
logic. The contributor readability pass clarifies the viewer lifecycle and
adds a [code-path map](docs/design/architecture.md#trace-a-viewer-action).
See the [audit](docs/audit.md#simplification-audit).
Keep broader scientific and rendering refactors deferred; require independent
CI and maintainer approval before integrating.

### Human review

**Deferred on 2026-12-21** — Human scientific and Canadian French linguistic
approval is postponed. The bilingual integration at `94c2869` (viewer dev.55,
geometry dev.37) passed all 59 applicable CI jobs across push and pull request
runs; three documentation jobs were intentionally skipped. This is automated
verification only, not human sign-off. Keep the review items below open and
resume them before any promotion or public beta. No new evaluation is
promoted; frozen dev.53 remains the evaluation reference.

- [ ] **Neuroimaging reviewer** — Mark [T1 landmarks](test/registration/README.md#reopen-landmarks-in-the-installed-viewer)
  independently before consulting the reference points. Check left and right,
  RAS millimetres, stored indices and values in all three planes, including
  reflected, permuted and oblique images. Inspect [MGZ labels](test/registration/README.md#reproduce-the-label-checks-by-hand)
  in both hemispheres, outlines and registered surface picks. Record each
  alignment error and any uncertainty in motion or diffusion interpretation.
- [ ] **DICOM reviewer** — For the [optional pilot](docs/design/acceptance.md#dicom-support),
  reorder the [MRI and CT phantom stacks](test/dicom/scanner/README.md#controls).
  Verify physical order, orientation, spacing, LPS to RAS conversion, rescaling,
  padding and display inversion. Check privacy and rejection of inconsistent,
  compressed and enhanced series. Keep unsupported variants outside the pilot.
- [ ] **Independent contributor** — Rebuild from the pinned source, verify
  both archives and reproduce a [saved finding](docs/guides/examples.md#reproducible-findings).
  The [synthetic check](docs/guides/getting-started.md#run-the-examples)
  at stored voxel (24, 24, 24) must read 144, 160, 176 and 192. Reopen the saved point and verify rejection of a changed input.
- [ ] **First-time researcher and developer** — Follow the [first-use tasks](docs/design/positioning.md#make-the-first-use-worth-comparing)
  unaided. Locate the centre by keyboard, select frame four and restore
  a saved point. Install into a blank app, mount three linked slices,
  retry a truncated scan and close and reopen during loading. Record
  help, time, stale values, duplicate views and lost focus. Five minutes
  to a correct first image is a target.
- [ ] **Francophone reviewers** — Check the AI-assisted Canadian French
  documentation in the public and offline editions. Verify measurements,
  terminology and instructions in context. Record [scientific and linguistic
  sign-off](docs/design/localization.md#review-record) against the reviewed
  revision before each major release. Both reviews remain open.
- [ ] **Accessibility reviewers** — Run the [manual trials](#accessibility-before-release)
  with VoiceOver and Safari on macOS and NVDA and Firefox on Windows.
  Capture actual speech, focus and shortcut conflicts. Check playback,
  Lightbox, 3D aiming and cancellation, 200% zoom, 320 CSS pixel reflow,
  forced colours, reduced motion and alternatives to dragging.
- [ ] **Maintainers and rights reviewers** — Check the [archive notices](docs/design/package-review.md)
  against the intended distribution. Resolve NIfTI attribution, worker and
  vendor notices, Viridis credit, dates of changes and access to matching
  source. Check the [CC0 MRI excerpts](examples/scans/README.md) separately
  from [historical assets](docs/research/inventory.md). Record permissions
  for each example, dataset and model or omit it. Review [citation metadata](CITATION.cff) and archival plans.

### Hardware testing

- [ ] **Discrete GPU** — Confirm the active renderer against the machine's
  hardware inventory. Integrated Apple graphics and software rendering leave
  this open. Run the [camera replay](docs/guides/benchmark-viewer.md#repeat-the-volume-camera-regression)
  on the verified dev.53 archive. Across 295 views of each of three ramps,
  all 45,312,000 pick IDs must match on replay on that device. Allow at most
  one level per RGBA channel. [Compare dev.43 and dev.53](test/registration/README.md#compare-two-viewer-archives)
  on the same device. Check 256 full and 256 cutaway MGZ rays per trial
  within one level per RGB channel.
- [ ] **Target browser and display** — Include native Safari. Run
  `node test/safari.mjs --local` and follow the [browser checks](docs/guides/embedding.md#verify-the-package-in-a-browser)
  for the 3D ray, slice fallback and recovery after context loss.
  Expect 122 during loss and 102 on the restored pick. If only slices work,
  record 3D as untested.
- [ ] **Physical sleep and resume** — Suspend the machine with a scan open
  and 3D active. On wake, verify frame, selection, values, cutaway, picking,
  keyboard focus, pointer controls and every exported PNG panel. Exercise
  fallback and retry, then dispose and remount. Simulated loss covers a
  separate failure mode.

### Discussion with ACES

Record the decisions and responsible maintainers before authorizing a beta.

- [ ] **Stewardship** — Which repository and tag supply the official source?
  Can the beta precede [upstream integration](#upstream-contributions)?
  Agree on code review, maintenance, the official documentation site and
  any handover of the existing McGill site.
- [ ] **Package and support** — Confirm the [proposed npm name and version](#versions-and-revisions),
  scope ownership, viewer exports, bundled geometry, supported browsers,
  compatibility, deprecation and support windows. The proposal keeps
  standalone geometry private, 3D experimental and DICOM a separate pilot.
- [ ] **Distribution** — Review the rights findings with ACES, McGill and
  relevant rights holders. Agree on what may ship under AGPL-3.0-or-later,
  source access and credits. Keep [long-term licensing](#revisit-the-brainbrowser-license)
  a separate decision.
- [ ] **Release authority** — Name multiple npm maintainers, the release
  signer, independent approver and rollback owner. Confirm registry access,
  protected tags, trusted publishing, provenance, withdrawal of a first
  beta and restoration of an earlier version.
- [ ] **Support and security** — Assign issue and security triage. Agree on
  supported versions and a response policy. Test the [confidential reporting route](SECURITY.md#before-a-public-beta)
  before publication.

### Record the outcome

Use the [candidate checklist](test/private-build/candidate.md) and keep a
private record alongside the release report. Include reviewer, date,
source and UI revisions, kit and package hashes, fixture, OS, browser,
GPU, driver, display scale and input method as applicable. For each step
record expected and actual results, **pass**, **fail** or **untested**,
the reason for any gap and who will retest. Omit identifiers, private
paths, scans and sensitive screenshots.

Keep fixes on `dev` within the [module boundaries](docs/design/architecture.md#module-boundaries)
and [API support policy](docs/design/public-api.md). Add a regression test
for each defect and repeat the affected reviews.
Follow the [version rules](#versions-and-revisions) for changed archives.
Defer new features and [speed and memory work](#later-work-on-speed-and-memory-usage).
A crash, leak or failed load stays in scope.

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
The table tracks the wider roadmap, including follow-up work after the
beta. Use the [current phase](#current-phase--stabilize-the-private-build)
for outstanding release checks.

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
  expected answer. At stored voxel (24, 24, 24) the [synthetic example](docs/guides/getting-started.md#run-the-examples)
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
  answer or an independent tool. Run the [whole-image comparison](test/registration/README.md#verify-every-sample)
  against NiBabel in stored and RAS order. Keep the JSON results. Report
  disagreements, skipped cases and hardware limits alongside successes.
- **Respect data access and credit.** Prefer synthetic inputs. For public
  data, record the source, version, checksum, citation and reuse terms.
  Provide download steps when redistribution is restricted. Keep private
  scans, paths, identifiers and sensitive findings out of public examples,
  logs and reports. Use a synthetic substitute for confidential cases.
- **Make releases citable.** Before public distribution, review the provisional
  [citation metadata](CITATION.cff), credit software and dataset contributors and plan a
  durable archive with a version-specific DOI. Link each release to its
  source, locked tools, [build inventory](docs/guides/candidate-inventory.md),
  checksums, methods and machine-readable results. Ask an independent
  contributor to reproduce a finding from a clean checkout and record gaps.

## User and developer experience

Make it easy to try a real task, embed the component, diagnose a problem
and trust the result. Keep the [consumer guides](docs/README.md#use-the-library)
and installed examples in step with every private build.

- Keep the [scan viewer](examples/consumer/index.html) usable for local files
  and the same selection across playback, comparison and findings. Check
  [the public site and installed recipes](test/README.md#library-consumers)
  when changing examples, the search index, API documentation or starters.
  Keep demonstration overlays separate from measured samples. Record
  whether a trial uses the frozen dev.53 examples or the dev.58 preview.
- Keep [Canadian English and French](docs/design/pages.md#maintain-both-languages)
  aligned with the [shared glossary](docs/design/localization.md#shared-glossary)
  and review changed sections before updating the translation baseline.
  Include a francophone participant in the usability checks.
  In dev.58 verify localized canvas labels, keyboard instructions,
  recovery messages, decimal separators, durations and timestamps with
  screen readers in both languages. Review a right-to-left catalogue with
  a fluent speaker and check orientation on an asymmetric scan.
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

### Error handling and troubleshooting

The [dev.53 review](docs/design/errors.md) covers typed loading, display,
playback, overlays, surfaces, exports and classic loading and worker errors.
Regression tests cover all three reported failures from dev.51. Keep checking
that replacement stays quiet, a failed clock stops its run, a lost display
clears invalid measurements and truncated input gets useful recovery advice.

Repeat the [consumer tests](test/README.md#library-consumers) with each
candidate. Check [Troubleshooting](docs/guides/troubleshooting.md) against
the actual controls and [private reporting guidance](SECURITY.md). Human
review of announcements and host-specific logging remains open.

## Versions and revisions

Use the viewer version as shorthand for a private evaluation. Always record
both full package versions, the Git commit and the SHA-256 of each archive
and review ZIP in the release evidence. Keep the role of a build separate
from its number. Promoting a tested build changes the evaluation pin
without rebuilding the packages.

| Role | Viewer | Standalone geometry |
| --- | --- | --- |
| Stable private reference | `0.0.0-dev.43` | `0.0.0-dev.29` |
| Historical comparison | `0.0.0-dev.52` | `0.0.0-dev.37` |
| Frozen private evaluation | `0.0.0-dev.53` | `0.0.0-dev.37` |
| Previous localization preview | `0.0.0-dev.54` | `0.0.0-dev.37` |
| Localization preview | `0.0.0-dev.55` | `0.0.0-dev.37` |
| Upstream compatibility preview | `0.0.0-dev.56` | `0.0.0-dev.37` |
| Combined private preview | `0.0.0-dev.57` | `0.0.0-dev.37` |
| CodeQL remediation preview | `0.0.0-dev.58` | `0.0.0-dev.37` |
| Viewer-state simplification preview | `0.0.0-dev.59` | `0.0.0-dev.37` |
| Surface validation preview | `0.0.0-dev.60` | `0.0.0-dev.37` |
| Record validation preview | `0.0.0-dev.61` | `0.0.0-dev.38` |
| Stream cancellation preview | `0.0.0-dev.62` | `0.0.0-dev.39` |
| Contributor readability preview | `0.0.0-dev.63` | `0.0.0-dev.39` |
| Cumulative audit preview | `0.0.0-dev.64` | `0.0.0-dev.39` |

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

### Reproduce the stable reference

Use [`7b02c3b`](https://github.com/dlq/brainbrowser/tree/7b02c3b6d4fa727818a26e9236eb9269eb69973a)
for private evaluation of viewer dev.43 and geometry dev.29. Keep
[dev.42](https://github.com/dlq/brainbrowser/tree/c8a60953eb0c81d85a543e519e8558906778d61d)
available for rollback.

To reproduce dev.43, check out `7b02c3b` with Node 24.24.0 and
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

## npm release strategy

**Wait for [agreement with ACES](#discussion-with-aces) before publishing.**
Prefer a shared npm organization over a personal `@dlq` release. See the
[earlier ownership discussion](https://github.com/aces/brainbrowser/issues/341).
The proposed [support policy](docs/design/public-api.md) covers the viewer
and its bundled geometry root. Preserve existing preview imports.

Once the scope and reviews are agreed, follow the [beta publication and rollback procedure](docs/guides/migration.md#beta-publication-and-rollback).
Prepare a separate public manifest, review the exact tarball, verify its
source, run the dry run and test clean installs. Require approval for
those bytes before publishing under `next`. Leave `latest` unchanged.
Independently download and verify the published version before announcement.

### Private release rehearsal

From a clean checkout after setup, run `npm run test:release`, then
[`npm run test:registry`](docs/guides/candidate-inventory.md#rehearse-a-named-installation)
for a read-only loopback simulation. The release test checks
the [private archives](docs/design/package-review.md), the
[public API baseline](docs/design/public-api.md), npm's offline dry run
and fresh installs of each package. Keep [release evidence and rollback
instructions](docs/guides/candidate-inventory.md#rehearse-a-private-release)
with the candidate. The [temporary beta rehearsal](docs/guides/candidate-inventory.md#rehearse-the-viewer-beta-offline)
keeps the private flag. [Rebuild the source download](docs/guides/candidate-inventory.md#verify-the-source-download)
before release. Follow the [release procedure](docs/guides/migration.md#beta-publication-and-rollback)
only after the release owners authorize publication.

The [archive and licensing review](docs/design/package-review.md) found
that minification can drop every BrainBrowser notice. Run the [bundle
test](test/README.md#library-consumers) on each release build. Before a
beta, confirm attribution, review the dated notices in both archives,
verify access to matching source and review the intended distribution.
Revisit the standalone [implementation helpers](docs/design/public-api.md#implementation-helpers)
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

Use the [review record](#record-the-outcome) to identify fixes, limitations
and any features to exclude from the proposed beta. Keep unverified
capabilities explicit. Repeat the [library candidate checks](#library-candidate-checks)
and [release rehearsal](#private-release-rehearsal) for any replacement
candidate. Publish support limits and migration steps with an approved release.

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
