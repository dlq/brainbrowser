# Embedding, migration and release checks

This fork provides private development artifacts. Existing hosts can keep
their backend selection while trying the viewer on synthetic inputs. Keep
a record of the previous artifact hash and settings in the host.

## Pick the smallest entry point

| Existing use | Candidate | Compatibility check |
| --- | --- | --- |
| Read measurements without a browser | [Geometry](../../src/geometry/README.md) | Compare raw indices, displayed sample, position in mm, transform diagnostics and frame at an asymmetric landmark. |
| `BrainBrowser.VolumeViewer.start` with scalar NIfTI | [Typed viewer](../../src/viewer/README.md) | Call `createViewer` once per element. Await `load`, subscribe with `on` and dispose on unmount. Compare labelled orientations, keyboard picks, playback, frame and export. |
| `getVoxelCoords` or `worldToVoxel` | `selection` and `setPosition` | Classic i,j,k use header order. Map through the file geometry before sending a stored or RAS point. Do not copy three numbers between APIs without checking their space. |
| NIfTI-1 callback volume | [Decoded volume bridge](../formats/nifti-volume.md) | Keep the underlying data alive while borrowed. Geometry reads do not move the classic cursor. |
| Overlays, labels and registration | [Comparison and findings](review.md) | The host resolves compatible source revisions and supplies explicit transforms. Validate both samples before saving. |
| MGH and MGZ | [Typed viewer](../formats/mgh.md) with `format: "mgh"` | Check scanner RAS positions separately from the surface registration. Wait for complete decoding. |
| MINC, PNG and surface file loading | [Classic scripts and workers](classic.md) | Deploy the viewer and matching worker directory together. Preserve the original files and compare picks by vertex ID. Decoded scalar MINC volumes can also use the typed viewer. |
| Local DICOM series | [Optional pilot](../formats/dicom.md) | Check input limits, regularity, transfer syntax and pixel policy. Use synthetic data until the host has reviewed privacy. |

## Ownership and fallback

- The host selects the backend, authorizes data, routes requests and keeps
  registration, file paths, notes and authentication out of telemetry. An
  opaque ID alone does not authorize a saved finding. Images and screenshots
  may contain sensitive pixels even after metadata removal.
- The viewer owns its mount, input callbacks, subscriptions, playback,
  cache and optional GPU resources. The host owns the parent, surrounding
  controls, borrowed inputs and signal source. Missing physical units or
  ambiguous orientation can restrict spatial operations. Keep unavailable
  samples separate from zero. Treat previews as provisional.
- Keep a working slice view when 3D fails. On an unsupported format, abort
  and dispose the new session before remounting the previous backend with
  the same authorized input. Recompute the selection from explicit coordinates
  and recheck the scalar. Preserve the original saved record if it cannot be
  validated. Roll back both the viewer and associated assets together.

## Build a local candidate

Use a clean Git checkout, Node 24.24.0, npm 11.21.3 and Python 3. These
commands install development tools and generate local files only.

```sh
npm run setup
npm run browsers -- chromium firefox webkit
npm test
BROWSER_ENGINE=firefox node test/run-qunit.cjs
BROWSER_ENGINE=webkit node test/run-qunit.cjs
npm run test:candidate
node scripts/candidate-inventory.mjs > build/viewer/candidate.json
python3 docs/research/inventory.py HEAD > build/viewer/assets.json
```

Compare the [candidate inventory](candidate-inventory.md) with the CI
digest for the same revision. The separate assets report catalogues the
Git tree. Keep generated reports with the archives.

The [package audit](../../scripts/check-tarball.mjs) builds each archive
twice, compares SHA-256 digests, installs offline in a fresh directory,
checks the exact file list and verifies the source maps against the included
sources. Each package ships the root license. The viewer contains its own
core. Examples, scans, workers, vendored classic scripts and Daikon stay
outside both tarballs. The [classic build](../../scripts/build-classic.mjs)
has its own byte-for-byte check and preserved attribution blocks. Pin an
exact commit when deploying classic assets because the directory retains
the historical 2.5.6 name.

