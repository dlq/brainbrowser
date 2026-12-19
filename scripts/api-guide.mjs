// SPDX-License-Identifier: AGPL-3.0-or-later
// User tasks and examples complement signatures extracted from the installed types.
// Keep examples in JavaScript so the same code works in a browser module.
export const viewer = {
  createViewer: {
    text: "Mount linked slice canvases in an HTMLElement. The host supplies sizing, file selection, buttons and storage. Pass display settings or choose a centre in stored or RAS voxel space with ViewerOptions.",
    returns: "An independent Viewer. Load another scan on the same mount or call dispose when removing it.",
    errors: "Requires a document with a window. Invalid display settings or centre space throw before mounting.",
    example: `import { createViewer } from "@brainbrowser/viewer";
import { createScalarImage } from "@brainbrowser/viewer/geometry";

const host = document.createElement("div");
document.body.append(host);
const viewer = createViewer(host);
const image = createScalarImage({
  dimensions: [6, 4, 3],
  affineMM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]],
  read: index => index
});
await viewer.load(image);
console.log(viewer.selection.value); // 39 at voxel [3, 2, 1]
// Call viewer.dispose() when the host closes.`
  },
  readScalarImage: {
    text: "Decode a complete image for measurements or an overlay without a viewer. Supply bytes, a File, a stream or a reader. Choose the mgh format for MGH and MGZ. Local gzip is detected by its signature.",
    returns: "A promise for a ScalarImage. An MGH image also exposes its surface-to-world transform.",
    errors: "The promise rejects for cancellation, unsupported input or an exceeded byte limit.",
    example: `import { readScalarImage } from "@brainbrowser/viewer";

async function firstVoxel(file) {
  const image = await readScalarImage(file);
  return image.sample({ space: "storedVoxel", xyz: [0, 0, 0] });
}`
  },
  createIndexedGzipReader: {
    text: "Use an index of independent gzip members and a compressed range reader from the same immutable revision. The returned reader accepts uncompressed byte offsets.",
    errors: "Invalid indexes fail immediately. Corruption or excessive member sizes reject reads."
  },
  defaultSliceDisplay: "Initial slice settings. Pass just the fields you want to change to setDisplay.",
  normalizeSliceDisplay: "Combine overrides with slice defaults and reject invalid settings before painting.",
  createSliceView: "Mount the low-level slice canvas grid. The host must draw each update and dispose the view.",
  createVolumeView: "Mount a WebGL2 volume canvas directly. Provide callbacks for selection, camera changes and failures. Dispose the view to release its graphics resources.",
  defaultVolumeDisplay: "Starting settings for the volume renderer, including the camera and cutaway.",
  faceOctant: "Return a camera facing the centre from the given anatomical octant. Each axis is −1 or 1.",
  createSurface: "Build a surface handle from indexed geometry with the host’s Three.js engine. Dispose the handle when the mesh leaves the scene.",
  createSurfaceModel: "Group indexed shapes into a model for whole or split surface views. The host owns the scene and camera.",
  createLineSegments: "Create line geometry for separate pairs of vertices using the host’s Three.js engine."
};

