# Troubleshooting

First try the [synthetic scan](../../examples/consumer/index.html). The
centre value should be **144**. If it works, try the same input in your
app before investigating a specific file. The example's
[`sample()`](../../examples/consumer/sample.mjs) returns bytes you can
pass to `viewer.load`.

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

- **Cannot find module.** Install the [local archive](getting-started.md#install-in-your-app)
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

Local NIfTI files use gzip detection. A network stream needs
`compression: "gzip"` only when the bytes arriving at the viewer are
still compressed. If the browser decoded the HTTP content encoding,
leave the default. Check the response status and body before passing
the stream to the viewer.

The default `maxBytes` limit is 256 MiB. A small compressed file can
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

Use the synthetic scan. Keep real scans, names, paths, access tokens,
private URLs, metadata, screenshots and saved findings out of reports.
If the issue only appears with a particular file, describe the format
and failure without sharing the file.
