# Delivery plan and acceptance tests

[Project direction](positioning.md) · [Assessment](README.md) · [Proposed contracts](architecture.md)

**First review request:** agree with upstream on coordinate vocabulary, the compatibility period, supported browser floor and test-runner ownership. Start with a small imaging test against existing code. Keep the fork usable if consensus takes time. No external release, migration of a host or new third-party runtime is assumed.

## Current state

| Area | Evidence | Next check |
| --- | --- | --- |
| P0.1–3 | Fork browser regression suite and locked [CI](https://github.com/dlq/brainbrowser/actions/runs/49902095939) pass in Chromium, Firefox and WebKit. [PR #378](https://github.com/aces/brainbrowser/pull/378) isolates the inverse fix for upstream | Coordinate the classic runner with #374. Test migration independently |
| P0.4 | [143-path inventory](inventory.md) and [upgrade plan](dependencies.md) | Resolve provenance and distribution notices before release |
| P0.5–7 | The [NIfTI-1 bridge](https://github.com/dlq/brainbrowser/blob/02f3b5b/docs/nifti-volume.md) exposes both forms and samples decoded frames. Tests cover 5,760 voxel centres, qfac, conflicting forms, oblique ambiguity and reflected cursor edges | Verify clicks, orientation labels and legacy compatibility before changing the default viewer controls |
| P1.1 started | The [private geometry package](https://github.com/dlq/brainbrowser/tree/02f3b5b/src/geometry) installs offline and runs JS and strict TS consumers | Isolate the volume viewer entry, worker URLs and lifecycle. Keep release naming provisional |
| D1–4 pilot | The [experimental loader](https://github.com/dlq/brainbrowser/blob/02f3b5b/docs/dicom.md) checks 875 synthetic samples per browser page, including 315 cross-format landmarks. It rejects mixed series | Add independent reference files, selection among series, further pixel representations, parser limits and a review of embedded codecs |

## BrainBrowser milestones

1. **Inspect a measurement.** Demonstrate the same point in two differently stored images. Show the coordinate systems, transform choice, sample and time trace. The [cross-format tests](https://github.com/dlq/brainbrowser/blob/02f3b5b/test/dicom/verify.cjs) establish the numerical part. Verify user picks separately.
2. **Connect volumes and surfaces.** Build a registered mesh fixture with a labelled vertex. Verify selection in both directions and independent navigation when the registration is removed. Preserve MINC and surface format coverage during renderer changes.
3. **Embed only what the host needs.** Use the same measurement code from a standalone module, a slice viewer and a portal. Test an offline installation with no renderer dependency for numerical work and no residual handlers after closing a viewer.

Evaluate BIDS Explorer migration separately against the [host acceptance matrix](README.md#bids-explorer-adoption-criteria).

## Research review priorities

The [experimental TypeScript APIs and review example](https://github.com/dlq/brainbrowser/blob/feat/reproducible-review/docs/review.md) support portable state, reproducible findings and comparison at a mapped point in loaded scalar NIfTI-1 images. Try the two synthetic scans to test mirrored picking, linked or independent navigation, a difference overlay and JSON replay. The following acceptance targets also cover future work. CBRAIN and BIDS Explorer remain independent hosts.

### First delivery

| Priority | Work in progress | Acceptance check |
| --- | --- | --- |
| 1a | Portable viewer state (P0.5–7, P2.6–7) | Round-trip versioned JSON with an opaque source ID and revision, stored voxel, available world coordinates, transform choice, frame, intensity window and display convention. Reject incompatible revisions or geometry. Add camera state when P3.2 defines a stable camera contract. |
| 1b | Reproducible findings (P0.7, P2.2) | Reopen a saved quality control (QC) observation, resample the same point and flag a changed value. Preserve zero and an optional plain-text note. Exclude credentials and paths. Test that private notes stay out of logs and require explicit inclusion in shared reports. |
| 2 | Linked comparison (P0.7, P2.6) | Compare a pipeline input with its output or a raw image with a derivative. Require an explicit spatial mapping, including for a shared frame. Verify a landmark across reflected, permuted and differently sampled grids. Report unavailable mappings and out-of-bounds samples separately. |

**Comparison controls (P1.2, P2.6–7).** Pin a reference and cycle through host-supplied cases by keyboard. Keep the crosshair and zoom synchronized where mapped. Extend side-by-side and signed difference views to resliced grids. Test flicker, checkerboard and segmentation boundaries against a known shift and labelled mask. Switching cases must clear stale layers and preserve the reference. Shortcuts must respect focus. Add paired findings that verify both revisions and the registration before restoring a comparison.

**Headless measurement (P1.1, R1).** Generate an automated report in Node without a DOM or GPU. Compare the [known NIfTI fixture](https://github.com/dlq/brainbrowser/blob/02f3b5b/docs/nifti-volume.md#integration-checks) with browser results. Stored voxel (1, 2, 3) must yield 321 and 3321 on frames 0 and 3. Verify that both report the same physical position, transform choice and geometry diagnostics.

### Next deliveries

| Priority | Capability | Acceptance check |
| --- | --- | --- |
| 3 | Progressive remote viewing (P1.4, P2.4–5) | Stage header, bounded preview and full image through a host provider. Throttle an archive or SSH-backed stream, verify a usable preview before EOF and retain selection on completion. Measure bytes and peak memory. Abort superseded reads. |
| 4a | Temporal QC (P2.8–9) | Align signal, motion, events and confounds by supplied timing. Preserve each bin's minimum and maximum with their original indices. Selecting a one-frame spike must recover its exact frame. |
| 4b | Multi-contrast inspection (P0.7, P2.7–9) | Compare registered pipeline variants, echoes, flip angles and inversion times at one point. Shuffle input order and verify values, labels, parameter units and missing samples remain paired. |
| 4c | Diffusion inspection (P0.6–7, P2.8) | Compare before and after preprocessing. Keep each frame paired with its b-value, gradient and declared coordinate frame. Test a reordered series, a baseline frame and a known gradient rotation. Flag count or frame mismatches. |
| 5 | Linked surfaces and volumes (S1–3, P0.7) | Check a cortical reconstruction with a registered FreeSurfer or GIFTI mesh. Select the labelled vertex from either view and verify the corresponding voxel and scalar. Removing registration must disable linking. |

Hosts resolve source IDs and revisions, authorize access, read archives, interpret dataset metadata, supply registrations and manage case lists, notes and report sharing. BrainBrowser owns the geometry, sampling and display contracts.

## Independently reviewable work

Each row is a candidate PR with a concrete check. Split by format or browser where needed. P0 precedes public API commitments. Run the GPU feasibility study once geometry is stable, in parallel with slice work. The surface track can start characterization immediately.

| Order | Change | Evidence required for acceptance |
| --- | --- | --- |
| P0.1 | Turn the [standalone phantom](coordinates.html) into automated loader tests | Current source and pinned bundle produce the documented six rows. Fail on missing callbacks |
| P0.2 | Review #374 in a clean environment, preserve existing suites | Record baseline failure or success and run both pages over HTTP with zero failed assertions |
| P0.3 | Pin a supported Node LTS, package manager, lockfile and browser runner | Clean install and CI on a second machine, no global CLI or system browser assumptions |
| P0.4 | Catalogue shipped scripts, workers, patches, example assets and licenses | Hash and source for every redistributed file, unresolved provenance flagged |
| P0.5 | Add affine selection and validity metadata in a pure module | qform-only, sform-only, conflict, missing, singular and nonfinite cases tested |
| P0.6 | Implement stored ↔ oriented mapping | All 48 signed permutations of unequal dimensions preserve values and invert exactly |
| P0.7 | Add world conversion and a typed position façade | Both discrepancy rows resolve to the analytical RAS samples, legacy rows remain stable |
| P1.1 | Introduce ESM volume entry and declarations alongside classic scripts | Install packed artifact in plain JS and strict TS consumers. No undeclared global, mesh download or external CDN |
| P1.2 | Scope configuration, colour tables and keyboard input | Two mounts with different maps, only focused one responds, text input unaffected |
| P1.3 | Return unsubscribe functions and own resize/paint scheduling | Unsubscribed listeners stay silent. Hidden then visible mount recovers correct size |
| P1.4 | Add load IDs, cancellation and typed failure | Delayed A finishes after B, only B remains visible. Abort reaches the underlying reader |
| P1.5 | Add deterministic disposal | Repeated disposal during load, idle and playback leaves zero owned live callbacks or tasks |
| P1.6 | Publish local worker paths and a strict-CSP demo | Install offline under a nested path with no eval, blob worker or external request required |
| P2.1 | Validate scalar NIfTI-1 header and ranges before decoding | Reject truncated, misaligned, overflow and inconsistent inputs before large allocation |
| P2.2 | Separate sample access and scaling from storage | Both endians, identity and nontrivial scaling match independent values. Borrowed bytes stay unchanged |
| P2.3 | Add NIfTI-2 single-file header reader | Same phantom in both versions produces identical geometry and signal. Unsafe 64-bit fields fail explicitly |
| P2.4 | Support bounded streams and gzip | One-byte chunks, expansion cap, late corruption, abort and early EOF are deterministic |
| P2.5 | Stage preview and swap in place | Held tail test displays first slice before EOF with one request. Retain selected point and display state |
| P2.6 | Expose single/three layouts and display convention | Mirrored labels and picks agree at edges. Position and value survive layout changes |
| P2.7 | Expose window, maps, zoom, cursor visibility and reset | Deterministic reference pixels and documented reset state |
| P2.8 | Add frame commands and a replaceable playback clock | Test 1/2/5/10 fps, pause on hidden, last frame and restart without drift accumulation |
| P2.9 | Add cancellable signal sampling | All eight known values, capped large-series sampling with original frame indices, stale requests suppressed |
| P2.10 | Add bounded Lightbox composition | Verify plane, first/last slice, spacing, order, picks and 24-tile host limit |
| P2.11 | Export composed image to PNG | Check overlays, dimensions, aspect ratio, 2048 px host bound and explicit tainted-canvas failure |
| P3.1 | Probe GPU capability and upload one frame | Known sample values, size-limit refusal, context loss and 2D fallback |
| P3.2 | Render a full volume with camera controls | Compare deterministic rays with CPU reference, then verify fourth panel and 3D alone |
| P3.3 | Implement octant predicate independently of camera | Exactly one of eight labelled corners removed for each choice, boundary points retained |
| P3.4 | Link clip planes, selection, frame and camera | Move crosshair off centre, rotate, reflect and permute. Surviving landmarks stay anatomically correct |
| S1 | Freeze format and scene baselines | Tiny MINC, MGH, PNG, overlay and mesh fixtures load with known coordinates, scalar and pick IDs |
| S2 | Isolate surface worker ownership and disposal | Cancel parsing, reload and unmount without residual threads, URLs or orphan GL objects |
| S3 | Port one r69 dependency at a time against #372 | Match transparency order, annotation anchors, wireframe and scalar updates before retiring old path |
| R1 | Produce a release candidate and compatibility guide | Rebuild from clean checkout, inspect package contents and notices, smoke-test both consumers and rollback |

## DICOM support

**Proposed scope.** Support local single images and coherent scalar series through an optional decoder that produces the same geometry and sampling API as other volumes. Keep folder selection, archive handling, PACS/DICOMweb credentials and access policy in the host. The first slice pilot can proceed independently.

The original [upstream dev](https://github.com/aces/brainbrowser/tree/a2c5e9e) and [PR #376](https://github.com/aces/brainbrowser/pull/376) at 46dfaeb share loader blob 1948d05. The bundled Daikon implementations match after excluding the PR's 36-line notice and trailing whitespace. The dev file [matches Daikon 1.2.45](https://github.com/dlq/brainbrowser/blob/02f3b5b/test/dicom/README.md) byte for byte. The fork's pilot uses a separate optional script and requires the host to choose one series.

**D1 finding.** Both candidates dropped 52 of 105 distinct samples on an unequal-sized sagittal phantom. The shared inverse correction removed all 102 round-trip failures but did not restore data. Changing only the target strides recovered all 105 samples while leaving 100 in the wrong anatomical location. Require correct voxel identity at each physical landmark. A successful inverse or complete value histogram alone cannot show that.

| Task | Acceptance check |
| --- | --- |
| D1. Evaluate the candidate | Run both revisions with the same synthetic single file and shuffled series. Record supported transfer syntaxes, failure behavior, memory and licensing gaps. Coordinate findings with #376 |
| D2. Group and order slices | Use series and frame-of-reference identifiers plus compatible geometry. Sort by projected position along the slice normal. Detect duplicates, gaps, irregular spacing and incompatible stacks. Offer explicit selection for multiple series |
| D3. Preserve spatial geometry | Check pixel spacing, position, direction cosines and LPS to RAS conversion with asymmetric landmarks. Match an independently encoded NIfTI phantom across reflections and oblique orientations |
| D4. Preserve pixel values | Verify signedness, bits stored, slope/intercept, padding, windowing and MONOCHROME1 inversion. Keep display inversion separate from quantitative sampling |
| D5. Make limitations visible | Reject unsupported compressed and enhanced multi-frame inputs explicitly. Add each variant only with fixtures, cancellation, size bounds and codec review |
| D6. Protect privacy | Use synthetic fixtures in CI. Test that identifiers, private tags and paths stay out of logs, errors and exports. Document that burned-in text can remain in pixels. Check sample provenance before redistribution |

## Testing and benchmarking

**Correctness first.** Generate fixtures from closed-form functions with asymmetric landmarks, unique indices and independently computed expected results. Never derive expectations from the function under test. Parameterize big/little endian, each supported datatype, zero/negative slope, intercept, NaNs, boundaries, time units, anisotropy, qfac, obliquity, shear and absent units. Use exact integer assertions, a proposed 10⁻⁵ mm tolerance on small well-conditioned affine fixtures, and precision-specific bounds for scaled data. Test real pointer picks, direct entry and keyboard moves against the same landmarks. Include invalid input, missing frame, zero and out-of-bounds as distinct outcomes. Test surface loaders individually with known triangles, normals, labels, scalars and invalid indices.

**Automation tiers.** For each PR run pure tests, type checks, legacy suites, packed imports and a Chromium smoke flow. Nightly run Chromium, Firefox and WebKit with pinned versions, desktop and touch-sized viewports, device scales 1 and 2, keyboard-only, reduced motion, hidden containers, concurrent viewers and context recovery. Before release run actual Safari and representative integrated/discrete GPUs. Validate focus order and screen-reader readouts manually. Use screenshot differences for composition and labelled orientation, numeric assertions for correctness. Keep software and hardware graphics results separate.

**Robustness and privacy.** Bound compressed and decoded sizes, element counts, per-frame work, worker messages and exports. Exercise malformed files, corrupt trailers, repeated cancellation, allocation refusal, hostile display strings and CSP. Check that errors and telemetry contain neither source bytes nor patient paths. Run dependency and license checks against locked packages and vendored scripts. Use synthetic or explicitly licensed public fixtures only. Provide private security reporting instructions agreed with upstream.

**Benchmark protocol.** Use identical host, byte source, viewport, settings and hardware for the pinned baseline, candidate and optional NiiVue 0.69.0 control. Record unsupported cases rather than timing failures as successes.

1. Start with the 32 × 40 × 24 × 8 correctness fixture, then a 256³ int16 volume (32 MiB) and 128 × 128 × 64 × 120 int16 series (240 MiB). Run the large series only under an appropriate budget. Add a known vertex-count mesh. Test memory, local HTTP, throttled chunked HTTP and gzip with a withheld tail.
2. Record build hash, browser, OS, CPU, GPU and driver, software rendering, device scale, viewport, network settings, cache state and payload hashes. Alternate implementation order. Separate cold starts and warm runs. Use at least 20 observations per reported p95 and retain raw samples and failures.
3. Mark request, header, first decoded frame, first verified usable rendered slice, full ready, first successful pick and disposal. Count requests, bytes and copies. A callback alone is insufficient for paint. Verify a known visible landmark while the tail is blocked. Measure input-to-present latency, dropped frames, playback cadence, long tasks, cancellation latency and GPU frame time where available.
4. Track peak and retained JS heap, ArrayBuffers, worker counts, active callbacks and estimated texture bytes separately. Report unavailable metrics explicitly. Run 100 mount/load/abort/replace/dispose cycles, compare post-warmup retention across batches, and investigate sustained growth. Require zero owned live resources after disposal.
5. Store raw JSON and median/p95 summaries with the fixture recipe. Establish hardware-specific noise before imposing speed thresholds. Flag repeatable regressions against the same machine. Never trade incorrect values, budget overruns or stale draws for faster timings.

## Release gates and project practice

- **Slice pilot** requires P0, P1, relevant P2 input and navigation tasks, documented limitations, correct landmark picks and explicit capability fallback. A pilot may omit 3D. Keep current host defaults.
- **Replacement candidate** requires all target controls, 4D signal, progressive delivery, export, GPU and octant tests, measured budgets and host acceptance. Ask host maintainers to validate plain embedding, a CBRAIN portal, minimum supported and stable VS Code on macOS/Linux/Windows and one remote session. Preserve a backend fallback until failures can be diagnosed. These are integration checks outside the library.
- **Format protection** applies throughout. Preserve existing script consumers and examples, flag unsupported variants, and block removal until replacements have fixture coverage and a published migration window. Track DICOM separately. Leave archive support and navigation to the host.
- **Documentation** should include a clean-checkout quickstart with gzip handling, ESM and classic examples, API reference generated from types, a coordinate diagram with worked reflected example, format/datatype table, worker/CSP guide, lifecycle ownership table, compatibility matrix, performance recipes, changelog and migration guide. Record decisions on coordinate spaces, decoder ownership, browser floor, distribution and GPU fallback in short architecture decision records.
- **Contribution practice** follows [CONTRIBUTING](../../CONTRIBUTING.md) and [STYLE](../../STYLE.md) for existing code. Use focused branches from upstream, push to the personal fork and submit small upstream PRs with fixture, test command and compatibility impact. Agree on typed-code formatting separately. Avoid mass formatting, unrelated vendor updates and generated release churn. Require review of coordinate changes by someone familiar with neuroimaging and renderer changes by a graphics reviewer.
- **License and publishing review.** [LICENSE](../../LICENSE) contains GNU AGPL v3, [source headers](../../src/brainbrowser/brainbrowser.js#L11) include an or-later option and package metadata uses a free-text label. Confirm file-level terms, notices, modified third-party code and example redistribution rights before choosing SPDX metadata. Review source availability, distribution and section 13 network use with maintainers and qualified counsel for each deployment. Do not assume an iframe or optional module settles host obligations. Verify npm control, release signers and source-to-artifact provenance before publication.
- **Maintenance** needs named owners for geometry, IO, renderers and release/security triage, a supported browser policy and a deprecation process. Prefer upstream releases. If changes cannot land promptly, keep a documented patch series and test rebases against upstream. Consider a separately scoped prerelease only with agreed ownership, license review, CI and a maintenance commitment. Avoid claiming upstream endorsement.
