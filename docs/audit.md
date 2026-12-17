# Fork code audit

16 December 2026 · [Code snapshot](https://github.com/dlq/brainbrowser/tree/a4835b2e4b6becd8b55f2c8f16530b359246bc6f) · [Active plan](../PLANS.md) · [Baseline assessment](research/README.md)

**Historical snapshot.** This audit describes the linked commit. Since then
the fork has added scoped teardown, independent MINC and registration checks,
locked builds, and a [typed viewer](../src/viewer/README.md) with optional
GPU volume rendering. See the [active plan](../PLANS.md) for current
coverage and open validation. Synthetic results cannot establish clinical
accuracy or full host parity.

## Scope and method

The inventory covered all 498 tracked paths at the code snapshot preceding
this documentation move. We reviewed first-party code by subsystem, followed
the paths from bytes to picks and findings, and tested selected failure
cases. This was a risk-based review. Vendored implementations, minified
history, binary models and third-party codecs were classified separately.
They have not received a line-by-line security or licensing review.

| Area | Tracked paths | What belongs here |
| --- | ---: | --- |
| [Source](../src/) | 70 | 41 classic files including vendors and workers, 28 geometry package files, one optional DICOM plugin |
| [Examples](../examples/) | 89 | Classic pages, synthetic review, dependencies and sample data. The models dominate checkout size. |
| [Tests](../test/) and [scripts](../scripts/) | 56 | Browser and Node checks, fixtures, benchmarks, two converters, docs check and classic server |
| [Build](../build/) and [release](../release/) | 252 | Historical distributions and the tracked development bundle. Keep release archives separate from implementation changes. |
| Documentation, workflows and root files | 31 | Research, design, CI, Grunt, license, guides and entry points |

Reproduce the file counts with `git ls-tree -r a4835b2`. The narrower
[inventory script](research/inventory.py) hashes 183 runtime, example and
tooling paths at that revision. Running it at `671e08b` reproduced the
[143-path baseline](research/baseline.json) byte for byte. See the
[asset review](research/inventory.md) for vendored three.js, pako, GIFTI,
QUnit, jQuery and model provenance.

## What changed and how to check it

| Path | Finding and response | Independent check |
| --- | --- | --- |
| [Classic volume input](../src/brainbrowser/volume-viewer.js) and [overlay](../src/brainbrowser/volume-viewer/volume-loaders/overlay.js) | Arrow keys could move past the image, static layers could break playback and nearest rounding could wrap an overlay pixel to the next row. Clamp movement, select time once per layer and check rounded bounds. | [Display edges, frame zero overrides and rendered pixels](../test/volume-coordinates-test.js) |
| [NIfTI-1](../src/brainbrowser/volume-viewer/volume-loaders/nifti1.js) and [MGH](../src/brainbrowser/volume-viewer/volume-loaders/mgh.js) | Byte swapping mutated the caller's buffer. Swap a private payload only when necessary. Preserve native identity scaling. Apply MGH spacing and normalize shared oblique transforms by stored columns. | [Repeated reads and precision](../test/nifti1-test.js), unequal spacings and known world landmarks in both loaders |
| [MINC](../src/brainbrowser/volume-viewer/volume-loaders/minc.js) and [converters](../scripts/) | Short frames were accepted and fitted zoom used X spacing for Z. Centralize native type selection. Pass tool arguments literally, preserve time steps, stream output and report failed conversions. | [Mock CLI and module tests](../test/minc-converter.test.mjs) plus the classic loader fixtures. Actual MINC binaries remain to be exercised. |
| [DICOM plugin](../src/plugins/dicom.js) | A 3D dot product on two spacing values yielded NaN and skipped rejection. Use a dimension-independent magnitude. | [Change either spacing component](../test/dicom/verify.cjs) and compare 315 known cross-format positions. |
| [Geometry](../src/geometry/) | Share byte-order and scaling rules between whole images and ranges. Share registered point mapping across paired records and live probes. Correct half-voxel ties, preserve near-half-turn NIfTI-2 rotations and normalize rotated gradients. | [Codec](../test/nifti-codec.test.mjs), [paired findings](../test/paired-finding.test.mjs), [geometry](../test/voxel-geometry.test.mjs) and [acquisition](../test/acquisition.test.mjs) |
| [Progressive loading](../src/geometry/progressive.mts) | A retained preview could keep the entire transfer alive. Separate sampler closures, allocate blocks as data arrives and recycle pages for random ranges. | [GC retention check](../test/benchmark-retention.mjs) and [memory measurements](formats/progressive.md#reproduce-the-measurements). Check 108 samples from two repository files at independent offsets. |
| [Surface link](../src/geometry/surface-link.mts) and [review demo](../examples/review/) | Replace repeated full searches with a spatial index. Preserve original vertex IDs and distinguish absent scalars from zero. Exercise a dense mesh and directed nonlinear mapping in the browser. | [Indexed versus exhaustive picks](guides/surface-link.md#index-cost-and-benchmark), [browser picks](../test/verify-surface.mjs) and [analytical displacement fixtures](../test/deformation.test.mjs) |

## Remaining risks and smallest useful tests

1. **Physical coordinates.** The classic [world inverse](../src/brainbrowser/volume-viewer/volume-loaders/minc.js)
   projects onto direction cosines. A transpose only inverts orthonormal
   directions. Test independent world landmarks on sheared grids before
   replacing that calculation or rejecting unsupported transforms. Oblique
   tests with orthogonal directions do not settle this case. Classic
   nonidentity intensity scaling also still writes Float32.
2. **Component lifetime.** The [volume](../src/brainbrowser/volume-viewer/modules/rendering.js)
   and [surface](../src/brainbrowser/surface-viewer/modules/rendering.js)
   renderers schedule repeated work. Clearing content leaves document
   listeners, timers and scheduling without a common teardown path. Give
   each mount a list of disposers. Measure live resources after repeated
   loads, clears, failed starts and disposal during playback.
3. **Surface worker lifetime.** [Loading](../src/brainbrowser/surface-viewer/modules/loading.js)
   lacks a uniform cleanup path for failed parsing and deindexing.
   [Wireframe jobs](../src/brainbrowser/surface-viewer/modules/views.js)
   set a flag on userData and clear it on the shape. Test failed worker,
   retry and cancellation with a fake worker before changing scheduling.
   Check object URL revocation and GPU buffer disposal separately.
4. **Untrusted or ambiguous inputs.** Characterize wide-integer defaults
   in [HDF5](../src/brainbrowser/volume-viewer/volume-loaders/hdf5.js),
   record layout in [NetCDF](../src/brainbrowser/volume-viewer/volume-loaders/netcdf.js)
   and sparse colour and alpha in [PNG](../src/brainbrowser/volume-viewer/volume-loaders/png.js).
   Cap decompression and parser work before admitting new encodings.
   Inspect data-derived HTML in the [classic surface example](../examples/surface-viewer-demo.js).
   Use text nodes for file labels and test literal rendering.
5. **Review and accessibility.** The browser suite checks shortcuts, picks,
   export and restore. Check keyboard-only navigation, screen-reader output,
   contrast, reduced motion and persistent focus across reloads. Validate
   realistic mesh topology and transform directions with independently
   registered data. Dense index construction and reslicing still run on
   the caller's thread. Measure UI stalls before moving work into workers.
6. **Build and release.** The [Gruntfile](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/Gruntfile.js) tests the old
   bundle before compiling, while [Travis](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/.travis.yml) targets Node
   0.10. The two locked Actions jobs cover browsers and package installation.
   They do not reproduce every historical artifact. Pin or replace the
   legacy bundler, compare clean outputs and agree with maintainers on
   artifact and license policy before removing old paths.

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
