# BrainBrowser modernization assessment

Historical assessment of the pinned upstream source. See the [fork audit](../audit.md) and [current roadmap](../../PLANS.md) for changes since this baseline.

16 December 2026 · Proposal for review · [2.5.6 baseline](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4)

[BrainBrowser's product direction](../design/positioning.md) starts with traceable measurements across slices, time and registered surfaces. The host comparison below is one way to test adoption. The library has its own milestones for coordinate handling, format support and embedding.

**Keep the working slice and mesh paths. Start with coordinate correctness and lifetime management.** The current volume loader can already serve a useful 4D slice viewer. The largest risk in using it across applications is selecting different tissue after a viewer switch. The largest missing renderer is 3D scalar volume sampling. Treat these as separate projects.

Read the [experimental record](evidence.md), [proposed API and architecture](../design/architecture.md) and [acceptance criteria](../design/acceptance.md). Open [the independent phantom](coordinates.html) locally in a browser to check the current coordinate behaviour. No package installation or external dataset is required.

## Follow-up work on the fork

The audit below describes the pinned baseline. See [P0 verification](evidence.md#p0-verification-on-the-fork) for the inverse coordinate fix and Grunt investigation, the [asset and license inventory](inventory.md) for distribution gaps and the [DICOM plan](../design/acceptance.md#dicom-support) for file and series support.

The [upstream correction](https://github.com/aces/brainbrowser/pull/378) changes the shared inverse transform and adds a regression test. The [fork integration](https://github.com/dlq/brainbrowser/tree/02f3b5b) combines the typed NIfTI-1 bridge, the private geometry package and an optional DICOM loader. See the [dependency plan](../design/dependencies.md) for the build transition, shipped components and compatibility checks.

## Cite and reproduce a measurement

The [development citation](../../CITATION.cff) credits BrainBrowser contributors
collectively pending review. Include the exact software you ran. For example,
cite *BrainBrowser (dlq development fork)*, viewer `0.0.0-dev.52`,
[commit `18d7e49`](https://github.com/dlq/brainbrowser/tree/18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5)
for the [dev.52 checks](validation.md#viewer-dev52). Get the commit and
archive digest from the matching [inventory](../guides/candidate-inventory.md).
Use `git rev-parse HEAD` for a clean source checkout. Describe any local edits.

- Credit the [original project](https://github.com/aces/brainbrowser) and
  [Sherif et al. (2015)](https://doi.org/10.3389/fninf.2014.00089) for the
  original software design. That DOI identifies the paper.
- Cite each dataset, template and annotation set with its revision, terms
  and transformations. Credit the acquisition instrument, protocol and
  processing tools where known, including versions. Record unknowns explicitly.
  See the [template and landmark credits](../../test/registration/README.md#sources-and-notices)
  and [FreeSurfer reconstruction](../../test/registration/README.md#individual-cortical-surfaces).
- Record the coordinate convention, units, transform and direction, frame
  numbering, interpolation and tolerance. Supply the command, tool versions
  and expected result, as in the [whole-image check](../../test/registration/README.md#verify-every-sample).
  Share only permitted outputs. Use a synthetic case for private data and
  omit participant identifiers, private file paths and sensitive metadata.

## Age and scope of work

BrainBrowser's [first commit](https://github.com/aces/brainbrowser/commit/996b2c8f6761b16a2a01f772cb3ec738db9cae3b) was on 18 March 2010. At the pinned upstream revision, 38 of 41 tracked paths under src last changed during 2014–2016. This includes vendored files. Last change measures maintenance activity and does not establish code quality.

| Last change | Files | Examples |
| --- | ---: | --- |
| 2014 | 19 | Modified three.js and original workers |
| 2015 | 1 | Volume overlay loader |
| 2016 | 18 | Both viewer entry points, MINC, NIfTI-1, pako |
| 2017 | 1 | HDF5 reader |
| 2026 | 2 | Shared loader and PNG support |

Reproduce counts by current path at the baseline. This intentionally excludes the experimental fork and other upstream branches.

```sh
git ls-tree -r --name-only 671e08b src | while read -r path
do
  git log -1 --format=%as 671e08b -- "$path"
done | cut -c1-4 | sort | uniq -c
```

The highest priority is accurate data interpretation. Preserve the slice renderer and validated loader behavior while replacing the implicit coordinate contract with explicit spaces. The largest maintenance tasks are deterministic lifecycle management, repeatable module and worker delivery, and migrating the patched surface renderer. GPU voxel rendering, octant clipping and robust DICOM series handling are substantial feature projects. Estimate those separately after representative prototypes and measurements.

## Repository and upstream work

Snapshot from GitHub API, local Git history and the [npm registry](https://registry.npmjs.org/brainbrowser/latest). Recheck before opening PRs. Upstream is active enough to coordinate changes. The latest merge on master was PNG work in [#375](https://github.com/aces/brainbrowser/pull/375) on 3 November. No release cadence or maintainer commitment is assumed.

| Ref or channel | Observed state | Implication |
| --- | --- | --- |
| upstream/master | 671e08b, default, also the fork's main baseline | Base contributions here until maintainers change the default |
| upstream/dev | 13 unique commits, missing 4 from master, includes DICOM, URL gzip and neuro-choropleth work | Compare individual changes before starting decoder work |
| upstream/copilot/research-threejs-transparency-issue | 3 behind master, no unique commits | Use current master for mesh investigation |
| Distribution | package.json and checked-in build 2.5.6, latest GitHub [release](https://github.com/aces/brainbrowser/releases/tag/v2.5.5) and newest release archive 2.5.5, npm latest 2.3.0 | Specify commit and artifact hash. Verify npm ownership and package contents before planning publication |

All four [open PRs](https://github.com/aces/brainbrowser/pulls) target master. [#369](https://github.com/aces/brainbrowser/pull/369) updates setup instructions. [#374](https://github.com/aces/brainbrowser/pull/374) reports a modern Node callback failure and proposes HTTP, Chrome and npm QUnit. Reproduce it before replacing the runner. [#376](https://github.com/aces/brainbrowser/pull/376) adds DICOM, a separate review from scalar NIfTI. [#377](https://github.com/aces/brainbrowser/pull/377) prepares documentation for a branch rename. A maintainer must still rename the branch.

The [38 open issues](https://github.com/aces/brainbrowser/issues?q=is%3Aissue%20is%3Aopen) include questions and requests as well as bug reports. Triage by reproducible symptom. This is the full number inventory grouped by primary topic.

| Topic | Issue numbers |
| --- | --- |
| Surface migration, opacity, picking, scalars and alignment | [372](https://github.com/aces/brainbrowser/issues/372), 368, 361, 359, 354, 347, 346, 337, 330, 310, 286, 256, 250, 180, 112, 93 |
| Embedding, events, memory and sizing | 353, [338](https://github.com/aces/brainbrowser/issues/338), 333, 293, 197 |
| Data, transforms, controls, masks and formats | 362, 360, 358, 348, 344, 328, 316, 294, 292, 291, 289, 272, 255, 23 |
| Distribution and API documentation | [341](https://github.com/aces/brainbrowser/issues/341), 107, 92 |

## Technical audit

- **Composition.** [Core](../../src/brainbrowser/brainbrowser.js) exposes a script-global namespace. Shared config, events, loaders, colour maps and tree storage support separate volume and surface entry points. Script order, callback completion, mutable viewer fields and worker URLs are part of today's integration contract. No ESM exports, declaration package or locked dependency graph. The example UI uses jQuery 1.6.4 and jQuery UI 1.8.10. Keep these outside the new library.
- **Volumes.** [Modules](../../src/brainbrowser/volume-viewer/modules) create displays and Canvas 2D panels, propagate cursor/slice events and synchronize views. [Loaders](../../src/brainbrowser/volume-viewer/volume-loaders) include MINC with HDF5/NetCDF readers, NIfTI-1, MGH, PNG and overlays. NIfTI uses MINC-style spaces. It prefers positive sform over qform, assigns each affine column independently by dominant component and derives signed steps. Ties fall through to Z. Duplicate assignments and oblique/sheared cases need fixtures. Preserve the raw affine before conversion.
- **Cost and failure modes.** [Shared loader](../../src/brainbrowser/lib/loader.js) buffers XHR or FileReader data and tries whole-file pako inflation on file input. The [NIfTI loader](../../src/brainbrowser/volume-viewer/volume-loaders/nifti1.js) accepts in-memory bytes, swaps bytes in place when required, constructs typed views from the offset to buffer end, allocates Float32 for any nonzero slope including 1 and scans range. For N int16 samples with unit slope, input plus scaled data alone can occupy roughly 6N bytes before gzip, staging or rendering. This is an allocation estimate. Test precision, trailing bytes and ownership explicitly.
- **Lifecycle.** [Keyboard handlers](../../src/brainbrowser/volume-viewer.js#L411) attach to document. Both [volume](../../src/brainbrowser/volume-viewer/modules/rendering.js#L66) and [surface](../../src/brainbrowser/surface-viewer/modules/rendering.js#L912) schedule recurring animation callbacks. clearVolumes emits event cleanup and removes volume state. Some workers terminate on completion. There is no demonstrated viewer-wide disposal contract covering pending callbacks, DOM, listeners, worker URLs and GPU resources. Measure retention before attributing leaks.
- **Meshes.** [SurfaceViewer](../../src/brainbrowser/surface-viewer.js) configures [workers](../../src/brainbrowser/workers) for MNI OBJ, Wavefront OBJ, FreeSurfer ASCII/binary, GIFTI, JSON, intensity, deindexing and wireframe work. XHR/blob worker setup needs a strict-CSP path. [Modified three.js r69](../../src/brainbrowser/surface-viewer/lib/three.js#L26) requires a patch inventory. Issue 372 reports 19 deprecated call sites. Preserve picks, vertex IDs, transparency, colour updates and annotations through migration. The rendering path draws geometry. No voxel ray marcher was found.
- **Toolchain.** [Manifest](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/package.json) declares Grunt, Bower, JSHint, Uglify, concat, clean, compress, Docular and QUnit plugins as dev dependencies. Vendored code including pako 1.0.1, three.js and bundled GIFTI dependencies sits outside normal npm auditing. [Grunt](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/Gruntfile.js) tests via lint and HTML suites, concatenates and minifies two bundles, packages workers and archives, and builds docs separately. [Travis](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/.travis.yml) names Node 0.10 and global grunt-cli. No tracked GitHub Actions workflow or lockfile. The [two QUnit pages](../../test) passed directly in Chromium. Grunt, release reproducibility and hosted CI status remain unverified.

## BIDS Explorer adoption criteria

This feature parity matrix covers the end-user workflow in the [native imaging reference](https://github.com/dlq/bids-explorer/blob/6f050996f27edf9092c93c5e128dd1a4db0244a9/docs/EXPLORER_REFERENCE.md#native-imaging-view). “Observed” refers to this assessment's synthetic runs. “Source” indicates code inspection only. Host decisions stay outside the library.

| Capability | BrainBrowser 2.5.6 evidence | Remaining work or owner |
| --- | --- | --- |
| Three linked planes, position entry and value | Observed via adapter | Verify pixels, clicks, edges and world round trips |
| RAS-oriented voxel readout | Observed disagreement on two transforms | Explicit stored, oriented and world mappings |
| Single planes, zoom, reset, window, maps, crosshair | Source and demo primitives | Stable layout and display commands, in-memory grayscale, viridis and hot |
| Neurological/radiological | No verified unified switch | Mirror axial/coronal display and picking together |
| Scalar NIfTI-1, gzip | Observed int16 buffer, source file inflation | Validate types, scaling, endian, gzip EOF and bounds |
| NIfTI-2 | No native loader found | Shared validated scalar decoder, explicit unsupported cases |
| First frame before completion | Observed with host stream and new instance | Abort, backpressure, atomic replacement, state preservation |
| Frame selection and 1/2/5/10 fps playback | Observed frame calls and host playback | Public frame events, visibility and end behaviour, timing tests |
| Voxel signal | Observed host plot and marker | Bounded cancellable sample API, host timing and chart |
| Lightbox | Slice primitives only | Bounded plane/range/spacing compositor, host target 24 |
| Screenshot | Demo canvas composition and surface export in source | Composable PNG with overlays, host captions and 2048 px long edge |
| Three planes plus 3D and 3D alone | Missing volume backend | WebGL2 feasibility, context recovery and slice fallback |
| Crosshair octant | Missing | Eight anatomical corners, camera and phantom checks |
| Other volumes, meshes, picking, overlays | Existing source paths | Regression protection, mixed-affine alignment requires evidence |
| Embedding, offline delivery, cleanup | Script globals and iframe workaround | ESM, types, local workers, focus, resize, dispose |

**Decision.** Continue optional slice evaluation. Require the [release gates](../design/acceptance.md) before recommending replacement. Neither a mesh demo nor a successful preview establishes 3D or streaming parity.