export const methods = {
  load: {
    text: "Replace the image. Pass a File, bytes, decoded image, stream or range reader. The default is sequential NIfTI. Use paged mode for an uncompressed, seekable NIfTI source. Keep borrowed bytes immutable.",
    returns: "A promise for the ready Selection. A preview event may arrive first. The supplied signal controls the lifetime of this image.",
    errors: "A newer load or disposal can cancel the request with AbortError. Handle rejection even when listening for errors. Failed replacement clears the previous image.",
    example: `// file comes from a local file input.
const request = new AbortController();
const point = await viewer.load(file, { signal: request.signal });
console.log(point.storedVoxel, point.value);`
  },
  on: {
    text: "Subscribe to one event by name. ViewerEvents lists the payloads. Listen for selection to update host readouts and playback to synchronize a Play button.",
    returns: "An unsubscribe function. Disposal also disconnects listeners.",
    errors: "Listen for error to distinguish load, playback and volume failures. Keep private source details out of error messages.",
    example: `const off = viewer.on("selection", point => {
  console.log(point.frame, point.value ?? "unavailable");
});
// Call off() to stop listening.`
  },
  setPosition: {
    text: "Move the crosshair to the nearest stored voxel. Supply a space and a three-number coordinate. A half-voxel tie selects the higher stored index. Read the selection event for the committed position.",
    errors: "Throws for an unavailable coordinate system or a point outside the image.",
    example: `viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 0] });`
  },
  setDisplay: {
    text: "Change just the requested slice settings. Choose three, axial, sagittal, coronal or lightbox. A display convention changes presentation while the underlying voxel stays fixed.",
    errors: "Invalid windows, layouts and out-of-range Lightbox starts throw.",
    example: `viewer.setDisplay({
  layout: "axial", convention: "radiological", zoom: 2
});`
  },
  setFrame: {
    text: "Seek to a zero-based frame while retaining the selected position. Await each call to visit every frame.",
    returns: "A promise that settles after the update. Read viewer.selection for the displayed frame.",
    errors: "A seek can reject for an invalid index, a superseding request or a failed read. On failure use the published frame to restore host controls.",
    example: `await viewer.setFrame(0);`
  },
  sampleSeries: {
    text: "Read the selected voxel over time without moving the cursor. Set maxSamples to a positive integer. The default limit is 4096.",
    returns: "A promise for samples with their original frame indices. Missing values are null.",
    errors: "A new probe, cursor movement, replacement or disposal can cancel the pending trace.",
    example: `const samples = await viewer.sampleSeries({ maxSamples: 512 });`
  },
  play: {
    text: "Play at 5 frames per second by default. Elapsed playback can skip late frames. Every-frame playback draws each in sequence. A hidden document or a failed read pauses playback.",
    errors: "Use a positive rate up to 120 frames per second. Load an image before starting.",
    example: `viewer.play(5, "every-frame");`
  },
  pause: "Stop playback and retain the current view. A manual seek is independent of playback.",
  setOverlay: {
    text: "Borrow a registered segmentation or scalar layer. Confirm both images share world coordinates or supply a registration. A null input removes the layer.",
    errors: "Wait for a complete image and a resident frame. Missing physical transforms or incompatible layer settings throw.",
    example: `// Only use same-world after confirming alignment in RAS millimetres.
viewer.setOverlay({
  image: mask, source: { id: "labels", revision: "r1" },
  registration: "same-world", frame: 0, opacity: 0.8,
  style: { kind: "boundaries", color: [255, 120, 60] }
});`
  },
  setVolume: {
    text: "Request an optional WebGL2 volume alongside the slices, on its own with only, or turn it off. A cutaway follows the crosshair.",
    returns: "A promise for whether 3D is active. Check its boolean result before enabling host camera controls.",
    errors: "Graphics failures can emit a volume error and fall back to slices. A failed redraw can reject the request.",
    example: `const active = await viewer.setVolume("alongside", {
  cutaway: [1, -1, 1]
});`
  },
  exportPNG: {
    text: "Capture the slice grid by default or include every visible panel. An optional caption accepts up to two lines. Review pixels and captions before sharing.",
    returns: "A promise for a PNG Blob. Host controls are omitted.",
    errors: "Wait for a complete displayed frame and working canvases. If a canvas loses its context, let it recover and redraw before retrying.",
    example: `const png = await viewer.exportPNG({ panels: "visible", maxSize: 1024 });`
  },
  capture: {
    text: "Serialize the current view against a SourceRef. Use an opaque ID and a revision that changes when the underlying scan changes.",
    returns: "A SessionState for restore. The host supplies access to the original images separately.",
    errors: "Wait for the completed image before capturing a session.",
    example: `const ref = { id: "example", revision: "r1" };
const state = viewer.capture(ref);
await viewer.restore(ref, state);`
  },
  restore: {
    text: "Apply a saved session after loading its source revision. Supply the overlay binding if the session refers to a layer.",
    returns: "A promise for the restored Selection.",
    errors: "Rejects incompatible sources, grids and malformed state. A newer operation can supersede the restore."
  },
  captureFinding: {
    text: "Record the measured base voxel, frame and slice settings with an optional note. Treat saved findings as sensitive data.",
    returns: "A Finding that another host can verify against the same revision.",
    errors: "Requires a complete image and a finite sample.",
    example: `const ref = { id: "example", revision: "r1" };
const finding = viewer.captureFinding(ref, "Check this point");
await viewer.restoreFinding(ref, finding);`
  },
  restoreFinding: {
    text: "Reopen a finding after verifying its source, grid and sampled value. Pass an optional abort signal for a paged read.",
    returns: "A promise for the verified Finding.",
    errors: "Rejects a changed value, mismatched source or invalid record. Ignore superseded requests."
  },
  reset: "Return to frame zero and the configured centre. Await the reset before reading the new selection. This stops playback, clears the overlay and releases 3D.",
  dispose: "Call on unmount, including after a failed load. Cancels work, removes the viewer’s child element and releases resources. Repeated calls are safe. Create a fresh viewer to mount again.",
  selection: "Last published Selection or null. A missing sample is null, while zero is a valid value. Provisional selections belong to a preview.",
  image: "Read-only access to resident data. Acquire it again after preview promotion or replacement. Missing pages can yield a null sample.",
  timing: "Regular frame spacing and offset in seconds when available, otherwise null.",
  sliceCounts: "Plane dimensions in display order, using storage order when orientation is unavailable.",
  display: "Current slice layout and presentation settings. Use setDisplay to edit them.",
  volumeMode: "Current 3D mode after any fallback.",
  playing: "Whether playback is active. Subscribe to playback for transitions.",
  disposed: "True after the mount has been released."
};

