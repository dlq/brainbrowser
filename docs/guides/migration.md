# Embedding, migration and release checks

This fork provides private development artifacts. Existing hosts can keep
their backend selection while trying the viewer on synthetic inputs. Keep
a record of the previous artifact hash and settings in the host.
Check [API support and licence](support.md) when choosing imports or
preparing a deployment.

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

For dev.58, existing `createLineSegments` calls remain compatible. Hosts
that need distinct colours at a shared MNI OBJ line endpoint can pass
`cornerColors` (RGBA in index order). Keep the file-wide vertex and index
buffers; compare picks and scalar updates by the original vertex IDs.
The optional field changes the declaration signature but not existing calls.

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
sources. Each package ships the root licence. The viewer contains its own
core. Examples, scans, workers, vendored classic scripts and Daikon stay
outside both tarballs. The [classic build](../../scripts/build-classic.mjs)
has its own byte-for-byte check and preserved attribution blocks. Pin an
exact commit when deploying classic assets because the directory retains
the historical 2.5.6 name.

## Rehearse an upgrade and rollback

Viewer dev.9 adds [3D tinting](../../src/viewer/README.md#tinting-a-volume).
Dev.8 can restore slice layers when the host supplies the same source and
registration. It rejects a saved `volume: "tint"` field. Dev.7 reads plain
sessions only. Retain the original record for rollback. Installing or
removing a layer emits a selection with origin `"overlay"`.

Viewer dev.10 includes geometry dev.12. At a translated half-voxel boundary,
nearest sampling can now recover an exact tie lost during inversion. Check
old paired findings against the original inputs. If verification fails,
review the selected partner voxel before recording a new measurement.

Viewer dev.11 clears surface attributes after the renderer's disposal
event. Hosts implementing a custom Three.js subset need the two
[geometry cleanup methods](../../src/viewer/README.md#optional-surface-adapter)
provided by Three.js r187. Regular Three.js consumers need no code changes.

Viewer dev.12 includes geometry dev.13. Use the optional
[`centerSpace`](../../src/viewer/README.md#choose-a-centre-on-load-and-reset)
when a host defines the centre in oriented voxel order. Earlier viewers
preserve the saved point but reset to the stored centre. Retry signal
sampling at the next selection event after an aborted cursor update.
In the [paged reader](../formats/progressive.md), `pageBytes` is an upper
bound. Use `cachedBytes` for occupancy because a final page can be short.

Viewer dev.13 includes geometry dev.14. Nearest-neighbour labels can
change on a half-voxel boundary when two grids have different origins.
Recheck any saved comparison exactly on an edge. Indexed surfaces and
lines now ignore unreferenced vertices for transparency and bounds.
Hosts using [synchronous measurements](../../src/viewer/README.md#measure-the-loaded-image)
must reacquire the image after preview promotion. For older viewers,
keep a host-owned image or use `sampleSeries()` for the current voxel.

Viewer dev.14 includes geometry dev.15. The nearest sampler reuses
axis indices on diagonal grids. It reads samples again for each probe.
A host may replace a mutable sampling method after mounting, including
when changing a mask. There are no changes to the session format.

Viewer dev.15 includes geometry dev.16. [Portable findings](../../src/viewer/README.md#portable-findings)
use the existing version 1 record. Older viewers can verify the same record
through the geometry package. Host decoders may reuse coordinate arrays,
but their live voxel and world positions must agree with the declared grid.
Recheck paired measurements close to half-voxel boundaries against both
original sources. An inconsistent mapping prevents replay.

Viewer dev.16 includes geometry dev.17. An abort or ready callback that
starts another load now supersedes the original request immediately. Catch
`AbortError` on superseded promises. [Surface findings](surface-link.md)
have a separate record kind. Older clients can still verify the embedded
volume finding. Update [classic loader error handling](classic.md) if a
host parses file names or URLs from the error string.

Viewer dev.17 includes geometry dev.18. Recheck scans with nearly parallel
affine rows. A dependent sform may now fall back to a valid qform or
leave only stored indices. Verify the selected form before replaying old
measurements. At exact half-voxel boundaries on reversed axes, slice pixels
and clicks now choose the higher stored index. Saved integer indices retain
their meaning. A failed slice read restores the previous selection or clears
the image if recovery fails. The session format is unchanged.

Viewer dev.18 includes geometry dev.19. Verify measurements near oblique
half-voxel boundaries against both sources. A previous paired record that
selected the other neighbour can now fail verification. Keep the original
record for review. The session schema is unchanged. The new
[playback event](../../src/viewer/README.md#keep-a-play-button-in-sync)
lets a host update Play and Pause after a seek or visibility change.
Older builds only expose the `playing` getter.

Viewer dev.19 includes geometry dev.20. Recheck registered labels and
paired findings at half-voxel boundaries in either direction. When
inspecting an older finding, keep the original anchor and recompute
the partner before accepting a changed sample. A stale partner can fail
verification even when its intensity matches the correct neighbour.

Viewer dev.20 keeps the same geometry. If a display or overlay edit fails
after drawing starts, the viewer redraws the previous view. If recovery
also fails it clears the scan and emits a load error. A host can then load
another image on the same mount.

Viewer dev.21 preserves the displayed measurement during 3D camera
changes and resolves hits inside grouped surface annotations to the
original vertex. The saved session and finding formats are unchanged.

Viewer dev.22 keeps a 3D canvas sized to its panel under page-wide
canvas limits. Apply size constraints to the panel itself.

Viewer dev.23 includes geometry dev.21. Aborting a native stream releases
its reader even during a stalled read. A cancelled voxel trace rejects
without waiting for background timers. Keep handling `AbortError` when
the user moves the cursor or closes the viewer.

Viewer dev.24 includes geometry dev.22. When a paged operation supplies
its own native cancellation signal, the provider receives a signal that
also stops on series abort. Use the signal passed to `read` for transport.
See [paged cancellation](../formats/progressive.md#pin-a-remote-scan-and-read-its-signal)
for custom providers and older runtimes.

Viewer dev.25 includes geometry dev.23. After lifetime cancellation,
pending series requests keep the host's abort reason. New requests on
the same handle fail as disposed. Open a new series to retry. Read
`viewer.selection` for the last published measurement. Use `image.sample`
for a fresh decoder read. A cancelled finding restore leaves the previous
view or a newer cursor edit in place.

Viewer dev.26 includes geometry dev.24. A snapshot provider that aborts
and then fails before returning its response now preserves the caller's
abort reason for both synchronous throws and promise rejections.

Viewer dev.27 keeps geometry dev.24. A failed WebGL draw or pixel read
returns to the current slices. If a redraw fails during visible-panel
export, the PNG promise rejects. Request a new export after the fallback
or retry 3D. Existing sessions require no conversion.

Viewer dev.28 keeps geometry dev.24 and the same session format. If
`setVolume("off")` cannot read the current slices, the request rejects
and the existing 3D view remains active. If a graphics failure also
prevents a return to slices, handle the `load` error by reloading the scan.

Viewer dev.29 keeps geometry dev.24 and the same session format. When
you restore a volume camera, picks near voxel faces are more stable,
including along oblique rays. Earlier builds could select a neighbouring
voxel at the same pixel.

Viewer dev.30 preserves existing sessions and keeps geometry dev.24.
In oblique views the ray sample count stays stable when the path through
the volume is close to a multiple of half a voxel.

Viewer dev.31 keeps geometry dev.24 and the same session format.
Cancelling a stalled MGH, MGZ, compressed NIfTI or indexed gzip range
releases the decoder's reference to the reader before the host responds.

Viewer dev.32 keeps geometry dev.24 and the session format. For a single
HTTP response, [open the stream with the viewer signal](../formats/progressive.md#one-http-response)
so replacement also stops the fetch. Existing stream inputs still work.
Keep the new Wavefront OBJ and deindex workers together with the classic
viewer. For typed surfaces, forward the shape's optional `cornerNormals`
to preserve hard edges. Scalar arrays still use original vertex IDs.

Viewer dev.33 keeps geometry dev.24 and the session format. Invalid
preview limits, transform preferences or stream budgets too small for
the initial header now fail before the viewer calls a stream opener.
You can correct the options and reuse an untouched response body.

Viewer dev.34 includes geometry dev.25. The session format is unchanged.
Paged navigation can cancel an in-flight scalar transfer and retry it
after the frame settles. Honour the signal for each read and always return
bytes from the same revision. The new `NiftiSeries.readVoxel` method
reads a single scalar without replacing a cache page. Structural mocks
of `NiftiSeries` must implement this method.

Viewer dev.35 keeps geometry dev.25 and the same session format.
An abort listener may replace the pending trace while navigation is
in progress. If the listener closes or reloads the viewer, the old frame
request rejects with `AbortError`.

Viewer dev.36 includes geometry dev.26. Existing calls to `play(fps)`
keep elapsed-time playback. Use [every-frame mode](../../src/viewer/README.md#choose-a-playback-mode)
for sequential review. A fatal preview draw now aborts the pending load.
After a failed seek, a queued cursor edit applies to the recovered frame.
Fractional RAS input immediately next to a reflected half-voxel boundary
can now select a different voxel. Recheck those inputs when comparing
results. Saved sessions still use the same stored voxel centres.

Viewer dev.37 includes geometry dev.27. Read the last selection before
starting a replacement if you need to save it. An abort callback for the
previous load can no longer sample that image. A cancelled paged request
rejects even if cancellation arrives as the next read starts. When handling
host cancellation, check the signal before inspecting the rejection value.
An explicit `null` reason is preserved.

Viewer dev.38 includes geometry dev.28. When two grids share a registered
origin, a voxel offset can distinguish points that round to the same
world coordinate. Recheck paired findings at half-voxel boundaries with
the original scans and registration. An older partner on the wrong side
of the boundary now fails verification. Use the stored voxel for replay.

A restored slice canvas starts blank. The viewer repaints the current
resident frame before allowing PNG export. If you use `createSliceView`
directly, call `draw` again after restoration. You can supply a redraw
callback as its fourth argument. A failed paint can reject an export or
require reloading the image.

Viewer dev.39 keeps geometry dev.28. Cancelling a Blob or File input
also releases the wait for its first two bytes during compression
detection. A replacement or disposal rejects the old load with
`AbortError`. The browser can finish the original read independently.

Viewer dev.40 includes geometry dev.29. When a scan is cropped or a
plane moves to another slice, a stored cursor just below a half voxel
can map to a different label than in dev.39. Recheck affected paired
findings with the original images and registration. A world point that
already rounded to an exact tie still selects the higher stored index.

Viewer dev.41 keeps geometry dev.29. When a 2D canvas reports context
loss, an edit requiring that panel rejects without clearing the scan.
Retry after the grid repaints. A queued cursor move can finish when
the panel recovers or a layout change removes it. Saved sessions keep
the same format.

Viewer dev.42 keeps the same geometry and session formats. In dev.41 a
keyboard or pointer pick in 3D could cause an uncaught error while a
linked slice was unavailable. In dev.42 the selection stays in place
and the live region reports the rejected pick. Pick again once the
slices repaint. On rollback, avoid picking during slice recovery.

Viewer dev.43 rejects a PNG export if a slice bitmap has been cleared
without a context loss event. Call `viewer.setDisplay({})` to repaint
the current slices and check the image before retrying. Surface picks
skip annotations hidden through material visibility. With dev.42,
check the exported panels and hide the marker object itself.

Viewer dev.50 begins mouse selection on press and updates it during a drag.
A stationary click still produces one selection. Hosts that save a record
or issue a remote request for every `selection` should use an explicit
save action or cancel superseded work. Touch taps and keyboard navigation
retain their existing behaviour. Saved data and geometry are unchanged.

Viewer dev.51 and geometry dev.36 add repository, documentation and
reporting links. Update your local archive paths and lockfile together.
No imports, saved data or runtime modules changed from dev.50 and dev.35.

Viewer dev.52 and geometry dev.37 include dated credits, source and rebuild
instructions in `NOTICE.txt` and support notes in the offline API reference.
Keep `NOTICE.txt` and `LICENSE` with the packages. Runtime modules and type
declarations match dev.51 and dev.36 byte for byte.

Viewer dev.53 keeps geometry dev.37. If a custom clock throws at startup,
`play()` still throws and the failed run stops. After a queued seek or
during playback, listen for an `error` with stage `playback`. Refresh the
button from `viewer.playing`. No import or saved record changes are needed.

Viewer dev.59 is a private development preview with geometry dev.37.
Canadian English remains the default. To switch an existing viewer to
Canadian French, import `frCA` from `@brainbrowser/viewer/locales` and call
`viewer.setLocale("fr-CA", frCA)`. Return to English with
`viewer.setLocale("en-CA")`. Verify that the selected voxel, frame and
measurement stay the same. Keep the language preference in the host.

The `error` event adds a stable `code` and a localized `message`. Use the
code for recovery decisions and the message for readers. Keep `cause`
private. When rolling back to dev.53, remove the locale import and calls,
and use the host’s existing messages for each `stage`.

Keep viewer dev.43 with geometry dev.29 as the stable reference. Compare
dev.59 with the frozen dev.53 evaluation to isolate the viewer changes.

After setup in a full checkout of the fork, compare the candidate with
all 46 previous builds from [dev.8](https://github.com/dlq/brainbrowser/commit/a06348b7ee3b5ed5a4733d52389d0fa8536b15d7)
through [dev.53](https://github.com/dlq/brainbrowser/commit/3888a226a79d40d6482b5cde644ae32f7650822b).
The [upgrade script](../../test/verify-upgrade.mjs) rebuilds each revision
from local Git objects in a temporary directory, verifies its archive
SHA-256 and packs the current viewer. This requires `tar` and the installed
browser engines. A shallow checkout may lack the reference commit.

```sh
node test/verify-upgrade.mjs chromium firefox webkit
```

To use retained archives instead, check each SHA-256 against its saved
inventory before running the [rollback test](../../test/verify-rollback.mjs).
Run both commands below again using dev.53 as the first argument.

```sh
node test/verify-rollback.mjs \
  build/viewer/brainbrowser-viewer-0.0.0-dev.43.tgz \
  build/viewer/brainbrowser-viewer-0.0.0-dev.59.tgz
```

The check installs each archive offline, runs three isolated pages in
sequence and passes JSON state from the previous build to the candidate
and back. It verifies a paged signal of 3121 at stored voxel (1, 2, 1) on
frame 3, display settings, PNG output, removal of all owned DOM and
rejection of mismatched source revisions. It also installs a fixed-frame
overlay with value 121 in the candidate, restores it using a trusted
binding and checks that the earlier build reads that layer with the same
binding. All versions must refuse an unresolved source. Dev.8 must
reject a tint setting without changing the view. Dev.9 and later must restore it.
Use `BROWSER_ENGINE=webkit`
for a second engine. Repeat in the real host before switching any default.

The [paired finding check](../../test/verify-paired-rollback.mjs) also
exchanges JSON in both directions using each installation's geometry
module in Node. It covers the translated half voxel corrected in dev.10
and the cropped grids corrected in dev.40. The receiver must reject a
different partner voxel even if its intensity matches. Keep the original
record and review the registration and both stored indices before taking
a new measurement. Never silently replace the partner.

To compare a renderer change, also run the [raster check](../../test/verify-raster.mjs)
with the same two trusted tarballs. It uses the system `tar` command to
read individual modules from each archive.

```sh
node test/verify-raster.mjs \
  build/viewer/brainbrowser-viewer-0.0.0-dev.43.tgz \
  build/viewer/brainbrowser-viewer-0.0.0-dev.59.tgz
```

Each build uses its own geometry and slice renderer in the same browser
with identical fonts, inputs and settings. Compare every RGBA byte across rotated and reflected grids,
shear, missing samples, different zoom levels, palettes and Lightbox.
The comparison covers 81 tiles. Repeated rows in enlarged
orthogonal planes now reuse painted pixels. Sheared planes still project
each display row independently.

The original NIfTI and world-cut session can travel in both directions.
Readers before dev.5 reject the additional native cut field and the
`affine` grid form. Keep the original record and its source revision if
rolling back. Use a reader that understands the recorded geometry to open
selections from MINC, DICOM or MGH. Never relabel an affine as an sform.

## Beta publication and rollback

**Proposed procedure for the authorized release owners.** Current
development builds remain private. No workflow publishes npm packages.

1. Record approval for the viewer scope, repository, build environment,
   support window and security channel. Confirm the licence, notices and
   source offer. Keep standalone geometry private. Assign a reviewer
   independent of the person preparing the release.
2. On the proposed release revision, review the changelog, compatibility
   matrix, API baseline, citation metadata and migration notes. Compare
   the rollback tests with the previous release. Record the exact version,
   current registry tags if any and prior verified installer and lockfile.
3. After approval, prepare a separate public viewer manifest. Change only
   reviewed fields and update installation **and usage** instructions.
   Build once from the reviewed tag. Recheck the packed contents, SHA-256,
   npm integrity, source download, dry run and clean app installs. Stop
   on unexpected differences. The private simulation does not authorize
   this step or supply the public tarball.
4. Require approval for those exact bytes. Use the agreed trusted publishing
   workflow with provenance and the `next` tag. Leave `latest` unchanged.
   Independently download that exact version and verify integrity, source
   revision and provenance. Reinstall into a fresh app, open the sample,
   check voxel (24, 24, 24) at value 144, close the viewer and repeat
   with the lockfile. Check the npm README and the live site before
   announcing availability.
5. If verification fails, stop promotion and record the affected version.
   Restore the previous verified `next` target if one exists. For a first
   beta, withdraw the beta tag without redirecting users to an unrelated
   package. Notify affected testers through the agreed channel. Restore
   each application's previous manifest, lockfile and viewer assets,
   reinstall, then verify the saved selection and original measurement.
   Issue a corrected version and repeat all checks.

## Release decisions still required

1. Record the commit, package and deployment hashes, tested browser builds,
   GPU and fallback results. Run the [benchmark protocol](../design/acceptance.md#testing-and-benchmarking).
   Confirm actual Safari, target hardware, keyboard and assistive technology.
2. Have maintainers review the [asset inventory](../research/inventory.md)
   and unresolved embedded modules and example licences. Check modified
   source, notices, source availability and intended network deployments
   with the appropriate reviewers. Avoid shipping historical models with a
   library release.
3. Confirm the package scope, release signer, maintenance commitments, change log,
   migration window, security contact and maintenance ownership. Keep
   private manifest flags until those decisions have been made.
4. Ask each host team to verify its [adoption criteria](../research/README.md#bids-explorer-adoption-criteria),
   including local and remote webviews. The [isolated webview](webview.md)
   and [plain browser embedding](embedding.md) cover the library boundary.
   Check application access policy and resource cleanup separately.