## Rehearse an upgrade and rollback

Viewer dev.8 adds [registered slice overlays](../../src/viewer/README.md#registered-slice-overlays).
Dev.7 can reopen sessions captured without an overlay. A session containing
an overlay requires a compatible reader and the host's authorized source.
Retain the original record if a host needs to roll back. Earlier builds
reject the additional field. Selection events can now report origin
`"overlay"` when a layer is installed or removed.

From a full checkout of the fork after setup, run both browser checks
against the [pinned dev.7 build](https://github.com/dlq/brainbrowser/commit/9a23239d81244e3b8725351faf83c3f51b82a065).
The [upgrade script](../../test/verify-upgrade.mjs) rebuilds that revision
from local Git objects in a temporary directory, verifies its archive
SHA-256 and packs the current viewer. This requires `tar` and the installed
browser engines. A shallow checkout may lack the reference commit.

```sh
node test/verify-upgrade.mjs chromium firefox webkit
```

To use retained archives instead, check each SHA-256 against its saved
inventory before running the [rollback test](../../test/verify-rollback.mjs).

```sh
node test/verify-rollback.mjs \
  build/viewer/brainbrowser-viewer-0.0.0-dev.7.tgz \
  build/viewer/brainbrowser-viewer-0.0.0-dev.8.tgz
```

The check installs each archive offline, runs three isolated pages in
sequence and passes JSON state from the previous build to the candidate
and back. It verifies a paged signal of 3121 at stored voxel (1, 2, 1) on
frame 3, display settings, PNG output, removal of all owned DOM and
rejection of mismatched source revisions. It also installs a fixed-frame
overlay with value 121 in the candidate, restores it using a trusted
binding and checks that the earlier build refuses the layered state.
Use `BROWSER_ENGINE=webkit`
for a second engine. Repeat in the real host before switching any default.

To compare a renderer change, also run the [raster check](../../test/verify-raster.mjs)
with the same two trusted tarballs. It uses the system `tar` command to
read individual modules from each archive.

```sh
node test/verify-raster.mjs \
  build/viewer/brainbrowser-viewer-0.0.0-dev.7.tgz \
  build/viewer/brainbrowser-viewer-0.0.0-dev.8.tgz
```

Both versions draw in the same browser with identical fonts, inputs
and settings. Compare every RGBA byte across rotated and reflected grids,
shear, missing samples, different zoom levels, palettes and Lightbox.
The comparison covers 81 tiles. Repeated rows in enlarged
orthogonal planes now reuse painted pixels. Sheared planes still project
each display row independently.

The original NIfTI and world-cut session can travel in both directions.
Readers before dev.5 reject the additional native cut field and the
`affine` grid form. Keep the original record and its source revision if
rolling back. Use a reader that understands the recorded geometry to open
selections from MINC, DICOM or MGH. Never relabel an affine as an sform.

## Release decisions still required

1. Record the commit, package and deployment hashes, tested browser builds,
   GPU and fallback results. Run the [benchmark protocol](../design/acceptance.md#testing-and-benchmarking).
   Confirm actual Safari, target hardware, keyboard and assistive technology.
2. Have maintainers review the [asset inventory](../research/inventory.md)
   and unresolved embedded modules and example licenses. Check modified
   source, notices, source availability and intended network deployments
   with the appropriate reviewers. Avoid shipping historical models with a
   library release.
3. Confirm the package scope, release signer, support policy, change log,
   migration window, security contact and maintenance ownership. Keep
   private manifest flags until those decisions have been made.
4. Ask each host team to verify its [adoption criteria](../research/README.md#bids-explorer-adoption-criteria),
   including local and remote webviews. The [isolated webview](webview.md)
   and [plain browser embedding](embedding.md) cover the library boundary.
   Check application access policy and resource cleanup separately.
