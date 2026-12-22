# BrainBrowser viewer

Private ES module preview for JavaScript and TypeScript. Mount a viewer on a
DOM element, inspect scalar images, and dispose the mount when its host
closes. No runtime dependencies, global scripts, CDNs or worker setup are
required. The library leaves file selection, authentication and persistence
to your application.

## Your first viewer

[Open the examples](https://github.com/dlq/brainbrowser/blob/dev/docs/guides/getting-started.md)
to try a synthetic scan. If you already have the archive, install it
from the directory containing your application's `package.json`.

```sh
npm install --offline --ignore-scripts ./brainbrowser-viewer-0.0.0-dev.58.tgz
```

The viewer includes geometry. Open `node_modules/@brainbrowser/viewer/dist/api.html`
in a browser to search the reference for the installed version.

## Mount and unmount

Pass an empty element with a stable accessible name, a NIfTI `File`
and a separate `<output>` for the value. The viewer draws three linked
slices. Your app provides the file picker and other controls.

```ts
import { createViewer } from "@brainbrowser/viewer";

export function mount(element: HTMLElement, file: File, output: HTMLOutputElement) {
  const viewer = createViewer(element);
  output.value = "Loading…";
  viewer.on("selection", point => {
    output.value = "Value " + (point.value ?? "unavailable");
  });
  viewer.load(file).catch(() => {
    if (!viewer.disposed) output.value = "Could not open this scan.";
  });
  return () => {
    viewer.dispose();
    output.value = "";
  };
}
```

Use `const close = mount(element, file, output)` and call `close()` before
removing the element, even while loading. Disposal removes subscriptions.
For complete [JavaScript, TypeScript, React and Vue examples](https://github.com/dlq/brainbrowser/blob/dev/docs/guides/integrations.md)
or [troubleshooting](https://github.com/dlq/brainbrowser/blob/dev/docs/guides/troubleshooting.md),
see the consumer guides. To try 3D after a successful load, call
`await viewer.setVolume("alongside")` inside your mount.

The viewer owns a child `.brainbrowser-viewer` with `.brainbrowser-planes`
and `.brainbrowser-volume` containers. Size them with host CSS. Apply a
width limit to `.brainbrowser-volume` itself. Its canvas fills the panel,
which defaults to a 2:1 ratio when only the width is specified. The example
uses a 3:1 flex layout on wide screens and stacks on phones. For plain HTML,
serve the complete `dist` directory with JavaScript MIME types and import
`./dist/viewer/index.mjs` from an external module. Keep sibling `geometry`
modules in place. The browser tests use a nested path and a same-origin CSP.
The host must permit those modules including dynamic imports. This build
uses ES2022, AbortSignal.any, Canvas 2D, and native DecompressionStream
for gzip. WebGL2 and ResizeObserver are needed for the optional 3D view.

### Change the viewer language

Each mount starts in Canadian English unless you choose another language.
Supply the matching messages when you mount the viewer or switch languages.
For example, start in French and let the host switch to English while
the scan stays open.

```js
import { createViewer, createViewerLanguage } from "@brainbrowser/viewer";
import { frCA } from "@brainbrowser/viewer/locales";

const viewer = createViewer(document.querySelector("main"), {
  locale: "fr-CA", messages: frCA
});
const french = createViewerLanguage("fr-CA", frCA);
const offset = french.duration(2.5);
const stamp = french.dateTime(new Date("2025-01-01T00:15:00Z"), {
  timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short"
});

viewer.setLocale("en-CA");
```

Call `viewer.setLocale("fr-CA", frCA)` to return to French. Read `viewer.locale`
to update your own controls. Changing languages preserves the scan, focus,
crosshair, playback and 3D camera. The viewer updates its captions, keyboard
instructions, screen reader announcements and recovery messages. The host
owns menus and buttons. English-only applications can omit the locales import.

Use `french.duration(point.timeSeconds)` for a known offset from the start of
the acquisition. Keep a missing offset distinct from zero. The example shows
2.5 seconds with a decimal comma. Use `french.dateTime` for a host-supplied
instant, given as a `Date` or Unix milliseconds. Always choose a time zone.
This example falls on 31 December in Toronto and 1 January in UTC. Request
only `timeStyle` for a clock or only `dateStyle` for a calendar date. Keep a
date without a time or zone separate from an instant. No timestamp is inferred
from the scan. Display formatting never changes numbers in a finding.

For another language, copy the keys of `enCA` into a plain object typed as
`ViewerMessages`. Translate the sentences, keep placeholders such as
`{coordinates}` and `{value}`, and reorder them as needed. Validate with
`createViewerLanguage(locale, messages)`. Missing keys, extra keys, blank
text and incorrect placeholders fail before a switch. Test both text
directions with an asymmetric image. The order of the axes stays fixed.
Use `number` and `list` on the returned formatter for your own measurements.
Pass it to `setLanguage` on a standalone slice or volume view.

### Choose a centre on load and reset

By default the viewer selects `floor(length / 2)` on each stored axis.
On an even reflected axis the two middle voxels swap places. For a
32-voxel axis with world X = −32 − 2i mm, the default stored index 16
has RAS index 15 and X = −64 mm. A host using oriented voxel controls
can opt in to RAS index 16, stored index 15 and X = −62 mm.

```ts
const viewer = createViewer(element, { centerSpace: "rasVoxel" });
```

This choice affects the initial position and `reset()`. Explicit positions,
session restore, world coordinates and the display convention keep their
existing meaning. Without a reliable orientation the viewer uses storage
order and reports `selection.rasVoxel` as null.

## Try it in this repository

Run `npm run setup` and `npm run review` from the repository root with Node 24
and npm 11. Open [the example](http://127.0.0.1:8011/viewer/). At stored
voxel **56, 36, 36** the moving sphere has value **240** at frame zero,
at **16, −12, 0 mm**. Change the display convention and compare the same point.
Use the coordinate menu to enter stored indices, oriented RAS indices or
world millimetres. Unavailable spaces are disabled. The current selection
is rounded to the nearest voxel. Playback leaves unfinished entries alone.
Open **Voxel signal** and click the plot or use its arrow, Home and End keys.
The example samples up to 512 frames and shows the original frame numbers
on the slider, starting at 1. The API uses zero-based indices.
Advance to frame 11. Its location stays fixed and its intensity changes.

Open **Segmentation** and select **Moving sphere** to follow a label across
frames. Switch between **Fill** and **Outline**, adjust opacity or export a
PNG. Enable **Tint 3D** with the linked volume and choose a cutaway to see
the interior. **Open labels** accepts a single-frame NIfTI, MGH or MGZ label map
after you confirm that it shares the base image’s RAS space in millimetres.
This example limits local maps to 64 MiB and 256³ voxels.

## Input and ownership

- `await viewer.load(input, options)` accepts a borrowed Uint8Array, Blob,
  File, decoded `ScalarImage`, response body, stream opener or host range reader. Keep borrowed bytes
  immutable. Replacing a load stops playback, cancels its owned reads,
  clears the previous image and drops its 3D resources. Display settings
  persist. Replacement and disposal revoke the previous sampler and
  selection before notifying the old provider of cancellation. A signal
  supplied at load time governs that image's lifetime. Aborting inside
  a loading or header listener stops delivery to subsequent listeners.
  Forward the signal to your transport so the host can stop its own I/O.
  For a Blob or File, cancellation releases the caller even during gzip
  detection. The browser may finish a pending read. Its result is ignored.
- Byte inputs default to NIfTI. For MGH and MGZ pass `{ format: "mgh" }`.
  The sequential reader requires explicit scanner geometry, checks the
  header and payload, and waits for the end of the input before displaying
  the volume. Use `compression: "gzip"` for MGZ streams and range readers.
  Local files and arrays are detected by gzip signature. MGH has no
  progressive preview, paged mode or NIfTI transform preference.
- For scalar MINC and DICOM from the classic loaders, pass
  `createClassicImage(volume, { units: "mm" })` from
  `@brainbrowser/viewer/geometry` after confirming spatial units.
  Native DICOM windows and polarity are applied to display only.
- Sequential NIfTI reads can emit a first-frame `preview`. The selected voxel
  carries forward to `ready`. Wait for readiness before saving or measuring
  a whole series. Corrupt input invalidates the preview. Raw byte arrays
  decode directly. Local gzip is detected by magic bytes. For a single
  forward transfer, supply an opener as below, or pass an existing
  `response.body` and manage the network request yourself. Specify
  `compression: "gzip"` for streams or range readers delivering gzip bytes.
  Use `"none"` (the default for remote sources) if the browser already
  decoded HTTP content encoding. The viewer consumes the stream once,
  cancels unfinished reads on failure and releases its lock.
  It checks preview limits, transform preferences and room for the initial
  header and staging buffers before calling the opener or locking a body.
  Further checks depend on the header, including the full image size.
- `mode: "paged"` reads an uncompressed frame at a time from a seekable
  source. A new seek aborts a superseded range. Without a usable physical
  transform, the viewer permits index inspection and keeps unavailable
  physical coordinates null. A single gzip stream is sequential. For independently
  compressed blocks, pass `createIndexedGzipReader(source, members)`
  as the uncompressed range source. Supply the exact compressed and
  decoded byte counts per member from the same trusted revision. The
  adapter checks each touched member to EOF. It defaults to 8 MiB per
  member (encoded or decoded), 8 MiB per requested range and 64 KiB
  input chunks. Use geometry's slice reader if one frame will not fit. Default limits are 256 MiB for `maxBytes`,
  16 MiB for `maxPreviewBytes`, 256 KiB for `chunkBytes` and `maxBytes`
  for `maxCompressedBytes`. These bound loader operations. Browser,
  host buffers, decoder scratch space and renderer allocations are extra.
- Subscribe with `on("loading" | "header" | "preview" | "ready" | "selection" | "playback" | "error", callback)`.
  Each returns an unsubscribe function. Load IDs distinguish generations.
  `viewer.selection` returns the last published immutable snapshot without
  sampling the decoder. If a listener moves the cursor during `preview` or
  `ready`, later listeners and the load result reflect the latest selection.
  Streamed inputs emit a `header` with the expected frame count before
  preview. Selection `origin` distinguishes load, frame, position, reset,
  restore and overlay. Error events include `stage`, `code`, a localized
  `message` and the original `cause`. Show the message as plain text.
  Keep the cause private. For `readScalarImage`, handle cancellation first,
  then use `viewerErrorMessage(viewerErrorCode(error), frCA)` for French.
  Handle rejected operations, including AbortError on supersession.
  Call `dispose()` on removal, even after a failed load. Repeated disposal is safe.

For a new HTTP transfer, forward the callback's signal to `fetch`. This
lets the viewer cancel the request even before response headers arrive.
The callback returns a fresh readable byte stream, directly or as a promise.
`readScalarImage` accepts the same callback. Use a range reader for paging.

```js
await viewer.load(async signal => {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw Error("Missing image body");
  return response.body;
}, { compression: "gzip" });
```

## Keyboard controls

Tab enters each plane in a three-panel layout. Lightbox uses one Tab stop.
Use the arrow keys to move within the focused plane. Page Up and Page Down
move to the previous and next displayed slice. Home and End move to the
first and last. In Lightbox, Enter or Space selects the focused tile at
the same in-plane position. Modified keys stay available to the host.

The focused canvas describes its plane, slice, directions, stored voxel,
zero-based frame and value. Keyboard picks update a polite status region.
Playback does not announce every frame.

In 3D, arrows rotate and plus or minus changes zoom. Press Enter or Space
to show a ring at the centre. Move it with the arrows by one rendered pixel,
or hold Shift for steps of about a tenth of the panel. Home recentres the
ring. Press Enter or Space again to select the voxel that contributes most
to that ray. An empty ray leaves the selection unchanged. Escape cancels.
Tab leaves the panel even while aiming. The focused canvas describes the
current selection, camera or ring position and active cutaway.

## Measure the loaded image

`viewer.image` gives synchronous read-only access to the current scalar
image, including a provisional preview. It is `null` before loading and
after a failed load or disposal. Sampling never starts a range request.
A nonresident voxel returns `null`. Use `sampleSeries()` to request a
trace across pages.

Metadata is a frozen copy of the public fields at load time. Host decoders
can reuse coordinate buffers and supply live samples. Keep the grid and
timing stable while mounted. Load a new revision when either changes.

```js
import { measureVoxel } from "@brainbrowser/viewer/geometry";

const stop = viewer.on("ready", ({ storedVoxel, frame }) => {
  const point = { space: "storedVoxel", xyz: storedVoxel };
  const report = measureVoxel(viewer.image, point, [frame]);
  console.log(report.samples[0].value);
});
```

Reacquire `viewer.image` after preview promotion or replacement.
The old view's methods throw `InvalidStateError` as soon as the source
is released, including on cancellation or disposal. Copy a report for
later use. If another viewer needs an independent lifetime, use
`readScalarImage()` and supply that image to both viewers.
Calling `stop()` or disposing the viewer releases the subscription even
when the host retains the cleanup function.

## Frame timing

`viewer.timing` gives the file's regular `stepSeconds` and `offsetSeconds`
for a valid rank-four NIfTI time axis. `selection.timeSeconds` includes
that offset. Both are null when timing is unavailable. Use the original
zero-based frame index in sparse samples. With a known time axis, the
corresponding time is `offsetSeconds + frame * stepSeconds`. Host playback
speed has no effect on these measurements.

## Controls and state

| Operation | Contract |
| --- | --- |
| `setPosition({ space: "storedVoxel", xyz: [1, 2, 3] })` | Also accepts `rasVoxel` or `worldMM` when available. Selects the nearest in-bounds sample. Read `selection` for coordinates, frame, value and provisional status. |
| `setDisplay({ layout: "axial", convention: "radiological", zoom: 2 })` | Layouts include three, axial, coronal, sagittal and lightbox. Uses native planes and nearest-neighbour sampling. Orientation follows available transforms. Arrows move the focused slice cursor. |
| `setDisplay({ colorMap: "hot", cursor: true, window: [0, 500] })` | Gray, hot and a piecewise Viridis approximation apply to slices and 3D. With no explicit or source window, slices use the visible range and 3D uses the full frame range. |
| `setDisplay({ layout: "lightbox", lightbox: { plane: "axial", first: 0, step: 2, count: 12 } })` | Up to 24 tiles in display order. Use `sliceCounts` for dimensions. A tile click selects its voxel. |
| `await setFrame(3)`, `play(5)`, `pause()` | Frames start at zero. Playback stops at the end. Playing again requests frame zero on the first clock tick. Hidden documents pause. |
| `play(5, "every-frame")` | Draw each frame in order. The default `"elapsed"` mode can skip missed frames. |
| `await sampleSeries({ maxSamples: 512, signal })` | Returns original frame indices and values. The default cap is 4096. A new probe, cursor change, image replacement or disposal cancels the pending trace, including any scheduled sampling timer. |
| `await setVolume("only", { camera: { yaw: 35, pitch: 25, zoom: 1 } })` | Modes are off, only and alongside. Returns whether 3D is active. Unsupported images and graphics failures revert to slices. |
| `await exportPNG(1024)` | Returns a PNG Blob of slice tiles with labels and visible crosshairs. The maximum edge is 2048 pixels. Requires visible slices. Pixels can contain identifying content. |
| `await exportPNG({ panels: "visible", caption: ["Frame 4"] })` | Capture all displayed panels together, including a linked or standalone volume. The caption is optional. |
| `capture(ref)`, `await restore(ref, state)` | Provide an opaque `{ id, revision }`. Version 1 JSON includes the measurement, display, Lightbox and optional camera and cutaway. Restore validates source and geometry first. The host verifies access to that revision. |
| `captureFinding(ref, note?)`, `await restoreFinding(ref, input, { signal })` | Record and verify a finite base voxel value. See [portable findings](#portable-findings). |
| `await reset()` | Stops playback, removes the overlay, releases 3D, restores mount defaults and selects the centre on frame zero. |

Press the primary mouse button in a slice to select a voxel immediately.
Drag within that slice to move the linked crosshairs. Moving outside the
image keeps the last valid voxel. Touch taps select on release so a swipe
can still scroll the page. Focus a slice to step with the arrow keys.

Slice pixels, overlay samples and pointer picks resolve an exact half-voxel
tie toward the higher **stored** index, including on reversed axes. On load
or reset, a carried Lightbox starting slice beyond the new stack returns to
zero. Explicitly requesting an out-of-range Lightbox still fails.

If a frame or cursor change fails while sampling a slice, the viewer
restores the previous measurement and pixels. If those samples are also
unreadable, it clears the image and emits a load error. The mount can
then load a new image.

If a slice canvas reports context loss, edits that need the missing
panel reject. Keep the previous selection and retry after the last
panel has recovered. A layout change can remove an unavailable panel.
Until the grid repaints, slice input is ignored and PNG export of the
grid rejects. If a linked 3D pick needs a missing slice, the viewer
keeps the selection and announces that the pick can be retried.
A failed playback step pauses playback.

If WebGL cannot draw a frame or read a pick, the viewer emits a
`volume` error and returns to the current slices. A failed pick leaves
the selection unchanged. When the redraw for a visible-panel PNG fails,
the export rejects. Retry the export on the slices or re-enable 3D.
When leaving 3D-only mode with `setVolume("off")`, a slice read failure
rejects the request and keeps the working 3D view. If the graphics device
and slice redraw both fail, the viewer clears the image, emits a `load`
error and refuses export until you load a scan again.

3D uses a single float32 texture and nearest-neighbour samples. Colour is
applied per sample. Opacity and picking depend on intensity, so a new map
preserves the quantitative measurement and ray selection. The frame limit
is 128 MiB and each dimension must fit both 2048
and the device limit. Drag to rotate, scroll to zoom and click to select.
Keyboard and pointer picks use the same ray. A cutaway removes one octant
relative to the selection. Positive components mean right, anterior and
superior. The default `cutawaySpace: "worldMM"` keeps the planes perpendicular
to world RAS axes. Use `cutawaySpace: "rasVoxel"` to follow the three native
slice planes on oblique or sheared images. This requires an unambiguous RAS
voxel orientation. Samples on a cut plane stay visible. Set `cutaway: null`
for the full volume or use `faceOctant` from `@brainbrowser/viewer/volume3d`
to orient the camera. Earlier viewer previews reject sessions with native cuts.
Quantitative readouts use the CPU sampler. The GPU view is experimental.

### Portable findings

A [version 1 finding](https://github.com/dlq/brainbrowser/blob/bf16f1b5b5ad79597aa200d6b70195a6d39333cd/docs/guides/review.md#version-1-contract) can travel
between viewers and headless consumers. Use a trusted, independently authorized
revision for the loaded image. Never take that revision from the imported file.

```js
const ref = { id: "phantom-reflected", revision: "v1" };
const json = JSON.stringify(viewer.captureFinding(ref, "Check this point"));
// On a second viewer loaded with the same scan, after limiting the input size
const verified = await otherViewer.restoreFinding(ref, JSON.parse(json), { signal });
noteElement.textContent = verified.note;
```

Wait for a complete image and a settled selection before capturing.
Restore checks the reference and grid before requesting pages and verifies
the sample before drawing it. It pauses playback. If the value has changed,
the prior selection stays visible. Cancellation during verification or
drawing also preserves the previous view. A newer edit takes precedence.
Handle `AbortError` and discard earlier notes when the selection changes.
The viewer neither displays the note nor includes it in selection events.

A finding preserves the selected plane (including the plane used in Lightbox),
convention, zoom and window. It reopens with a crosshair and grayscale slices.
Use `capture` and `restore` for full sessions including overlays, colour maps
and 3D. Use a [paired record](https://github.com/dlq/brainbrowser/blob/bf16f1b5b5ad79597aa200d6b70195a6d39333cd/docs/guides/review.md#save-and-verify-the-pair)
to preserve a comparison. Verification checks the measurement. The host remains
responsible for authenticating the author and protecting the record.

### Choose a playback mode

Use `viewer.play(5)` to follow elapsed time. If loading a frame takes
600 ms, the clock can skip ahead to catch up. For sequential review,
use `viewer.play(5, "every-frame")` or select **Every frame** in the
standalone demo. The viewer waits at least 200 ms after drawing each
frame before requesting the next one. Slow reads extend the review.
Both modes stop on a failed read. Changing speed or mode starts from
the current selection and keeps a pending manual seek.

The rate accepts positive values up to 120 fps and defaults to 5.
Each selection identifies a completed draw. Browser compositing and
the physical display can still miss an update. Use `await setFrame(i)`
to control each step yourself. Playback mode is a per-call preference
and stays outside saved sessions and findings.

### Keep a Play button in sync

Read `playing` for the current state. Subscribe to `playback` for changes,
including the end of the series, a failed read or a hidden document. Each
event carries the current load ID and a boolean. Notifications run in a
microtask so replacing a clock or changing speed avoids a spurious Pause.
Hidden documents ignore Play. Once visible, the host can offer Play again.

```ts
function attachPlayback(viewer: Viewer, button: HTMLButtonElement) {
  const update = () => { button.textContent = viewer.playing ? "Pause" : "Play"; };
  const toggle = () => viewer.playing ? viewer.pause() : viewer.play(5);
  update();
  const off = viewer.on("playback", update);
  button.addEventListener("click", toggle);
  return () => { off(); button.removeEventListener("click", toggle); };
}
```

Attach the control to a loaded series with multiple frames. Disable it
during replacement and remove the host handler on unmount. Keep the same
button focused across label changes. Frame values come from `selection`.

If a custom clock fails while starting playback, `play()` throws and the
failed run stops. Catch the exception at the button handler. A clock
failure after a queued seek or during playback stops that run and emits
an `error` event with stage `playback`. Subscribe before starting. Use
`playing` to refresh the control, keep the last drawn frame available
when possible and give the user a way to retry. Avoid displaying a raw
exception or logging source URLs.

### Pausing a paged series

`pause()` stops the clock and aborts its pending read. A manual seek
continues. Play requested during that seek waits for the selected frame
before starting the clock. A failed seek cancels the queued Play.
While a replacement is loading, the selection describes the
last displayed frame. With a tight cache, the viewer may have to reload
evicted pages of that frame after a pause or failed seek. Pending cursor
changes wait for a complete frame. While a cursor change is queued,
`sampleSeries()` rejects with `AbortError`. Sample the settled point from
its next selection event. A frame request interrupts a pending scalar
read so a stalled trace cannot block navigation or frame recovery. If
the point stays the same, the trace resumes at the interrupted sample
after the seek settles. The host reader must support repeating a range
from the same snapshot. Wait for navigation to settle before capturing
a session or PNG. If restoring missing pages fails, the viewer
clears the image and emits a load error. A new load or disposal cancels
recovery.

If a read has evicted part of the displayed frame, `setVolume()` keeps
the current mode and returns whether 3D is still active. Rotating, resizing
and aiming preserve the displayed measurement. A keyboard pick indicates
that the frame is pending. The selection updates once it loads. Check
`viewer.volumeMode` and retry after navigation settles. Losing the GPU
context in 3D-only mode during this interval shows a waiting message.
Once a complete frame is available, focus returns to its slice unless
the user moved elsewhere.

### Registered slice overlays

Show one segmentation or scalar image over a loaded volume. The host
resolves the files and confirms their spatial relationship. Both grids
need physical transforms in millimetres. Matching dimensions alone
cannot establish alignment. A label of zero remains measurable.

```ts
import { readScalarImage, type OverlaySource, type Viewer } from "@brainbrowser/viewer";

async function showMask(viewer: Viewer, file: File, signal: AbortSignal) {
  // This example assumes a NIfTI label map in the anatomy's world space.
  const image = await readScalarImage(file, { signal, maxBytes: 64 * 1024 ** 2 });
  const mask: OverlaySource = {
    image, source: { id: "mask", revision: "r2" }, registration: "same-world"
  };
  viewer.setOverlay({
    ...mask, frame: 0, opacity: 0.8, volume: "tint",
    style: { kind: "boundaries", color: [255, 120, 60] }
  });
  const anatomy = { id: "reference", revision: "r1" };
  const state = viewer.capture(anatomy);
  viewer.setOverlay(null);
  await viewer.restore(anatomy, state, mask);
}
```

- `readScalarImage` uses the viewer's sequential loader without mounting
  a viewport. Local NIfTI and gzip are detected as for `load`. Specify
  `format: "mgh"` for MGH or MGZ. A fetch body needs explicit gzip mode
  when the browser still delivers compressed bytes. Apply separate
  decoded and compressed limits per image. Paged overlays are unsupported.
- The base is A and the overlay is B. A registration can also be an
  `{ aToB }` world affine or a directed displacement field with an opaque
  revision. Create fields using this viewer's `/geometry` entry.
- Use `kind: "labels"` to fill nonzero labels or `"boundaries"` to mark
  their inner edges on the displayed raster. Label samples must be
  nonnegative integers. Both modes use nearest-neighbour sampling.
  An alternative scalar style is
  `{ kind: "scalar", colorMap: "hot", window: [0, 100], interpolation: "linear" }`.
  Scalar interpolation can also be `"nearest"`. Unsupported samples leave
  the underlying slice visible. Missing and padded base samples stay unpainted.
- Each displayed cell samples B at the selected base voxel centre. A fixed
  zero-based frame stays independent of playback. Use `frame: "linked"`
  only when both series have matching frame counts and correspondence.
  Read `selection.value` and `selection.overlay?.value` separately. The
  overlay appears in slice PNGs and Lightbox. `sampleSeries` always
  samples the base image.
- Keep the borrowed overlay immutable and readable until removal, reset,
  replacement or disposal. Use opaque IDs and revision tokens. A saved
  session records the geometry, mapping or field reference, display settings
  and selected value. The host must authorize and supply the same overlay
  or leave it attached. Changed references, polarity, geometry and values at
  the selected point fail verification. A point check cannot prove the
  rest of a file is unchanged. Dev.7 rejects overlays and dev.8 rejects
  the additional 3D setting.

### Tinting a volume

Omit `volume` to keep the layer on the slices. Set `volume: "tint"` to
mix the registered colour into the emitting samples of a WebGL2 volume.
The base alone determines opacity, occlusion and picking. Opaque tissue
can hide deeper labels. Use a cutaway to inspect them. Both label styles
tint nonzero tissue throughout the volume. Outline is a slice setting.
Scalar overlays use their own window, palette and polarity. Include the
3D panel in a PNG with `exportPNG({ panels: "visible" })`.

The first 3D draw samples the complete registered layer synchronously.
Allow one extra texture, 16 MiB for labels or 64 MiB for scalars at 256³.
Each volume view reuses one CPU upload buffer of at most 4 MiB across the
base image, overlay and subsequent frames. Source arrays, GPU textures and
browser or driver allocations are separate. The renderer
reuses the texture on camera and cutaway changes. An unchanged same-world
label mask also survives colour and opacity edits. A linked frame change
requires new samples. If an upload fails, the viewer reports a volume
error and returns to slices.

### Saving a view

The numeric argument and default `exportPNG()` keep the slice-only layout.
Use `panels: "visible"` for the current view. Three planes and a volume form
a 2 × 2 grid. The last panel keeps its aspect ratio. A standalone volume
keeps its own dimensions up to the chosen bound. The viewer copies all
pixels before returning the promise, so a later seek cannot change the file.
If the graphics context is lost during the copy, export rejects. Wait for
the fallback to finish before exporting the remaining slices.
If a browser clears a slice bitmap without reporting a lost context,
export rejects when it detects the missing margin. Repaint the current
view with `viewer.setDisplay({})`, check the panels and retry.

```ts
const image = await viewer.exportPNG({
  panels: "visible", maxSize: 1024, caption: ["Registered comparison", "Frame 4"]
});
```

The maximum edge includes the optional footer. Supply at most two lines
of up to 256 characters each. Each line is clipped to its own text box.
Captioned images need room for the footer and more than 16 pixels of
width. The viewer never adds filenames, identifiers, notes or host
controls automatically.
Check both pixels and any caption before sharing a file. The demo's
**Save PNG** includes display settings, frame and stored indices.

## Optional surface adapter

Pass a host-supplied Three.js module and the original indexed triangle
or line buffers to the separate surface entry. The adapter is tested with r187.
It does not import Three.js or create a renderer.

```js
import * as THREE from "three";
import { createSurface, createLineSegments } from "@brainbrowser/viewer/surface";

const surface = createSurface(THREE, { vertices, indices });
scene.add(surface.object);
surface.setScalars(values, value => [Math.min(1, Math.abs(value)), 0.4, 0.6]);
surface.setWireframe(true, true);
const hit = surface.pick(raycaster.intersectObject(surface.object, true));
if (hit) showOriginalVertex(hit.index, hit.point, hit.scalar);
// When removing this shape
surface.dispose();
```

Wavefront OBJ can give a shared vertex different normals on adjacent
faces. When the worker returns a shape with `cornerNormals`, pass that
attribute with its `indices`. It contains three finite Float32 components
per triangle corner in index order and takes precedence over vertex normals.
The adapter expands those triangles for drawing. Scalar values, annotations
and picks continue to use original vertex IDs.

For MNI OBJ lines, pass one shape's endpoint pairs directly from the
worker. The pairs `[2, 0, 0, 1, 3, 4]` join vertices 2, 0 and 1 along
one path and draw a separate segment between 3 and 4.

```js
const lines = createLineSegments(THREE, {
  vertices: model.vertices, indices: model.shapes[0].indices, colors: model.colors, cornerColors: model.shapes[0].color
});
scene.add(lines.object);
raycaster.params.Line.threshold = 1; // World units
const selected = lines.pick(raycaster.intersectObject(lines.object, true));
if (selected?.segment) showEndpoints(selected.segment, selected.index);
lines.dispose();
```

Use immutable Float32 XYZ triples and Uint16, Uint32 or nonnegative Int32
indices. Use 32-bit indices when referring to vertex 65535. Surfaces
accept optional Float32 normal triples or compute them from the triangles.
When an MNI OBJ line worker supplies a shape-local colour palette, pass it as
`cornerColors`: one RGBA tuple per endpoint in index order. Only render
attributes expand; original vertex IDs, scalar values and picks are unchanged.
Both adapters accept one linear Float32 RGBA colour or one per vertex in
the range 0–1. Scalar updates replace RGB and keep the supplied alpha.

Picks return the nearest original vertex in local coordinates. A line hit
also includes its two original IDs in `segment`. The optional second
argument to `pick` sets a threshold for the shape's `setOpacity` value
(0–1, threshold 0.25 by default). Line width follows the renderer's
native line support. The host owns the renderer, scene, lights, camera,
transforms and marker geometry and materials. `annotate(index, marker)`
returns a detach function. A hit on a visible child of a grouped marker
selects its anchor vertex. Hidden or detached markers are ignored.
This includes hits on a marker material with `visible` set to `false`.
Each adapter releases its own geometry and
materials on disposal, including the wireframe for triangles. Retaining a
disposed handle or detach callback is safe. It no longer keeps the vertex,
index, normal or colour arrays or the detached marker alive. A second model
can keep using the same inputs. The host releases its marker resources
after all consumers have finished with them.

Custom Three.js adapters must support `BufferGeometry.setIndex(null)` and
`deleteAttribute(name)`. Three.js r187 provides both. The viewer first
dispatches geometry disposal so the renderer can free its GL buffers,
then removes its attribute references.

Bounding volumes and transparency use only the vertices referenced
by each indexed shape. Other shapes can share the same file-wide
position and RGBA arrays without affecting its depth order.

### Whole and split surface views

Use `createSurfaceModel` for the six classic camera-facing presets. Supply
`{ whole: { vertices, indices } }` or identify both hemispheres explicitly.
Each can use independent buffers or index the same file-wide array.

```js
import { createSurfaceModel } from "@brainbrowser/viewer/surface";

const model = createSurfaceModel(THREE, {
  left: { vertices, indices: leftIndices },
  right: { vertices, indices: rightIndices }
});
scene.add(model.object);
model.setView("medial");
model.separateHalves(5);
model.shape("right").setOpacity(0.6);
scene.updateMatrixWorld(true);
const hit = model.pick(raycaster.intersectObject(model.object, true));
if (hit) showVertex(hit.part, hit.index, hit.point, hit.scalar);
// On teardown, release both meshes and detach any host markers.
model.dispose();
```

`setView` accepts `superior` (reset), `inferior`, `anterior`, `posterior`,
`medial` and `lateral`. Each call resets shape opacity and separation.
Medial and lateral split views rotate each half about its indexed bounds
centre and move it outward by 100 file units, as in the classic viewer.
`separateHalves(delta)` adds a signed offset per half before model rotation.
The host owns the camera and controls. Start with the camera on positive Z
looking at the origin, with positive Y up. To rotate around an off-origin
model centre, use `model.setView("inferior", model.center)` and aim the
camera at the same point. These are display transforms in file coordinates.
The host must establish anatomical axes and registration separately.

`model.shape(part)` returns the named mesh handle or null. Use the handle
for visibility, wireframe, scalars and markers. With shared vertex buffers,
supply one scalar per original vertex. Only vertices indexed by that part
can be queried or annotated through its handle. `model.pick` takes depth-sorted
intersections across the model and returns the closest qualifying part and
original vertex. Keep these results in file coordinates when linking slices.

Use `@brainbrowser/viewer/geometry` for measurement, sampling and review
functions without importing a second copy of the core. The separate
`@brainbrowser/geometry` package suits headless clients. These package
names and versions are provisional.

## Source and license

This package includes the TypeScript sources and compiler configuration
in `dist/source/`. See `LICENSE` for AGPL-3.0-or-later
and `NOTICE.txt` for credits, dated changes and instructions for rebuilding
from the exact source revision in the private evaluation inventory.