export const geometry = {
  createVoxelGeometry: {
    text: "Map positions between zero-based storage indices, oriented RAS indices and physical coordinates. Supply three positive dimensions in storage order. An affine maps stored positions to world points in the declared units.",
    returns: "A VoxelGeometry. Call locate with a Position and use nearestStoredVoxel for sampling. Exact half-voxel ties resolve towards the higher stored index.",
    errors: "Invalid dimensions throw. Inspect diagnostics when orientation or units are missing. Unavailable output spaces are null and requesting one as the input throws.",
    example: `import { createVoxelGeometry } from "@brainbrowser/geometry";

const grid = createVoxelGeometry([32, 40, 24], {
  affine: [[0, -2.5, 0, -32], [2, 0, 0, -50], [0, 0, 3, -36]],
  units: "mm"
});
const point = grid.locate({ space: "rasVoxel", xyz: [9, 17, 8] });
console.log(point.storedVoxel); // [17, 30, 8]
console.log(point.worldMM);     // [-107, -16, -12]`
  },
  validateAffine: "Check the matrix shape, finite values, affine form and numerical invertibility. Inspect valid before using the matrix or its inverse. A failed check returns a reason.",
  toMillimeters: "Scale an affine into millimetres and check its inverse. A missing matrix or unknown unit returns null.",
  selectNiftiAffine: {
    text: "Pass the coded sform and qform and the NIfTI xyztUnits field. Auto selection prefers a valid sform, then a valid qform. An explicit preference chooses that form only.",
    returns: "A NiftiTransform with diagnostics, the selected form and transforms in millimetres when available. Check conflicts before linking images.",
    errors: "A missing usable transform leaves physical mapping unavailable. Do not assume an identity transform."
  },
  createScalarImage: {
    text: "Adapt an existing decoder to a ScalarImage. Supply dimensions, a stored-to-world affine in RAS millimetres and a synchronous reader. Keep the backing data available for the image lifetime.",
    returns: "An image with locate and sample. The reader receives the flat index i + nx × (j + ny × (k + nz × frame)). Return null for unavailable samples.",
    errors: "Invalid dimensions, frame counts or transforms throw.",
    example: `import { createScalarImage, measureVoxel } from "@brainbrowser/geometry";

const image = createScalarImage({
  dimensions: [6, 4, 3], frames: 2,
  affineMM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]],
  read: index => index
});
const position = { space: "storedVoxel", xyz: [3, 2, 1] };
const report = measureVoxel(image, position, [0, 1]);
console.log(report.samples.map(s => s.value)); // [39, 111]`
  },
  decodeNifti: {
    text: "Read a complete, uncompressed, single-file scalar NIfTI-1 or NIfTI-2 byte array. Keep the borrowed buffer unchanged.",
    returns: "A NiftiGeometry. Read image.sample(position, frame) for a scalar or inspect image.transform for spatial diagnostics.",
    errors: "Invalid headers, unsupported datatypes, incorrect byte lengths and compressed input throw. For gzip streams use loadGzipNifti.",
    example: `import { decodeNifti } from "@brainbrowser/geometry";

function firstVoxel(bytes) {
  const image = decodeNifti(bytes);
  return image.sample({ space: "storedVoxel", xyz: [0, 0, 0] }, 0);
}`
  },
  niftiHeaderSize: "Read at least four uncompressed bytes to determine the required single-file prefix length. Rejects an unknown or truncated header.",
  parseNiftiHeader: "Supply the uncompressed prefix and exact full file size. Returns header and payload metadata. Invalid or trailing bytes in the declared extent cause an error.",
  createNiftiSampler: "Bind a validated NIfTI header to a voxel-aligned byte range. The returned function reads a scaled value by flat index within that range.",
  createNiftiGeometry: "Borrow a decoded classic NIfTI volume for coordinate mapping and sampling without moving its viewer cursor.",
  createClassicImage: "Adapt a decoded scalar MINC or DICOM volume after confirming its spatial units are millimetres. Stored indices follow the classic header order.",
  decodeMgh: "Read uncompressed big-endian MGH v1 bytes. A valid explicit scanner transform is required. Use the returned surfaceToWorld to register a matching reconstruction.",
  measureVoxel: {
    text: "Pass a ScalarImage, Position and a non-empty list of zero-based frames. Measurements refer to the nearest stored voxel centre.",
    returns: "A MeasurementReport with the stored and world location, diagnostics and original frame indices. Missing samples are null.",
    errors: "A position outside the image, an empty frame list or out-of-range frames throw."
  },
  openNiftiSeries: {
    text: "Open a repeatable uncompressed source for paged reads. The host supplies a RangeReader tied to one immutable revision. Budget for the cache and the largest range together.",
    returns: "A promise for a NiftiSeries. Read a voxel directly or load a slice or frame before sampling it. Dispose the series to release its cache.",
    errors: "Short reads, cancellation and insufficient budgets reject requests. Abort the signal to stop underlying I/O.",
    example: `import { openNiftiSeries } from "@brainbrowser/geometry";

async function readFirst(reader, signal) {
  const series = await openNiftiSeries(reader, {
    signal, maxBytes: 32 * 1024 ** 2, chunkBytes: 256 * 1024
  });
  try {
    return await series.readVoxel({ space: "storedVoxel", xyz: [0, 0, 0] }, 0);
  } finally {
    series.dispose();
  }
}`
  },
  loadProgressiveNifti: "Read from a range source in sequence. Limit the first-frame preview with maxPreviewBytes. Await completion before measuring the whole series.",
  loadNiftiStream: "Consume a forward-only async sequence of uncompressed byte chunks. The promise resolves after the file end has been verified.",
  loadGzipNifti: "Supply compressed chunks and the host’s decompressor. Bound compressed and decoded bytes separately. A corrupt stream invalidates any earlier preview.",
  createSnapshotReader: "Wrap a host range request with a fixed size and strong ETag. This reader rejects inconsistent HTTP responses to prevent mixing revisions.",
  registeredPosition: "Apply a checked registration in world millimetres while retaining the projection context for sampling. Inspect the reason string if mapping fails.",
  displacement: "Sample the displacement field at a physical point. Missing support yields null.",
  displacedPoint: "Apply a displacement vector to a physical point. Missing or nonfinite results yield null.",
  plainText: "Validate a note of up to 2048 UTF-16 code units. Render the result as text to avoid interpreting markup.",
  sourceRef: "Validate the opaque source ID and revision tokens. Return a frozen copy or throw for malformed input.",
  diffusionTable: "Validate diffusion data and arrange the output by frame index.",
  createComparison: {
    text: "Connect two images with an explicit registration. Use same-world only after checking alignment. Supply commonUnits only for comparable scalar intensities.",
    returns: "A Comparison. Call probe with a source side, position and frame for each image. A signed difference is B minus A.",
    errors: "Check reason and differenceReason on the result. A missing value can prevent subtraction even when the spatial link succeeds."
  },
  createGridSampler: "Create a reusable sampler for registered target positions. Missing samples and locations outside the mapped extent return null.",
  reslice: "Sample a plane with an explicit registration and interpolation rule. Use nearest-neighbour sampling for categorical labels.",
  captureViewerState: "Record a source revision, selected voxel centre, frame and display settings without copying image data.",
  restoreViewerState: "Validate saved state against the source and grid before applying it to host controls. Mismatches throw.",
  captureFinding: "Attach a finite base measurement and optional note to a source-bound state. Store the result under the host’s privacy policy.",
  verifyFinding: "Check a saved source, grid and sample against the supplied image. A mismatched measurement throws.",
  verifyPairedFinding: "Validate both revisions and their registered measurements before reopening a paired finding.",
  createSurfaceLink: "Link a mesh and volume through a known registration. Use the distance limit to exclude distant surface matches.",
  createSurfaceReview: "Prepare a registered mesh and volume for recording and verifying surface findings.",
  temporalEnvelope: "Summarize samples in a bounded number of bins. The extrema retain their original frame indices. Ties keep the earliest frame."
};
