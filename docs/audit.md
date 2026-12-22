# BrainBrowser code audit

19 December 2026 · [Evaluation baseline](https://github.com/dlq/brainbrowser/tree/7b02c3b6d4fa727818a26e9236eb9269eb69973a) · [Roadmap](../PLANS.md) · [Architecture](design/architecture.md)

## Scope and method

The [earlier audit](research/fork-audit.md) predates the typed viewer.
The first pass starts from the 740 tracked paths at `69f7c7d`. It compares
**viewer dev.44 and geometry dev.30** against viewer dev.43 and geometry
dev.29. [The second pass](#second-pass) keeps both as references. Verify
the unsigned dev.43 ZIP against the pinned SHA-256 digest in the
[private build recipe](../test/private-build/reproduce.py).

The inventory covered 99 source paths, 229 test paths, 89 examples, 15
scripts, 253 build and release paths, and 55 other paths including CI and
documentation. We examined first-party responsibilities, imports, duplicated
logic, error handling, resource ownership and public signatures. We followed
the paths from input through sampling, rendering, saved findings and
teardown. Review depth was highest in the changed code. Third-party codecs,
historical distributions and binary fixtures were classified separately.
This is a maintainability review. It provides no independent scientific,
licensing or security certification.

## What changed and how to check it

| Area | Decision | Checks |
| --- | --- | --- |
| [Typed viewer](../src/viewer/index.mts) | Keep load IDs, selection, navigation and rollback together. [Panels](../src/viewer/panels.mts) own canvases, lazy 3D startup, focus recovery and composition. | [Replacement and abort](../test/verify-load-lifecycle.mjs), [failed draws](../test/verify-playback.mjs) and [PNG](../test/verify-png.mjs) |
| [WebGL2](../src/viewer/volume3d.mts) | Separate controls and accessibility from [GPU ownership](../src/viewer/volume-renderer.mts) and [projection and shaders](../src/viewer/volume-ray.mts). A slice-only mount must load none of these. | [Installed host](../test/verify-embedding.mjs), [CPU rays](../test/verify-volume3d.mjs) and [device failure](../test/verify-volume-failures.mjs) |
| [Storage](../src/geometry/progressive.mts) | Isolate queue cancellation and page layout from mutable slots. Share [stream](../src/geometry/stream.mts) budget checks and cleanup. Read the lifetime signal before invoking a host getter that can dispose the series. | [Disposal during cancellation](../test/series.test.mjs), [reused ranges](../test/nifti-codec.test.mjs) and [retention](../test/benchmark-retention.mjs) |
| [Sampling](../src/geometry/sampling.mts) | Centralize coordinate copies and registration residuals. Share exact [source and matrix comparisons](../src/geometry/record.mts). Keep tie recovery separate from record identity. | [Paired findings](../test/paired-finding.test.mjs), [surface links](../src/geometry/surface-link.mts) and [reslicing](../test/reslice.test.mjs) |
| [Surface adapter](../src/viewer/surface.mts) | Separate buffer attachment and release from scene binding. Preserve mesh IDs, bounds, vertex opacity and external material ownership. | [Surface retention](../test/surface-retention.test.mjs) and [r69 comparison](../test/verify-modern-surface.mjs) |
| Classic scripts | Share [mesh assembly](../src/brainbrowser/surface-viewer/modules/loading.js) and [scene insertion](../src/brainbrowser/surface-viewer/modules/rendering.js). Centralize [dimension checks](../src/brainbrowser/volume-viewer/volume-loaders/hdf5.js) and [slice metadata](../src/brainbrowser/volume-viewer/volume-loaders/minc.js). | [MINC fixtures](../test/minc-loader.test.mjs), [classic lifecycle](../test/surface-lifecycle-test.html) and both rebuilt bundles |
| Examples | Reuse [volume descriptions](../examples/volume-viewer-demo.js) and [BigBrain intensity controls](../examples/bigbrain-viewer-demo.js). Preserve automatic versus explicit submission. | [Classic browser suite](../test/verify-classic.mjs) and comparison of the demo event sequences |
| Tests and tooling | Give the offline [installer](../test/embedding/install.mjs) and [assets](../test/embedding/assets.mjs) their own home. Use one [event fixture](../test/event-model-test.js), one [benchmark harness](../test/benchmark.mjs) and an editable [typed consumer](../test/viewer-types.mts). | Run against the reference before comparing the two archives. Keep analytical expected values independent of production calculations. |

The classic library and examples shrank by 512 lines. Scripts and tests
shrank by 254, including additional checks for invalid modes, PNG options
and incomplete picks. The typed packages grew by 112 lines, including
explicit module boundaries. The net change is **654 fewer lines** across
44 JavaScript and TypeScript files. From the refactor checkout, reproduce
the count with `git diff --shortstat 69f7c7d deb53e2 -- '*.js' '*.mjs' '*.mts' '*.cjs' ':!build'`.
The count excludes generated bundles, docs and manifests.

## Public API and compatibility

- Use [`@brainbrowser/viewer`](../src/viewer/README.md) for a mounted
  viewer and its `/geometry` export for measurements on the same objects.
  Use [`@brainbrowser/geometry`](../src/geometry/README.md) on its own
  for a headless client. No package path was added, removed or renamed.
- All 25 public paths retained their declarations, export names and callable
  arities. Only the internal `record` and `sampling` declarations changed
  among the existing files. Three new viewer files are internal. A host
  that copies individual modules needs the complete new `dist` tree.
- Preserve classic callback order, header-order voxel access and external
  worker filenames. Keep the legacy r69 scene available for hosts that
  depend on its appearance. The [DICOM pilot](formats/dicom.md) remains
  separate from the typed packages.
- The [migration rehearsal](guides/migration.md#rehearse-an-upgrade-and-rollback)
  now includes the reference ZIP's viewer. Tests exchanged sessions,
  overlays and tints in both directions. The same 50 paired findings
  verified on each run. Each of Chromium, Firefox and WebKit matched all
  81 slice tiles, or 45,613,056 RGBA bytes per engine.
- The [lifecycle protocol](guides/benchmark-viewer.md) ran 320 measured
  cycles per engine. Each disposal left zero tracked reads, playback
  callbacks, host children and workers. These counters exclude GPU memory.

## Second pass

The second pass used viewer dev.43 (`7b02c3b`) as the stable reference and dev.44
(`dc6eb0f`, including the BigBrain unload fixes) as the comparison.
Viewer dev.45 contains geometry dev.31. Its private version separates
the changed implementation from the two retained archives.

From `dc6eb0f` to `3b8870c`, the source and examples lost 1,193 lines
net. The largest change was the BigBrain demo, from 2,090 to 1,019 lines.
The test split and additional regressions added 403 lines net. To repeat
the count, run `git diff --shortstat dc6eb0f 3b8870c -- '*.js' '*.mjs' '*.mts' '*.cjs' ':!build'`.
This excludes generated assets, manifests and documentation.

The review found four dynamic expressions in BigBrain and handlers copied
from the separate surface demo for controls absent from the BigBrain page.
Both were removed. Keep the [surface demo](../examples/surface-viewer-demo.js)
as the example for annotation editing. The headless compiler and viewer
build share [strict settings](../src/geometry/tsconfig.json), including
unused locals and parameters. Their separate lockfiles allow a headless
build without browser dependencies. A [lockfile test](../test/locked-dependencies.test.mjs)
compares the TypeScript packages across platforms.

| Area | What to check |
| --- | --- |
| [BigBrain](../examples/bigbrain-viewer-demo.js) | Shape controls use the meshes from the display event. Hide and restore two tabs, search, clear and check mesh alignment, opacity and grid bounds in the [demo tests](../test/verify-classic.mjs). |
| [Classic surface](../test/surface-lifecycle/rendering.js) | A failed effect leaves the previous renderer available. An interrupted frame must be redrawn before export. Hidden materials cannot intercept a screen pick. File vertex IDs remain available. |
| [Classic volume](../test/minc-loader.test.mjs) | Check 6,912 scalar samples per build across 48 signed permutations, all three planes and two frames. Reject truncated or inconsistent attributes before applying calibration. |
| [Typed viewer](../src/viewer/index.mts) | Swap the image, sampling handle and preview flag together. Retain seek recovery, failed clock and replacement tests. A [partial mesh attachment](../test/surface-retention.test.mjs) must release owned resources even if a cleanup listener throws. |
| [Progressive reads](../src/geometry/progressive.mts) | Requests share cancellation checks after asynchronous handoffs. Clear cached bytes before running host teardown. Check [reentrant disposal](../test/series.test.mjs). |
| Test structure | Register [surface](../test/surface-lifecycle-test.html) and [volume](../test/volume-lifecycle-test.html) tests by concern on the same QUnit pages. The runner substitutes only the library when checking the tracked bundles. |

The [upgrade matrix](../test/verify-upgrade.mjs) pins all 37 previous
viewer archives. Each side of the [raster check](../test/verify-raster.mjs)
uses its own geometry module. For each reference, compare 81 tiles and
50 paired findings per browser, then check the saved session in the older
build. Keep expected samples independent of the candidate.

## Module boundaries

Viewer dev.46 with geometry dev.32 keeps the original dev.43 reference
and compares against [dev.45](https://github.com/dlq/brainbrowser/tree/d9767acb23a9597835080fe5203182da3e090282).
The [dependency policy](../module-boundaries.json) and [architecture
checks](design/architecture.md#module-boundaries) now run in the unit suite.

Moving shared declarations to sampling, record, surface index and viewer
state broke the remaining type cycles. Counting each importer and target
pair once, the source graph went from 203 to 180 edges. The emitted graph
went from 133 to 132. Both are acyclic. The standalone slice entry still
loads six modules and the surface entry loads one. Only the input module
needs the private MGH reader.

The two retained builds and the new archives agreed on all 25 public entry
points, 158 runtime binding names, kinds and arities, and 270 exported type
names. TypeScript checked assignability in both directions. For each
reference, Chromium, Firefox and WebKit matched all 81 raster tiles and
replayed sessions and 50 paired findings. These checks preserve the public
contract while allowing the generated declaration files to change.

## Remaining risks and smallest useful tests

1. **Host callbacks can reenter the viewer.** Retain disposal tests at
   signal access, load notification and failed drawing. A temporary queue
   refactor returned a TypeError during signal access. The regression now
   requires the original disposal error and zero additional reads.
2. **Screen and hardware checks need people and devices.** Keep the
   [review criteria](design/acceptance.md#release-gates-and-project-practice)
   open for anatomy, assistive technology and a discrete GPU.
   [Native Safari WebGL2](research/validation.md#viewer-dev44) passed on
   an integrated Apple M3. Matching pixels cannot validate anatomy.
3. **Keep overlay and mesh lifetimes separate.** The BigBrain demo used
   to call a missing `clearScreen2()`. The [per-vertex control](guides/classic.md#unload-per-vertex-data)
   now restores the original mesh colours in place. Keep [tests for
   late replies](../test/surface-lifecycle/overlays.js) and [two-mesh
   reloads](../test/verify-classic.mjs) alongside the full scene reset.
4. **Distribution remains private.** Keep the [asset history](research/provenance.md)
   and locked dependencies available for permission and ownership review.
   Maintain the [original and refactored build instructions](guides/candidate-inventory.md)
   separately from historical release files.

## Upstream porting notes

The [upstream baseline](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4)
lacks the fork's comprehensive test pages. These commits are **source
references**, not a chain to merge upstream. Use `git show <commit>`
to inspect each patch. Recreate the smallest failing test on the current
upstream branch using its classic QUnit and source scripts.

| Fork commits | Porting boundary |
| --- | --- |
| `54745e5`, `9bfcd2e` | Keyboard and overlay sources matched upstream before these fixes. Use display indices for the keyboard fixture so it does not depend on the reflected cursor change. Keep the two changes independently reviewable. |
| `2622bd5` | Upstream lacks `header.nifti.dimensions`. Use validated spatial dimensions and frame count on that base. Preserve the standalone big-endian and precision tests. |
| `234f734`, `6ae9332` | Separate the MGH-specific fix from shared normalization. Include the NIfTI and MGH oblique examples for the latter. |
| `dd17e36`, `97b2b30` | Separate the classic reader from CLI compatibility. Split fitted zoom from data validation when offering upstream. State Node, Python and external tool requirements. |
| `91c46db` | Applies to the fork plugin. Offer the spacing fixtures and observed behavior in the context of upstream DICOM work. |

The [contribution sequence](../PLANS.md#upstream-contributions) covers
other open PRs. Keep generated changes, new API proposals and the fork's
roadmap outside targeted upstream fixes.

## Upstream dev divergence audit

Reviewed 21 December 2026 against fork [f86eae2](https://github.com/dlq/brainbrowser/tree/f86eae2422836b46ae3dde995368a80d425baebf).
The fork is 508 commits ahead and 13 behind ACES dev at
[a2c5e9e](https://github.com/aces/brainbrowser/tree/a2c5e9e0e1741061f2262938bc6c8a7677f71d2c);
the common ancestor is fe0ce114. Review the
[13 commits and 34 files](https://github.com/aces/brainbrowser/compare/fe0ce114c6cd8e317a6bdd9b7ef97cbf1c38309d...a2c5e9e0e1741061f2262938bc6c8a7677f71d2c)
individually, not as a wholesale merge. The archive/upstream-dev-2025
branch preserves the upstream revision.

| Upstream commit | Disposition |
| --- | --- |
| [342c533](https://github.com/aces/brainbrowser/commit/342c533041e7bc0ce296e81c7517de313ad7f47e) | Per-line MNI OBJ colours: port behaviour, not vertex duplication. |
| [f5e980c](https://github.com/aces/brainbrowser/commit/f5e980cf765f44b779059919f59e2e01b61ea52c) | Merge of #326; same change. |
| [877afd4](https://github.com/aces/brainbrowser/commit/877afd420a947e2f8ea7dabad7691ad43fc87589) | In-memory models, intensities and colour maps: typed adapter covers core use case; classic wrappers deferred. |
| [101f22d](https://github.com/aces/brainbrowser/commit/101f22dea2fcc4063f10733f43aa0cccfab28929) | Static API documentation follow-up; same disposition. |
| [83766ea](https://github.com/aces/brainbrowser/commit/83766ea72004bf847841f1553c923257d629d5b6) | Historical releases and HDF5 padding/address fixes superseded by current reader and MINC tests. |
| [1fb53a7](https://github.com/aces/brainbrowser/commit/1fb53a7bc24bd3d95826db0f73026a802e1180ba) | Merge includes #326; no additional port. |
| [3fb6a72](https://github.com/aces/brainbrowser/commit/3fb6a723a17368c99dfda7d43e374713295e8243) | Neuro-choropleth CSV/atlas example; evaluate as separate host application later. |
| [8a94cf7](https://github.com/aces/brainbrowser/commit/8a94cf748cba691b677176809a02c38eb5871960) | Merge of #352; same example. |
| [57d6285](https://github.com/aces/brainbrowser/commit/57d62856cc2f560ea6fc038c6ad97616c3939d04) | Merge of #343; static API wrappers deferred. |
| [b624cec](https://github.com/aces/brainbrowser/commit/b624cec60f21c4d8297b58425ee4db2757cfbcf2) | Binary URL gzip: reuse bounded decoder; reject corrupt data rather than falling back to compressed bytes. |
| [253fc24](https://github.com/aces/brainbrowser/commit/253fc24003073731f41e22761afa2ebba816c495) | DICOM loader and Bower update superseded; retain [pilot and prior source review](../test/dicom/review.md). |
| [f14e7ce](https://github.com/aces/brainbrowser/commit/f14e7ce3ce01f2e80378cca87eb00d9ccda74323) | Synchronization merge; no separate port. |
| [a2c5e9e](https://github.com/aces/brainbrowser/commit/a2c5e9e0e1741061f2262938bc6c8a7677f71d2c) | Merge of #363; same binary URL change. |

The compatibility branch starts from dev, not the bilingual integration.
Its private viewer version is dev.56 (geometry dev.37); dev.54 and dev.55
were used for localization work. This is not a new frozen evaluation.
No hashes or frozen evaluation pins have changed. Human scientific and
Canadian French linguistic approvals remain pending.

Regression evidence:

- [Classic URL test](../test/classic-url-gzip.test.mjs): source and checked-in
  bundle with simulated XHR, raw and gzip NIfTI/MGH values 17 and -21, exact
  decoded limit, corrupt and truncated streams, and one safe error per failure.
  Browser [coordinate tests](../test/volume-coordinates-test.js) also exercise
  Blob URL gzip and the decoded byte limit.
- [Worker tests](../test/worker-formats.test.mjs): source and bundled MNI OBJ
  worker and deindexer preserve coordinates, IDs, distinct corner RGBA and
  disconnected paths. Per-polygon colour conflicts still reject.
- [Typed surface tests](../test/surface-retention.test.mjs): Three.js line
  adapter expands render attributes, retains original endpoints for picks
  and scalar updates, preserves corner alpha and rejects malformed palettes.
  The [classic lifecycle fixture](../test/surface-lifecycle/meshes.js) covers
  the deindex handoff and original data. Browser and GPU testing remain
  separate from the Node checks.

## Simplification audit

Reviewed 22 December 2026 against dev at 7d2e1f1 (private viewer dev.58,
geometry dev.37). Start with behaviour-preserving work on
refactor/simplification, without changing the frozen evaluation.

| Priority | Finding and disposition |
| --- | --- |
| P1 | The classic [surface](../examples/surface-viewer-demo.js) and [BigBrain](../examples/bigbrain-viewer-demo.js) demos duplicated range sliders, hemisphere visibility and view selection, anaglyph toggles, blend controls and screenshot composition. Consolidate in [SurfaceDemoUI](../examples/surface-viewer-demo-ui.js), retaining model-specific blend, per-layer BigBrain ranges and raw-image download. |
| P1 | Four documentation generators repeated the same HTML escaping expression. Share [escapeHTML](../scripts/docs/escape-html.mjs) with unchanged escaping order and include it in the candidate input inventory. |
| Deferred | Broader viewer, geometry and build architecture changes require separate review and regression fixtures; do not rewrite measurement, coordinate, rendering or file-reader paths in this pass. |

Regression coverage includes the shared range handler and separate layers,
real jQuery UI range controls in the classic browser suite, and the escaping
contract for text and double-quoted attributes. Keep scientific and Canadian
French linguistic approvals pending. This is not a public beta or an
evaluation promotion.

### P2 — Shared guide structure

The guide freshness checker and French example injection now use the same
restricted Markdown scanner. Headings and markers inside fenced examples are
not structural tokens. Generated heading labels and IDs use the same helper
as the freshness checker. The renderer still uses Marked for HTML rendering.

Regression fixtures cover embedded marker text, heading positions, duplicate
IDs, line endings and invalid example fences and slots. The complete bilingual
Pages output was byte-identical before and after the refactor (local build);
all 199 reviewed sections remain current, without updating freshness records.
Viewer/geometry session and stream refactors remain separate.

### P2 — Viewer state preparation

Move finding parsing, grid validation and slice layout preparation to
`src/viewer/state.mts`. The live viewer retains cancellation, frame seeking,
sample verification, events, rollback and final identity checks. A shared
display update helper normalizes the visible and pending display separately
and validates the pending layout before mutation. The existing hidden-slice
checks and overlay preparation order remain intact.

The private viewer advances to dev.59; geometry remains dev.37. Only version
references in the bilingual guides changed; their two affected freshness
rows are updated after comparing the paired version-only diffs, not as human
scientific or linguistic approval. The previous dev.53 evaluation remains
frozen. macOS P2 Markdown CI was cancelled before execution on two attempts;
the next branch revision runs the applicable checks again.

### P2 — Surface module boundary review

Extract only the input validation for indexed shapes, normals and segment
endpoint colours into `src/viewer/surface-input.mts`. This has no renderer
dependency, validates before allocation, and preserves the original byte
range for validated signed GIFTI indices. Public interfaces remain in
`surface.mts`; renderer attribute attachment, scalar edits, picks, annotations,
model poses and disposal remain together because event re-entrancy and resource
ownership make a larger split risky without a demonstrated benefit.

Regression tests check borrowed buffer identity, index range and rejected
inputs before any renderer access; existing Three.js lifetime and picking
tests remain intact. The architecture check permits precisely this new
private leaf and rejects all of its imports and unrelated callers.
Private viewer dev.60 retains geometry dev.37. The
two updated guide freshness rows reflect only the archive version, not human
approval. macOS CI on the preceding viewer-state revision remains incomplete.

### P3 — Shared record-field validation

Use the existing private geometry record validator for viewer session and
nested display records. Preserve the session-specific error text, geometry
diagnostics, exact own-key checks (including symbol and non-enumerable keys),
and acceptance of null-prototype records. No data coercion, property reads,
or scientific calculations are added by the shared validator.

The architecture allowlist admits only the viewer state module as a caller.
Regression fixtures check invalid fields, getter and proxy behaviour, and
nested camera records. The existing session and geometry regression tests
remain unchanged. Private viewer dev.61 and geometry dev.38 account for
changed packaged bytes. Three guide freshness rows reflect version-only
updates, not human approval. The preceding macOS CI cancellations remain
unverified; stream cancellation and resource ownership are a separate task.

### P3 — Shared cancellation and late input cleanup

Use a single private, DOM-independent input-wait helper for viewer file,
range and response-body requests and geometry snapshot headers. A cancelled
wait rejects independently of a stalled provider. Attach only the existing
resource-specific late cleanup callback to abandoned provider promises;
keep the abort reason outside the pending promise race and always detach
the abort listener. Preserve provider errors when not cancelled and the
original cancellation reason (including null) when cancelled.

Keep reader/iterator ownership with the existing stream consumers: a
native body, snapshot reader and gzip iterator have different cleanup and
end-of-stream contracts. Do not merge these into a generic stream adapter.
The architecture policy permits only the two viewer input modules to
import this private helper. Regression fixtures cover reentrant abort,
settlement before delivery, late rejection, cleanup failure, custom
signals and listener removal; existing retention tests still apply.

Private viewer dev.62 and geometry dev.39 account for changed packaged
bytes. The bilingual version references are updated without human review
approval. The frozen evaluation and recorded checksums remain unchanged.
macOS runner checks are still outstanding; do not weaken or remove them.

### Contributor readability and onboarding

Clarify the private viewer lifecycle names without changing its public
interface, state schemas or control flow: `redrawAndPublish`,
`editViewWithRollback`, `commitSelection`, `clearImage` and
`navigationRevision` explain their distinct roles. The architecture guide
now traces load, seek, finding restore, rollback and disposal to their
implementation and tests. It explains the load ID, navigation revision and
published selection identity independently. Update the contributor and
test guides with the install verification command, concrete synthetic
report coordinates, focused compile/test loop and safe exercise cleanup.

The contributor trial used a fresh local clone of the dev.62 branch tree
at ed6aa74, Node 24.24.0 and npm 11.21.3. An empty-cache offline setup
failed because a required tarball was absent; registry-backed setup
then succeeded with all three lockfiles and doctor --ready. The report
produced stored voxel [1, 2, 3], world [12, 26, 42] mm and samples 321
(frame 0) and 3321 (frame 3). The documented temporary temporal mutation
failed the added case with frame 3 instead of frame 1. Restoring the
comparison passed all five cases; the practice test was then removed.
The HTTP-only dev-server test passed setup, port, rebuild and failed-edit
recovery. The local Playwright download was blocked, and system Chromium
was unavailable; graphical browser checks remain CI requirements. This
is an automated contributor rehearsal, not independent human onboarding.

Private viewer dev.63 retains geometry dev.39. Only archive version
references changed in the bilingual guides, so the two freshness rows are
automated consistency updates, not human approval.

### Cumulative audit before integration

Compared the eight-commit simplification branch at 5f3dadf with dev at
7d2e1f1 (56 files, 1,026 insertions and 528 deletions). Reviewed the
classic demo handlers, documentation parser and generator dependencies,
viewer state preparation, surface buffer validation, shared strict record
checks, input cancellation and lifecycle naming. The classic library and
bundles, scientific coordinate and sampling algorithms, CI workflows,
public API baseline and frozen reference hashes are unchanged. Additional
tests exercise the extracted helpers; existing assertions are retained.
The existing viewer mount, reader and renderer ownership boundaries remain
appropriate. Defer larger structural splits until a concrete need and
independent regression evidence justify them.

One ordering regression was found in pending display preparation.
The base normalized the update before resolving the live image and
pending position. The extracted helper received them eagerly, so a host
getter that disposed the viewer or changed the point during normalization
could leave validation using a retired image or stale point. The helper
now accepts a lookup callback and resolves it only after normalization.
The focused tests check that invalid changes fail before lookup, that a
disposal error takes precedence over using a retired image, and that
the latest pending point is validated. A browser regression exercises
disposal during the second normalization of a stalled reset. The local
browser cannot run here; the unchanged browser workflow must verify it.

Private viewer dev.64 accounts for the changed source; geometry dev.39
is unchanged. Bilingual changes are version-only, with corresponding
freshness records; human scientific and Canadian French linguistic
approvals remain pending. CI, including macOS, and explicit maintainer
approval remain prerequisites for integration. No merge or promotion.
