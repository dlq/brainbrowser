# Troubleshooting

If your scan won’t open, try **Load sample** in the [file viewer](../../examples/consumer/index.html)
and check [formats, size limits and browser requirements](formats.md).
The public T1 sample starts at **48**. The offline sample starts at **144**.

For a repeatable check in your own app, pass the bytes returned by
[`sample()`](../../examples/consumer/sample.mjs) to `viewer.load`.
Compare the centre value with the [synthetic scan](../../examples/consumer/index.html#synthetic).

## Choose a supported input

| Input | How to open it |
| --- | --- |
| Scalar NIfTI-1 or NIfTI-2 | Pass a single `.nii` or `.nii.gz` file to `viewer.load(file)`. Check [supported ranks and voxel types](../formats/nifti-codec.md#supported-inputs). |
| FreeSurfer volume | Use `viewer.load(file, { format: "mgh" })` for [MGH or MGZ](../formats/mgh.md) with scanner geometry. |
| Scalar MINC or a regular monochrome DICOM stack | Decode through the [classic loader](classic.md) or [optional DICOM plugin](../formats/dicom.md) first. Confirm millimetres, then use `createClassicImage` from `@brainbrowser/viewer/geometry`. |
| PNG or a cortical mesh file | Use the [classic scripts and workers](classic.md). The typed [surface adapter](../../src/viewer/README.md#optional-surface-adapter) accepts decoded mesh data. |

## The viewer is blank

A blank screen can mean the app failed to import the viewer or the
browser could not display the image. Check the browser console first.

- **Cannot find module.** Install the [local archive](installation.md#install-in-your-app)
  in the application that imports it. An offline install also needs any
  other dependencies of your app to be available locally.
- **Module blocked.** Use an HTTP server. Check that the browser receives
  JavaScript for `.mjs` requests, including dynamic imports. Keep
  `viewer/` and `geometry/` together when copying `dist/`. Check the
  console against the [example content security policy](embedding.md#serve-the-page).
- **Empty panel.** Mount after the element exists in a browser window.
  Check the container width, call `viewer.load` and handle its rejection.
  A successful load adds slice canvases. Your app provides the toolbar.
- **Missing browser APIs.** The viewer uses ES2022 modules, Canvas 2D
  and `AbortSignal.any`. Gzip decoding uses `DecompressionStream`. For a
  first check, use an uncompressed file in a current desktop browser.

## A file fails to load

**Check completeness first.** Try the [synthetic scan](../../examples/consumer/index.html#synthetic),
then retry with a complete copy of the scan. A file can have a valid header
and still be missing part of the last frame. Check its byte count or checksum
against a trusted copy. For a remote read, verify that the response contains
image data and that every requested range comes from the same revision.
Changing the size limit cannot recover missing bytes.

Local NIfTI files use gzip detection. A network stream needs
`compression: "gzip"` only when the bytes arriving at the viewer are
still compressed. If the browser decoded the HTTP content encoding,
leave the default. Check the response status and body before passing
the stream to the viewer.

**Check the decoded size.** The default `maxBytes` limit is 256 MiB. A small compressed file can
exceed the limit after decoding. For a long, uncompressed NIfTI series
try `viewer.load(file, { mode: "paged" })` when one frame fits. A single
gzip stream requires sequential reads. See [large scans](../formats/progressive.md)
for reading selected slices and controlling memory use.

A preview can appear before a later read fails. Await `viewer.load`
before saving a measurement. Handle rejections on the initiating
operation and listen for [viewer errors](../../src/viewer/README.md#input-and-ownership)
to distinguish loading, playback and 3D failures. Clear stale readouts
if the viewer clears the image. Replacing a scan can reject the old
request with `AbortError`. Let the current request update the panel.

## Image B is missing or misaligned

Open **Compare scans** and confirm the shared space before selecting B.
Check both transforms and the overlap in millimetres. Choose one frame
or match the number of frames in A. Increase opacity and try **Intensity**
to check the image before selecting a label style. If the anatomy does
not line up, remove B and check registration outside the viewer.
The [paired QC demo](../../examples/consumer/review.html) shows a known shift.

## Playback stops or the slider disagrees with the image

Reaching the last frame, hiding the tab or seeking manually stops playback.
Try [the four-frame synthetic example](../../examples/consumer/playback.html#synthetic). Select
frame 4 and press **Play**. The first frame should return, with value 144
at the centre. At the end, the button should read **Play** again.

If a frame fails to load or draw, check `viewer.selection`. A selection
means the viewer retained a measurement. Restore the slider from
`selection.frame`, accounting for its numbering convention. For the
example’s one-based slider, use `selection.frame + 1`. Retry when the image
is available. If the selection
is null, clear the value, disable playback and reload the scan.

## My app reports the same failure twice

Use one visible [status message](../../examples/consumer/playback.mjs) with
`role="status"`. Keep raw exceptions, file names and source URLs private.
Choose one reporting path for each operation.

| Operation | What the host should handle |
| --- | --- |
| Open a scan | Catch the rejected `load()` promise. It can coincide with an error event at stage `load`. The [first image example](../../examples/consumer/index.mjs) subscribes after the promise resolves to catch later display failures. |
| Seek or restore | Catch the rejection from `setFrame()` or `restoreFinding()`. Ignore a superseded request. Keep the last verified selection if the image is still available. |
| Start playback | Catch synchronous exceptions from `play()`. A later failure, including a delayed start after a seek, pauses the run and emits an error at stage `playback`. Use the `playback` event to update the button. |
| Show a volume | If an error arrives at stage `volume`, check `volumeMode` and offer the remaining slices. Avoid a second message for the same fallback. |

## The point or value looks wrong

- Compare the stored voxel and zero-based frame first. The example's
  slider labels frame zero as **1**. Read `viewer.selection.value`
  after loading. Zero is a measurement. A missing sample is `null`.
- Stored indices, RAS-oriented indices and world millimetres describe
  different spaces. Inspect [the selected transform and units](../formats/nifti-affine.md)
  before linking two images. Anatomical left and right cannot be
  inferred from storage order alone.
- The default centre uses `floor(length / 2)` on each stored axis. For
  even, reflected images a host using RAS indices may choose the other
  middle voxel. See [centre selection](../../src/viewer/README.md#choose-a-centre-on-load-and-reset).

## Slices work but 3D is missing

After loading, try `await viewer.setVolume("alongside")`. Check
`viewer.volumeMode` and keep the slices usable if the mode is `"off"`.
The optional renderer needs WebGL2, `ResizeObserver` and a usable
graphics context. Check that the dynamic module loads and that the
[3D panel has room](embedding.md#size-the-3d-panel). Keep the keyboard
focus indicator visible in your host's stylesheet.

## PNG export fails

Wait for the requested frame to finish drawing. Try
`await viewer.exportPNG(1024)` with slices visible. For a volume-only view,
use `await viewer.exportPNG({ panels: "visible" })`. If a canvas loses its
graphics context, wait for the display to recover before retrying. If
that fails, reopen the scan. A caption needs room inside the requested
size and can have at most two lines. Keep identifiable text and images
out of shared examples.

## Old views or duplicate canvases remain

Use one viewer per element. Either call `viewer.load` again on that
viewer or dispose it before creating a new one. On panel removal, call
`viewer.dispose()` even if the read failed or is still pending. Remove
your own event handlers and release borrowed inputs once no viewer uses
them. The [component recipes](integrations.md) show cleanup on file
changes and unmount.

## Ask for help

Send a minimal reproduction to the team that supplied your preview.
Include the archive version or Git commit, browser and operating system,
the example you started from, steps to reproduce and expected versus
observed results. Include the error stage or a short, redacted message.

Use the [synthetic scan](../../examples/consumer/index.html#synthetic).
Keep real scans, names, paths, access tokens, private URLs, metadata,
screenshots and saved findings out of reports.
If the issue only appears with a particular file, describe the format
and failure without sharing the file.
