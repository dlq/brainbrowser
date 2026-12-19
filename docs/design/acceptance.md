# Acceptance criteria

[Current roadmap](../../PLANS.md) · [Project direction](positioning.md) · [Baseline assessment](../research/README.md) · [Public contracts](architecture.md)

Use these identifiers to scope changes and choose evidence for review. Some
checks already run on the fork. Others describe work still needed before a
release. The [initial audit](../research/fork-audit.md) records the starting gaps. See the [milestone table](../../PLANS.md#milestone-status) for subsequent results.
BrainBrowser verifies [compatibility](../../PLANS.md#compatibility-with-host-applications)
with isolated consumers. BIDS Explorer and CBRAIN own their integrations
and decide independently when to adopt a library build.

## Research review priorities

The five research review steps now have working experimental APIs, a
[synthetic review example](../guides/review.md) and [acceptance tests](../../test/README.md#research-review).
These steps focus on research workflows. The broader replacement and release
gates below still apply. CBRAIN and BIDS Explorer remain independent hosts.

| Step | Working implementation and acceptance evidence | Remaining scope |
| --- | --- | --- |
| 1a. Portable viewer state | [Versioned JSON](../guides/review.md#version-1-contract) preserves source ID and revision, stored voxel, available world coordinates, form, frame, window, zoom and convention. Changed geometry or revisions fail validation. | The [viewer session](../../src/viewer/state.mts) also carries camera, octant and Lightbox. [Layered sessions](../../test/verify-overlay.mjs) require matching source revisions, geometry, registration and sampled overlay value. Validate host sharing independently. |
| 1b. Reproducible findings | [Single and paired records](../guides/review.md#save-and-verify-the-pair) resample both sides, preserve zero and reject changed values, mapping or visible label revisions before display. [Paged and file checks](../../test/verify-findings.mjs) require explicit export and guard against changed bytes, stale coordinates and interrupted reads. An [editor to Rails trial](../guides/portal.md#reopen-an-editor-finding-in-rails) matches the reflected frame, sample and rendered pixel, then rejects altered records and revoked access. | Validate host authorization, retention and sharing in each embedding. |
| 2. Registered comparison and QC | [Reslicing](../guides/review.md#reslice-onto-a-shared-plane) handles reflected, permuted, oblique and unequal grids. The demo pins A, cycles cases by keyboard, links crosshairs and zoom, and checks four modes plus boundaries against a 6 mm shift and coarser labels. [Registered slice overlays](../../src/viewer/README.md#registered-slice-overlays) cover fixed and linked maps, masked displacement and cortical ribbon checks. | [Supplied displacement fields](../guides/deformation.md) match SciPy on rotated and reflected grids. [MNI and AFIDs](../../test/registration/README.md) cover 32 landmark pairs and a million-node field. Validate host registrations independently. |
| 3. Progressive remote viewing | [Bounded reader](../formats/progressive.md) accepts a host provider, aborts reads and presents a first frame before the delayed HTTP or gzip tail. The browser retains selection. A benchmark records transferred bytes and process memory. | Both NIfTI versions support incremental preview and on-demand reads. Strong ETag checks, bounded gzip and a [public HTTPS transfer](../guides/benchmark-remote.md#live-https-transfer) are covered. [Seekable gzip members](../formats/progressive.md#seek-across-independent-gzip-members) require a trusted host index. A [repacked acquisition](../../test/registration/ranges.md) verifies cross-origin seeks, cancellation and revision changes. Validate deployment budgets separately. |
| 4a. Temporal QC | [Frame inspection](../guides/inspection.md) aligns motion, events and confounds. The browser recovers a spike and dip at frames 4099 and 4101 from a single bin over 8,193 frames. | Cancellable bounded series sampling retains original frame indices. [Header timing](../formats/nifti-codec.md#frame-times) and [throttled loopback measurements](../guides/benchmark-remote.md) are available. Profile remote latency in hosts. |
| 4b. Multi-contrast inspection | [Variant sampling](../../test/acquisition.test.mjs) keeps values, parameters, units and missing reasons with their original IDs after shuffling. | Evaluate host-specific acquisition metadata adapters separately. |
| 4c. Diffusion inspection | [Per-frame rotations](../guides/inspection.md#preserve-diffusion-frame-identity) match SciPy after reordering. Tables preserve explicit spaces, original frame IDs and baselines. Invalid counts and duplicate frame IDs are rejected. | [Three scanner axes checks and 64 QSIPrep gradients](../../test/registration/diffusion.md) cover native direction signs and relative rotations, including handedness. [Image-only registration](../../test/registration/absolute.md) estimates the final rotation on this acquisition. Exact pipeline transforms and independent physical motion references remain unavailable. |
| 5. Linked surfaces and volumes | [Bidirectional probing](../guides/surface-link.md) uses original vertices with a supplied registration and distance cutoff. A FreeSurfer ASCII worker fixture verifies a labelled sample. The [surface finding](../guides/surface-link.md#save-a-surface-finding) preserves the original vertex or a nearest lookup from a snapped voxel. Browser picks replay in a separate Node process. The interactive patch supports independent navigation when linking is off. | A folded 163,330-vertex mesh has an exact-search benchmark and interactive picks. Indexed and expanded classic FreeSurfer picks and a [354,450-vertex MNI interface](../../test/registration/README.md) are covered. [Individual FreeSurfer volumes and both hemispheres](../../test/registration/README.md#individual-cortical-surfaces) agree with NiBabel. [Six independent rays](../../test/registration/README.md#pick-the-cortical-surfaces-in-a-browser) check twelve browser picks before and after separation, including reverse lookups after snapping. Expert anatomical review remains open. |

**Headless measurement** supports all five steps. Run `npm run report --prefix test --silent`
after installing the test dependencies. The [browser check](../../test/verify-remote.mjs)
compares Node, the classic loader and progressive HTTP for stored voxel (1, 2, 3).
They must report 321 and 3321 at (12, 26, 42) mm on frames 0 and 3, with the
same transform choice and geometry diagnostics.

Hosts resolve source IDs and revisions, authorize access, read archives, interpret dataset metadata, supply registrations and manage case lists, notes and report sharing. BrainBrowser owns the geometry, sampling and display contracts.

## Reading the evidence

The [Explorer replay](../../test/explorer/README.md) tests the host’s real controls, coordinate entry, signal plot and delayed readers with a synthetic scan. Its [native sidebar](../../test/explorer/README.md#native-imaging-sidebar)
uses a message bridge to check reset centres, Lightbox, saved cut directions,
playback and screenshot delivery in isolation. The [installed editor trial](../../test/explorer/README.md#installed-editor-trial)
also runs the pinned manager, file reader and sidebar in VS Code.
Require plain and reflected gzip landmarks, inherited regular and irregular
times, header fallback when metadata is missing or ambiguous, PNG output and preview withdrawal on cancellation and truncation.
The [milestone table](../../PLANS.md#milestone-status) tracks these gates.
For P0, compare the [historical QUnit replay](../research/test-runner.md)
with [NiBabel landmarks](../../test/nifti-reference/README.md) and
[NiBabel GIFTI output](../../test/gifti-reference/README.md). For P1,
hold [sampling and unsubscribe handles](../../test/benchmark-retention.mjs)
across collection. Require release of callback memory and detached
documents. Revoke preview samples when the complete series loads.
Use the [installed browser package](../guides/embedding.md) and
[VS Code extension fixture](../guides/webview.md). The remote Code OSS
check separates the UI and workspace processes over loopback. The
extension streams a pinned HTTPS acquisition, cancels at preview and
checks 72 samples and 24 rendered seeks after restarting. Host
acceptance requires the intended portal and remote deployment. The
[CBRAIN replay](../guides/portal.md) checks both synthetic fragments and the pinned
QC action and templates with simulated file records. Repeat 100 replacements,
open the same file in both panels and require independent navigation with
panel-specific IDs. The [Rails trial](../guides/portal.md#exercise-rails-and-jquery-ujs)
checks scoped access, provider revocation, CSRF and 100 UJS submissions
using synthetic identities. Keep the original template failure visible.

For P2–P3 use the [paired baseline](../guides/benchmark-baseline.md),
[remote](../guides/benchmark-remote.md) and
[viewer](../guides/benchmark-viewer.md) protocols. For S3 run the
[renderer checks](../../test/verify-modern-surface.mjs) with and without
WebGL2. Keep disposed handles and detach callbacks alive in the
[collection test](../../test/surface-retention.test.mjs) and verify that
they release geometry, markers and texture data. For R1 check the [private inventory](../guides/candidate-inventory.md)
and [rollback procedure](../guides/migration.md). The [upgrade check](../../test/verify-upgrade.mjs)
rebuilds the pinned previous archives and compares rendered slices and saved
sessions in each browser. Compare installed outputs and archive bytes with
a clean compilation of the matching sources. The
[decision records](decisions.md) document the preview's constraints.

## Independently reviewable work

Follow the links in each row to inspect the checks. Start with `npm test`
from the repository root. The [test guide](../../test/README.md) covers
separate runs that need Git history, reference data or specific hardware.
Use `npm run test:candidate` to check the private build. See the
[milestone table](../../PLANS.md#milestone-status) for remaining manual
reviews and distribution decisions. Keep [upstream contributions](../../PLANS.md#upstream-contributions)
separate from private evaluation.

| Order | Change | Evidence required for acceptance |
| --- | --- | --- |
| P0.1 | Turn the [standalone phantom](../research/coordinates.html) into automated loader tests | [Current loader](../../test/nifti1-test.js) and [original bundle](../../test/verify-historical-coordinates.mjs) produce the documented six rows. Fail on missing callbacks |
| P0.2 | Review [#374](../research/test-runner.md) in a clean environment, preserve existing suites | Record baseline failure or success and run both pages over HTTP with zero failed assertions |
| P0.3 | Pin a supported Node LTS, package manager, lockfile and browser runner | Clean [package builds](../../.github/workflows/geometry-package.yml) and [browser CI](../../.github/workflows/browser-tests.yml) on a second machine, no global CLI or system browser assumptions |
| P0.4 | [Catalogue shipped scripts](../research/inventory.md), workers, patches, example assets and licenses | Hash and source for every redistributed file, flag [unresolved provenance](../research/provenance.md) when compiling [notices](../../scripts/classic-notices.mjs) |
| P0.5 | Add [affine selection](../../test/nifti-affine.test.mjs) and validity metadata in a pure module | qform-only, sform-only, conflict, missing, singular and nonfinite cases tested |
| P0.6 | Implement stored ↔ oriented mapping | All [48 signed permutations](../../test/voxel-geometry.test.mjs) of unequal dimensions preserve values and invert exactly |
| P0.7 | Add world conversion and [typed positions](../../test/verify-navigation.mjs) | Resolve both discrepancy rows to the analytical RAS samples. Preserve legacy results. Check [independent landmarks](../../test/nifti-reference.test.mjs) and [half ties on translated grids](../../test/paired-finding.test.mjs) |
| P1.1 | Introduce ESM volume entry and declarations alongside classic scripts | Install [packed artifacts](../../scripts/check-tarball.mjs) in [plain JS and strict TS consumers](../../scripts/check-viewer-package.mjs). No undeclared global, mesh download or external CDN |
| P1.2 | Scope configuration, colour tables and keyboard input | [Two mounts](../../test/verify-embedding.mjs) with different maps, only focused one responds, text input unaffected |
| P1.3 | Return unsubscribe functions and own resize/paint scheduling | [Unsubscribed listeners](../../test/verify-viewer.mjs) stay silent. A [hidden mount](../../test/verify-slices.mjs) recovers its size when shown |
| P1.4 | Add load IDs, cancellation and typed failure | When [delayed A finishes after B](../../test/verify-load-lifecycle.mjs), only B remains visible. Abort reaches the [underlying reader](../../test/viewer-input.test.mjs) |
| P1.5 | Add deterministic disposal | [Repeated disposal](../../test/benchmark-viewer.mjs) during load, idle and playback leaves zero live callbacks or tasks. [Retained handles](../../test/benchmark-retention.mjs) release sources |
| P1.6 | Publish [local worker paths](../../test/verify-mesh.mjs) and a [strict-CSP demo](../../test/verify-embedding.mjs) | Install offline under a nested path with no eval, blob worker or external request required |
| P2.1 | Validate [scalar NIfTI-1 header and ranges](../../test/nifti-codec.test.mjs) before decoding | Reject truncated, misaligned, overflow and inconsistent inputs before large allocation |
| P2.2 | Separate sample access and scaling from storage | Both endians, identity and [nontrivial scaling](../../test/nifti-codec.test.mjs) match independent values. Borrowed bytes stay unchanged. Test a [reusable range buffer](../../test/benchmark-progressive.mjs) |
| P2.3 | Add [NIfTI-2 single-file header reader](../../test/nifti-codec.test.mjs) | Same phantom in both versions produces identical geometry and signal. Unsafe 64-bit fields fail explicitly |
| P2.4 | Support [bounded streams and gzip](../../test/progressive-stream.test.mjs) | One-byte chunks, expansion cap, late corruption, abort and early EOF are deterministic |
| P2.5 | Stage preview and swap in place | [Held tail test](../../test/benchmark-remote.mjs) displays first slice before EOF with one request. Retain [selected point and display state](../../test/verify-viewer.mjs) |
| P2.6 | Expose single/three layouts and display convention | [Mirrored labels and picks](../../test/verify-slices.mjs) agree at edges. Position and value survive layout changes |
| P2.7 | Expose window, maps, zoom, cursor visibility and reset | Check [reference pixels](../../test/verify-slices.mjs) and [reset state](../../test/verify-viewer.mjs) |
| P2.8 | Add frame commands and a replaceable playback clock | Test [1/2/5/10 fps](../../test/playback.test.mjs), pause on hidden, last frame, restart without drift accumulation and [delayed paged reads](../../test/verify-playback.mjs) |
| P2.9 | Add cancellable signal sampling | Verify [all eight values](../../test/verify-navigation.mjs) for resident and paged scans. Preserve original frame indices in [capped series](../../test/series.test.mjs) and [suppress stale requests](../../test/verify-playback.mjs) |
| P2.10 | Add bounded Lightbox composition | Check plane, spacing, order and endpoint picks with [24 tiles](../../test/verify-slices.mjs). Reject 25 |
| P2.11 | Export composed image to PNG | Check [mixed-grid labels and boundaries](../../test/verify-overlay.mjs), [visible slices and volumes, captions](../../test/verify-png.mjs), dimensions, aspect ratio, [2048 px host bound and explicit tainted-canvas failure](../../test/verify-slices.mjs) |
| P3.1 | Probe GPU capability and upload one frame | Known sample values, [bounded texture transfers](../../test/verify-texture-upload.mjs), size-limit refusal, context loss and [allocation, shader and upload failures](../../test/verify-volume-failures.mjs) with resource cleanup, slice pixels, focus and retry |
| P3.2 | Render a full volume with camera controls | Compare [deterministic rays](../../test/verify-volume3d.mjs) with CPU reference. Verify [camera controls](../../test/verify-volume-camera.mjs), fourth panel and 3D alone |
| P3.3 | Implement octant predicate independently of camera | Exactly one of [eight labelled corners](../../test/verify-volume3d.mjs) removed for each choice, boundary points retained |
| P3.4 | Link clip planes, selection, frame and camera | Move crosshair off centre, rotate, reflect and permute. Verify [tinted picks](../../test/verify-tint.mjs) and 512 [cortical volume and cutaway rays](../../test/registration/README.md#open-the-same-mgz-in-the-browser) against independent integrals |
| S1 | Freeze format and scene baselines | Check [MINC, MGH and PNG](../../test/verify-formats.mjs), [overlay coordinates](../../test/volume-coordinates-test.js) and [mesh scalars and pick IDs](../../test/verify-mesh.mjs) |
| S2 | Isolate surface worker ownership and disposal | [Cancel parsing](../../test/verify-mesh.mjs), [reload and unmount](../../test/surface-lifecycle-test.js) without residual workers, URLs or orphan GL objects |
| S3 | Port one r69 dependency at a time against #372 | Compare [layer order, annotation anchors, wireframe and scalar updates](../../test/verify-modern-surface.mjs) at equal effective opacity. Account for [vertex alpha](../guides/surface-link.md) before retiring r69 |
| R1 | Produce a release candidate and compatibility guide | [Reproduce the private ZIP](../guides/candidate-inventory.md#reproduce-the-private-zip) from a clean checkout, inspect [package contents and notices](../guides/candidate-inventory.md), smoke-test both consumers and [rollback](../../test/verify-upgrade.mjs) |

## DICOM support

**Proposed scope.** Support local single images and coherent scalar series through an optional decoder that produces the same geometry and sampling API as other volumes. Keep folder selection, archive handling, PACS/DICOMweb credentials and access policy in the host. The first slice pilot can proceed independently.

The original [upstream dev](https://github.com/aces/brainbrowser/tree/a2c5e9e) and [PR #376](https://github.com/aces/brainbrowser/pull/376) at 46dfaeb share loader blob 1948d05. The bundled Daikon implementations match after excluding the PR's 36-line notice and trailing whitespace. The dev file [matches Daikon 1.2.45](https://github.com/dlq/brainbrowser/blob/02f3b5b/test/dicom/README.md) byte for byte. The fork's pilot uses a separate optional script and requires the host to choose one series.

**D1 finding.** Both candidates dropped 52 of 105 distinct samples on an unequal-sized sagittal phantom. The shared inverse correction removed all 102 round-trip failures but did not restore data. Changing only the target strides recovered all 105 samples while leaving 100 in the wrong anatomical location. Require correct voxel identity at each physical landmark. A successful inverse or complete value histogram alone cannot show that.

| Task | Acceptance check |
| --- | --- |
| D1. [Evaluate the candidate](../../test/dicom/review.md) | Run [both revisions](../../test/dicom/evaluate.cjs) with the same synthetic single file and shuffled series. Record supported transfer syntaxes, failure behavior, [sampled decoder memory](../../test/dicom/README.md#sampled-decoder-memory) and licensing gaps. Coordination with #376 is deferred with upstream submissions |
| D2. [Group and order slices](../../test/dicom/verify.cjs) | Use series and frame-of-reference identifiers plus compatible geometry. Sort by projected position along the slice normal. Detect duplicates, gaps, irregular spacing and incompatible stacks. Offer explicit selection for multiple series |
| D3. Preserve spatial geometry | Check pixel spacing, position, direction cosines and LPS to RAS conversion with asymmetric landmarks. Match an [independently encoded NIfTI phantom](../../test/dicom/verify.cjs) across reflections and oblique orientations |
| D4. [Preserve pixel values](../../test/dicom/pilot.cjs) | Verify signedness, bits stored, slope/intercept, padding, windowing and MONOCHROME1 inversion. Keep display inversion separate from quantitative sampling |
| D5. Make limitations visible | [Reject compressed and enhanced multi-frame inputs](../../test/dicom/pilot.cjs) explicitly. Add each variant only with fixtures, cancellation, size bounds and codec review |
| D6. Protect privacy | Use synthetic fixtures in CI. Check [logs, errors, viewer sessions, findings and PNGs](../../test/dicom/pilot.cjs) for identifiers, private tags and paths. Document [burned-in text](../formats/dicom.md) that can remain in pixels. Check sample provenance before redistribution |

The [physical phantom check](../../test/dicom/scanner/README.md) uses an
independent decoder for four complete DICOM series. Standalone reference
jobs use licensed public inputs. The default DICOM suite stays synthetic.

## Testing and benchmarking

**Correctness first.** Generate fixtures from closed-form functions with asymmetric landmarks, unique indices and independently computed expected results. Never derive expectations from the function under test. Parameterize big/little endian, each supported datatype, zero/negative slope, intercept, NaNs, boundaries, time units, anisotropy, qfac, obliquity, shear and absent units. Use exact integer assertions, a proposed 10⁻⁵ mm tolerance on small well-conditioned affine fixtures, and precision-specific bounds for scaled data. Test real pointer picks, direct entry and keyboard moves against the same landmarks. Include invalid input, missing frame, zero and out-of-bounds as distinct outcomes. Test surface loaders individually with known triangles, normals, labels, scalars and invalid indices.

**Automation tiers.** For each PR run pure tests, type checks, legacy suites, packed imports and a Chromium smoke flow. Nightly run Chromium, Firefox and WebKit with pinned versions, desktop and touch-sized viewports, device scales 1 and 2, keyboard-only, reduced motion, hidden containers, concurrent viewers and context recovery. Before release run actual Safari and representative integrated/discrete GPUs. Check [native focus and readouts](../../test/accessibility/README.md) on macOS. Validate focus order and screen-reader speech manually. Use screenshot differences for composition and labelled orientation, numeric assertions for correctness. Keep software and hardware graphics results separate.

**Robustness and privacy.** Bound compressed and decoded sizes, element counts, per-frame work, worker messages and exports. Exercise malformed files, corrupt trailers, repeated cancellation, allocation refusal, hostile display strings and CSP. Check that errors and telemetry contain neither source bytes nor patient paths. Run dependency and license checks against locked packages and vendored scripts. Use synthetic or explicitly licensed public fixtures only. Provide private security reporting instructions agreed with upstream.

**Benchmark protocol.** Use identical host, byte source, viewport, settings and hardware for the pinned baseline, candidate and optional NiiVue 0.69.0 control. Record unsupported cases rather than timing failures as successes.

1. Start with the 32 × 40 × 24 × 8 correctness fixture, then a 256³ int16 volume (32 MiB) and 128 × 128 × 64 × 120 int16 series (240 MiB). Run the large series only under an appropriate budget. Add a known vertex-count mesh. Test memory, local HTTP, throttled chunked HTTP and gzip with a withheld tail.
2. Record build hash, browser, OS, CPU, GPU and driver, software rendering, device scale, viewport, network settings, cache state and payload hashes. Alternate implementation order. Separate cold starts and warm runs. Use at least 20 observations per reported p95 and retain raw samples and failures.
3. Mark request, header, first decoded frame, first verified usable rendered slice, full ready, first successful pick and disposal. Count requests, bytes and copies. A callback alone is insufficient for paint. Verify a known visible landmark while the tail is blocked. Measure input-to-present latency, dropped frames, playback cadence, long tasks, cancellation latency and GPU frame time where available.
4. Track peak and retained JS heap, ArrayBuffers, worker counts, active callbacks and estimated texture bytes separately. Report unavailable metrics explicitly. Run 100 mount/load/abort/replace/dispose cycles, compare post-warmup retention across batches, and investigate sustained growth. Require zero owned live resources after disposal.
5. Store raw JSON and median/p95 summaries with the fixture recipe. Establish hardware-specific noise before imposing speed thresholds. Flag repeatable regressions against the same machine. Never trade incorrect values, budget overruns or stale draws for faster timings.

## Release gates and project practice

- **Slice pilot** requires P0, P1, relevant P2 input and navigation tasks, documented limitations, correct landmark picks and explicit capability fallback. A pilot may omit 3D. Keep current host defaults.
- **Library compatibility** requires installed consumer tests for controls, 4D signal, progressive delivery, export, GPU and octant cuts, fallback and disposal. Verify a plain embed, repeated panel replacement and webview messaging. Record measured budgets separately from correctness.
- **Host adoption** belongs to each application. Its maintainers own package pins, backend fallback, deployment, permissions, usability and rollout. A production installation or default change in either host is outside BrainBrowser's release criteria.
- **Format protection** applies throughout. Preserve existing script consumers and examples, flag unsupported variants, and block removal until replacements have fixture coverage and a published migration window. Track DICOM separately. Leave archive support and navigation to the host.
- **Documentation** should include a clean-checkout quickstart with gzip handling, ESM and classic examples, API reference generated from types, a coordinate diagram with worked reflected example, format/datatype table, worker/CSP guide, lifecycle ownership table, compatibility matrix, performance recipes, changelog and migration guide. Record decisions on coordinate spaces, decoder ownership, browser floor, distribution and GPU fallback in short architecture decision records.
- **Contribution practice** follows [CONTRIBUTING](../../CONTRIBUTING.md) and [STYLE](../../STYLE.md) for existing code. Keep changes on the personal fork. [Upstream submissions](../../PLANS.md#upstream-contributions) are deferred. Avoid mass formatting, unrelated vendor updates and generated release churn. Require review of coordinate changes by someone familiar with neuroimaging and renderer changes by a graphics reviewer.
- **License and publishing review.** [LICENSE](../../LICENSE) contains GNU AGPL v3, [source headers](../../src/brainbrowser/brainbrowser.js#L11) include an or-later option and package metadata uses a free-text label. Confirm file-level terms, notices, modified third-party code and example redistribution rights before choosing SPDX metadata. Review source availability, distribution and section 13 network use with maintainers and qualified counsel for each deployment. Do not assume an iframe or optional module settles host obligations. Verify npm control, release signers and source-to-artifact provenance before publication.
- **Maintenance** needs named owners for geometry, IO, renderers and release/security triage, a supported browser policy and a deprecation process. Prefer upstream releases. If changes cannot land promptly, keep a documented patch series and test rebases against upstream. Consider a separately scoped prerelease only with agreed ownership, license review, CI and a maintenance commitment. Avoid claiming upstream endorsement.
