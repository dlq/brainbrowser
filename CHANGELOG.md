# BrainBrowser fork changelog

## Unreleased development preview

The [fork roadmap](PLANS.md) records outstanding checks. There is no new
upstream release. The classic directory still uses the historical 2.5.6
name. Pin a Git revision and [candidate hashes](docs/guides/candidate-inventory.md)
when comparing builds. Keep related scripts and workers together.

### Contributors

- Added a loopback npm rehearsal and [release report](docs/guides/candidate-inventory.md#collect-the-release-report).
  CI verifies the installed viewer against NiBabel and checks source rebuilds
  and the frozen dev.53 kit separately from the current checkout.

- Start on the fork's `dev` branch. The [first contribution guide](CONTRIBUTING.md)
  covers setup diagnostics, live reload, formatting and focused test runs.

### Consumers

- Private viewer dev.64 restores the pre-refactor validation order for
  pending display edits, including reentrant host getters.

- Private viewer dev.63 clarifies internal lifecycle names and the
  contributor code-path map. Geometry remains dev.39.

- Private viewer dev.62 and geometry dev.39 share cancellation and late
  input cleanup without changing public interfaces or decoding.

- Private viewer dev.61 and geometry dev.38 share strict record-field
  validation without changing record schemas or diagnostics.

- Private viewer dev.60 isolates surface input validation from host renderer
  allocation. Surface picking, rendering and resource ownership are unchanged.

- Private viewer dev.59 on the simplification branch extracts finding and
  display preparation without changing session records or public APIs. Frozen
  dev.53 and the human reviews remain unchanged.

- Private preview dev.58 addresses initial CodeQL findings in the private
  build workflow, classic GIFTI worker and bilingual documentation tooling.
  The frozen dev.53 evaluation and human approvals remain unchanged.

- Combined private preview dev.57 integrates the localization and compatibility
  branches. Both remain independently reviewable; the frozen evaluation is unchanged.

- Compatibility preview dev.56 restores bounded gzip decoding for classic
  binary URL loads and supports differing colours at shared MNI OBJ line
  endpoints without changing vertex IDs. Geometry remains dev.37.
  See the [upstream audit](docs/audit.md#upstream-dev-divergence-audit).
  The frozen dev.53 candidate remains unchanged.

- In private viewer dev.55, distinguish the French spoken frame index from
  the one-based playback number. Reconcile bilingual guides and regression
  checks with the dev.54 localization preview. Human approvals remain open.

- In private viewer dev.54, [change languages](src/viewer/README.md#change-the-viewer-language)
  without reopening a scan. Canadian English is the default. Import Canadian
  French on demand or supply your own translations. Format measurements,
  elapsed acquisition time and time-zone-specific dates for each mount.
  Error events now include a stable code and a localized recovery message.
  The frozen dev.53 evaluation and geometry dev.37 are unchanged.

- Explore [T1 MRI and resting-state fMRI](docs/guides/examples.md) directly
  on the overview and Examples pages. Try [3D cutaways](docs/guides/cutaway.md),
  [linked cortex](docs/guides/surface-link.md) and [voxel plots](docs/guides/inspection.md)
  in the guides. The [CC0 scans and mesh](examples/scans/README.md) ship
  on Pages. The offline guide keeps the synthetic scan.

- Updated the live guides and examples for enlarged text and keyboard focus
  on narrow screens. The original dev.53 evaluation ZIP retains its earlier
  documentation. Both npm archives remain unchanged.

- Viewer dev.53 stops a failed playback run and keeps `playing` accurate
  when a custom clock throws. A delayed failure reports stage `playback`.
  The [examples](docs/guides/examples.md) give recovery instructions and
  clear stale values on fatal display loss. Geometry remains dev.37. See
  the [compatibility matrix](docs/guides/support.md#beta-compatibility)
  and [reviewer kit](docs/guides/candidate-inventory.md#assemble-the-dev53-evaluation-kit).
- Classic surface errors use fixed messages. Hosts should stop parsing
  worker diagnostics out of error text. Use the viewer and matching
  workers from the same revision.
- Viewer dev.52 and geometry dev.37 add credits and source instructions
  in `NOTICE.txt` and mark experimental APIs and implementation helpers
  in the installed reference. Runtime modules, declarations and saved
  formats are unchanged. See the [dev.52 evaluation guide](https://github.com/dlq/brainbrowser/blob/18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5/docs/guides/candidate-inventory.md#assemble-the-dev52-evaluation-kit).
- The [support guide](docs/guides/support.md) identifies the preferred
  imports, experimental 3D controls, source and license. The combined
  reference flags implementation helpers.
- Viewer dev.51 and geometry dev.36 link to the fork's repository,
  documentation and reporting instructions. Both packages
  remain private. Runtime APIs and saved formats are unchanged.
- Viewer dev.50 updates linked slice crosshairs on mouse press and during
  dragging. Releasing the mouse no longer repeats the selection. Touch
  taps and keyboard navigation are unchanged.
- [BrainBrowser Docs](https://dlq.ca/brainbrowser/) brings the guides,
  three runnable examples and both API references together. Viewer dev.49
  and geometry dev.35 add descriptions and examples to their offline API
  pages. Runtime code and saved formats are unchanged.
- Viewer dev.48 and geometry dev.34 ship a searchable reference in
  `dist/api.html`. The [offline guide](docs/guides/getting-started.md)
  includes three examples, framework recipes and troubleshooting. Both
  packages keep the same runtime APIs and data formats.
- Viewer dev.47 and geometry dev.33 refresh the source formatting included
  in the private packages. Public imports and behaviour are unchanged.

- Viewer dev.46 and geometry dev.32 keep the public imports, type shapes
  and saved records of dev.43 and dev.45. Shared types moved to the modules
  that use them. The viewer still loads 3D on demand. Hosts should use
  package exports and keep each build's files together.
- Viewer dev.45 with geometry dev.31 keeps the public imports and saved
  records of dev.43 and dev.44. It releases partially attached surfaces,
  ignores out-of-range triangle hits and clears cached samples before
  invoking cancellation listeners.
- The classic surface viewer retries an interrupted draw before export.
  Hidden materials no longer intercept screen picks. BigBrain restores
  each tab’s opacity independently and keeps models in the same space.
- Classic volume templates retain all sibling controls. Loader names
  must identify registered formats. Malformed MINC metadata can now fail
  earlier during decoding.
- In the classic BigBrain demo, **Unload All** under **Per vertex data**
  clears overlays on all meshes, restores their original colours and
  preserves the view. The model-file button still clears the whole scene.
- Viewer dev.44 and geometry dev.30 keep the dev.43 viewer and dev.29
  geometry APIs, coordinate conventions and saved records. Install the
  complete [viewer archive](src/viewer/README.md) when updating a host.
  The lazy 3D view now loads separate modules for projection and rendering.
  Classic hosts can keep their script and worker URLs.
- Viewer dev.43 rejects a PNG with a cleared slice panel even if the
  browser reported no context loss. Repaint with `viewer.setDisplay({})`
  before retrying. Hidden annotation materials no longer intercept
  surface picks.
- Viewer dev.42 keeps the selected voxel when a linked 3D pick needs
  a slice that is recovering. Keyboard and pointer picks can be retried
  after the grid repaints. The viewer no longer throws a page error or
  leaves stale aiming instructions in the live region.
- The classic surface viewer now looks up embedded GIFTI label colours
  by signed ID. Subsets and constant labels retain their colours, and
  a second mesh can use a different table. Replace the viewer and
  [GIFTI worker](docs/guides/classic.md) together.
- Viewer dev.41 preserves the loaded scan when a frame or overlay edit
  encounters a slice panel awaiting context restoration. Retry the edit
  after the panels repaint. PNG export stays blocked until then.
- Geometry dev.29 and viewer dev.40 preserve which side of a voxel
  boundary a stored cursor occupies when only an unrelated axis changes
  origin. This keeps the label consistent across probes, resliced planes
  and paired findings on cropped scans.
- The classic surface example clears the previous mesh's value, colour
  and region when a pick has no scalar data. Editing small values keeps
  the exponent.
- Viewer dev.39 stops waiting for a local file when a load is cancelled
  during automatic gzip detection. Replacing the file or closing the
  viewer no longer leaves the original load pending.
- The optional DICOM loader preserves the first slice's patient position
  when building the world transform. Recheck samples on oblique voxel
  boundaries if you used an earlier plugin.
- Geometry dev.28 keeps voxel offsets separate from a shared world origin
  at half-voxel boundaries. This prevents false differences between
  matching scans and incorrect partner labels in paired findings.
- Viewer dev.38 preserves the overlay grid in a saved session after
  the host releases the image. A lost 2D canvas blocks PNG export until
  the slices have been repainted.
- The classic volume viewer ends a drag on focus loss and stops sending
  shortcuts to a panel that has been replaced.

- Viewer dev.37 revokes the old image before provider cancellation
  callbacks can publish samples under the next load ID. Cancellation
  while reading borrowed metadata or notifying subscribers stops the load.
- Geometry dev.27 checks cancellation at the end of queued frame and
  slice loads and preserves explicit `null` cancellation reasons.
- The classic MINC 2 reader rejects shortened chunk indexes and symbol
  lists that previously hid stored samples or intensity calibration.
  The classic surface viewer restores the correct canvas when a host
  exports a temporary zoom and restores the original before the next draw.
- Viewer dev.36 adds `play(fps, "every-frame")` and an **Every frame**
  control for sequential review. Existing calls follow elapsed time.
  A fatal preview draw cancels its transfer. A failed frame draw or
  rejected finding restore preserves a queued cursor on recovery.
- Geometry dev.26 fixes nearest sampling and linked positions for
  fractional RAS coordinates next to half ties on reflected grids.
- Viewer dev.35 preserves the newest trace when a host starts another
  measurement inside an abort handler. Closing or replacing the viewer
  from that handler cancels the old seek before it touches a retired reader.
- Viewer dev.34 gives frame navigation and recovery priority over a
  pending voxel trace. The trace resumes at the interrupted sample.
  Geometry dev.25 adds `NiftiSeries.readVoxel` for a single remote value.
- The standalone viewer lets you switch layouts while correcting a window
  or Lightbox setting and keeps the signal chart usable on narrow screens.
- Both binary MINC readers reject explicitly irregular spatial axes.
  Classic surface picks reflect replacements before the next draw, reset
  restores wireframe opacity and axes no longer interrupt opacity changes.
- Viewer dev.33 rejects invalid stream settings and insufficient initial
  header budgets before opening a transfer or locking a response body.
- Classic surface controls ignore retired shape names. If an OBJ file
  supplies only some normals, the loader fills missing corners from
  the corresponding triangle. Unused normal declarations no longer
  prevent the renderer from computing normals.
- Viewer dev.32 accepts an opener for a sequential byte stream. Forward
  its signal to `fetch` so a replacement or disposal stops the transfer.
  During session restore, newer frame and display commands take precedence.
  PNG export rejects a graphics context lost while copying a panel.
- Classic and typed surfaces preserve Wavefront OBJ hard edges through
  optional per-corner normals. Picks still use the original vertex IDs.
  Update the two workers and the classic viewer together.
- Classic overlays omit cancelled scans, refresh when a source changes
  frame and ignore synchronization from a retired panel.
- Classic wireframes use the current opacity and colours even if an
  overlay changes while edges are being computed. Invalid edge data
  and incomplete scalar arrays leave the working surface intact.
- The classic MINC 2 reader rejects inconsistent chunk index links,
  duplicate dataset names and missing or invalid dataspaces. These
  errors could change a voxel or calibration without a warning.
- Viewer dev.31 releases stalled MGH, MGZ, compressed NIfTI and indexed
  gzip readers on cancellation, even when the host never responds.
- Viewer dev.30 stabilizes the number of samples along oblique rays.
  This prevents a change in brightness when replaying the same view
  near a half-voxel sampling threshold.
- Viewer dev.29 keeps 3D picks and pixels on the same side of a voxel
  face when replaying a camera. Exact ties select the higher stored
  index. Geometry outside the renderer's numeric range fails before upload.
- Classic viewers preserve scalar configuration values and release
  detached listeners. A new relay takes effect on the next event.
  Touch gestures stay with their original slice when another panel
  gains focus. The volume viewer rejects undecoded PNGs and inconsistent
  MINC headers instead of displaying misleading data.
- Viewer dev.28 redraws hidden slices before returning focus from 3D.
  It honours a cursor change during a texture upload or readout. If both
  renderers fail, the viewer clears the image and blocks export until reload.
- Viewer dev.27 checks that WebGL drew the requested frame before showing
  its measurement or exporting a PNG. Failed draws and picks restore
  slices and keyboard focus. A failed pick keeps the previous selection.
- MINC 1 reads unpadded frames from single record variables and rejects
  overlapping calibration data. MINC 2 checks that metadata belongs to
  the declared file and attribute heap.
- Classic surface groups that share vertices now keep independent
  positions and overlay colours. Corner colours can also differ within a
  single group. This requires additional memory for expanded faces.
  Invalid worker results preserve the displayed mesh and notes.
- Both classic viewers support standard wheel zoom. Surface rotation and
  panning start with the first drag. Pinching keeps zoom positive and
  automatic rotation waits for the first animation timestamp.
- The [DICOM plugin](docs/formats/dicom.md) separates full echo lists and
  rejects malformed echo and time identifiers before series selection.
- Classic readers release completed requests before a retry. Cancellation
  from an error listener suppresses subsequent callbacks. Reconnecting an
  event target during a draw takes effect on the next draw.
- [Classic annotations](docs/guides/classic.md#surface-input-limits) follow
  split hemispheres. The demo edits the picked model even when meshes overlap.
  JSON meshes reject incomplete rows and ambiguous index flags.
- Classic overlays exclude empty slots and earlier blends. Picking during
  a zoom uses the visible image scale. Failed panels release arrow keys.
  `BrainBrowser.utils.isNumeric` now rejects nonfinite values and partial
  numbers such as `"1mm"`.
- Viewer dev.26 and geometry dev.24 keep the caller's abort reason when
  a snapshot provider aborts and then throws before returning a promise.
- Viewer dev.25 uses one immutable measurement per published selection.
  Cancelling a finding during verification or drawing preserves the previous
  view or a newer edit. A new signal probe leaves completed reads alone.
- Geometry dev.23 releases the host scan on disposal and cancellation even
  when a provider stalls. Pending reads keep the abort reason. Later calls
  on the same series fail as disposed.
- MINC 2 now reads the full-resolution image and its calibration even when
  a thumbnail appears first. Older chunked and contiguous layouts use
  the correct byte count, including double-precision calibration tables.
- Classic surface overlays follow request order and stay with the intended
  model and hemisphere. Loading labels before the palette is supported.
  Retired overlays can no longer repaint a replacement.
- Failed DICOM loads release their classic viewer slot before calling
  `onError`. Cancellation inside the series chooser leaves no abort listener.
- A failed classic slice redraw clears stale pixels and disables picking
  until a successful retry. An unhandled redraw failure emits an error event.
- Constant intensity windows use the middle colour. Missing samples and
  sparse labels use a supplied model colour or a transparent pixel.
  Single-value colour lookups now honour flip, clamp and format options.
- Ctrl-drag measures distance in world coordinates on classic volume panels.
  Initial display failures release the pending load before a retry. Empty
  or malformed colour tables no longer replace a working map.
- DICOM stacks use the first physical plane for spacing and orientation.
  Part 10 reads reject malformed numeric values and mismatched window
  pairs. When valid presets differ, the viewer uses the non-padding range.
- The classic MINC 2 reader handles nested HDF5 symbol tables and files
  with different widths for addresses and lengths. It rejects circular
  links, duplicate chunks and truncated floating-point samples.
- At fractional zoom, classic overlay picks now keep the exact world
  point until each layer selects its nearest voxel. The readout matches
  the displayed pixel even between points on the overlay grid.
- Classic surface setup falls back to the configured worker path if blob
  URL creation fails. Extension checks return false if the browser refuses
  a WebGL context. Root-relative worker imports resolve from the site root.
- Classic slices preserve the last pixel at native zoom with fractional
  spacing. The DICOM plugin keeps reflected axes at the same size, handles
  decimal thresholds and suppresses stale errors after cancellation.
  Update the plugin and classic volume bundle together.
- The classic surface worker preserves zero-valued bounds when centering
  a mesh. Indexed and expanded shapes now use the same vertex and corner
  order for [colour palettes](docs/guides/classic.md#surface-input-limits).
- Classic volume clicks and touch gestures now select the painted sample
  on scaled canvases. Synchronized views refresh at the same world point
  even when their slice indices differ.
- Classic MINC RGB volumes render without a scalar colour map. Invalid
  vector layouts and inconsistent axis lengths now fail at load time.
- Classic surface centering now handles split meshes, replacement and
  repeated resets. Grid recoloring and screenshots reflect immediate edits.
  An effect that fails during disposal no longer interrupts renderer cleanup.
- The [MINC 2 loader](docs/guides/classic.md#read-minc-values) now reads
  dimension order, spacing and calibration from split HDF5 attribute
  indexes, including images that track attribute creation order.
- The classic MINC 2 loader accepts dense metadata groups with zero
  padding between HDF5 link blocks. It rejects missing links and
  nonzero bytes inside that padding.
- Geometry dev.22 and viewer dev.24 propagate series cancellation to
  [paged reads](docs/formats/progressive.md#pin-a-remote-scan-and-read-its-signal)
  with separate native request signals. A stalled HTTP range releases
  its reader on abort.
- The [DICOM plugin](docs/formats/dicom.md) ignores historical attributes
  when reading current slice positions, scaling, padding and series identity.
- The [classic surface viewer](docs/guides/classic.md#surface-input-limits)
  replaces meshes and annotations together and stops outstanding overlay
  downloads and workers on the old mesh. Give models distinct names
  to keep both. Split views and hemisphere separation target the named model.
- Geometry dev.21 and viewer dev.23 release stalled native stream readers
  on cancellation. The viewer also cancels deferred voxel sampling on
  disposal and discards a trace cancelled during its final read.
- Viewer dev.22 keeps the 3D canvas aligned with its panel when the page
  limits canvas widths. Apply size limits to `.brainbrowser-volume`.
- Viewer dev.21 preserves the displayed value during 3D camera changes
  while a new frame loads. Picking a grouped surface marker selects its
  anchor vertex. A failed attachment releases the marker.
- Classic surface colour updates and blends remain scoped to the target
  model. Replacing or clearing a model cancels its pending callbacks.
- Viewer dev.20 keeps the displayed pixels, accessible descriptions and
  saved measurement together after a failed display or overlay edit.
  If the old view cannot be redrawn, the viewer clears the scan.
- Geometry dev.20 and viewer dev.19 preserve the side of an oblique
  voxel boundary during affine registration in either direction. Recheck
  registered labels and [paired findings](docs/guides/migration.md#rehearse-an-upgrade-and-rollback)
  near those boundaries. The saved record format stays the same.
- [Classic NIfTI](docs/formats/nifti-volume.md) now converts metres and
  micrometres to millimetres for display. Remove manual conversions.
  Recheck saved measurements near oblique voxel boundaries, comparisons
  using classic overlays and results from chunked or sparse MINC 2 images.
  Fixes cover physical plane selection, blend weights, chunk placement,
  byte order and fill values.
- [Classic viewers](docs/guides/classic.md) release failed file and URL loads
  before a local retry and ignore late replies after replacement. GIFTI
  and MNI OBJ readers reject fractional mesh indices before rounding.
- Viewer dev.18 exposes [playback changes](src/viewer/README.md#keep-a-play-button-in-sync)
  for host controls. Play waits for a pending seek, and a speed change
  respects a replacement or disposal triggered during cancellation.
  Repeated keyboard moves during a paged read now accumulate.
- Geometry dev.19 resolves nearest samples on oblique grids when roundoff
  affects several coordinates at a half-voxel boundary. Recheck previously
  saved pairs near those boundaries against the original images.
- Replacing a classic surface annotation removes the old marker and frees
  its geometry and material. Repeated removal is safe.
- The [classic MINC reader](docs/guides/classic.md#read-minc-values)
  preserves doubles and calibrated values that would lose precision in
  Float32. It clips integer codes before scaling, rejects inconsistent
  calibration tables and leaves the host's Array prototype untouched.
- Viewer dev.17 uses the higher stored index for slice pixels, labels and
  clicks exactly between voxels, including after a display flip. A failed
  navigation restores the prior pixels and measurement or clears an
  unreadable scan. An out-of-range Lightbox start resets to zero when
  opening a smaller stack.
- Geometry dev.18 uses partial pivoting for [affine inverses](docs/formats/nifti-affine.md).
  Recheck files with nearly dependent directions. An invalid sform can
  now give way to a valid qform.
- The [classic NIfTI-1 loader](docs/formats/nifti-volume.md) rejects
  malformed quaternion directions and nonfinite active scaling. Nonidentity
  scaling uses Float64 when Float32 would lose a finite value.
- Geometry dev.17 adds [surface findings](docs/guides/surface-link.md#save-a-surface-finding).
  Save a specific vertex or start from a volume sample. Verify the mesh,
  registration, scalar and voxel together in another host.
- Viewer dev.16 handles replacement loads and seeks inside abort callbacks.
  MGH and compressed input readers give queued cancellation a chance to run
  during immediate reads.
- The [DICOM pilot](docs/formats/dicom.md) recognizes unsigned implicit VR
  padding above 32767 for 16-bit samples.
- [Classic loader errors](docs/guides/classic.md) omit URLs, response bodies
  and parser details. URL labels drop query strings and fragments. Supply
  distinct model names when loading several surfaces from the same path.
- Viewer dev.15 adds [portable finding capture and restore](src/viewer/README.md#portable-findings)
  for resident and paged images. The [local demo](docs/guides/review.md#reopen-a-voxel-in-the-volume-viewer)
  recognizes renamed scans and rejects changed bytes. A synthetic
  [VS Code to Rails trial](docs/guides/portal.md#reopen-an-editor-finding-in-rails)
  verifies the same record across independent applications.
- Geometry dev.16 protects measurements from reused coordinate buffers,
  checks live mappings against the saved grid and keeps paired voxel choices
  consistent across capture and replay.
- Geometry dev.15 and viewer dev.14 reuse axis indices when reslicing
  diagonal grids. Sampling still respects changing values and host masks.
  See the [regression tests](test/reslice.test.mjs).
- Viewer dev.13 exposes [read-only image sampling](src/viewer/README.md#measure-the-loaded-image).
  Preview promotion, replacement and disposal revoke earlier views.
  A retained unsubscribe function releases the listener and its data.
  Indexed meshes and lines compute depth and transparency from referenced
  vertices, preserving original vertex IDs.
- Geometry dev.14 fixes disagreements between paired findings and nearest
  overlays on half-voxel boundaries when registered grids have different
  origins. This includes points at both limits of the sampled field.
- Viewer dev.12 adds [RAS centering](src/viewer/README.md#choose-a-centre-on-load-and-reset)
  for hosts with oriented voxel controls. Storage order remains the default.
  The [Explorer sidebar replay](test/explorer/README.md#native-imaging-sidebar)
  checks both the initial position and reset on a reflected image.
- Geometry dev.13 bounds the number of cached pages and allows a short
  final page per frame. Long sequences of immediately resolved reads yield
  to cancellation on hosts with timers. See [paged access](docs/formats/progressive.md).
- Playback from the end shows frame zero even after a delayed first tick.
  Probing while a new voxel awaits a paged read rejects with `AbortError`.
  Wait for the new selection before sampling again. Saved Lightbox options
  omit unrelated fields supplied by the host.
- Viewer dev.11 releases mesh buffers and annotation references even if
  the host keeps a disposed handle or cleanup callback. Three.js adapters
  need `deleteAttribute` and `setIndex(null)` for teardown. See the
  [migration guide](docs/guides/migration.md).
- While a paged read is replacing the visible frame, a mode switch
  preserves the current image and focus. Retry after navigation settles.
  Context loss keeps stale slices hidden until a complete frame arrives.
- Lightbox settings are checked even while slices are hidden. Direct
  and paged sampling use the same exact frame indices on long series.
- The [webview check](docs/guides/webview.md#stream-a-public-scan-through-the-extension)
  now exercises a complete public diffusion series. The [portal replay](docs/guides/portal.md#same-file-in-both-panels)
  reproduces a duplicate target ID and tests a panel-specific ID in isolation.
- Recheck paired findings on translated grids that sample exactly halfway
  between voxels. The corrected nearest lookup can select the higher index
  where subtracting the origin previously rounded down. Replay rejects
  records that no longer match. Linear interpolation remains unchanged.
- Cancelling a queued seek or trace releases its pending work even during a
  stalled transfer. Snapshot reads also reject while waiting for headers.
- Viewer dev.10 shares a [4 MiB staging buffer](docs/guides/benchmark-viewer.md#verify-a-registered-3d-tint)
  across base and tint uploads. It keeps the active slice or 3D keyboard
  target when switching views in a background webview or a shadow root.
- Set [`volume: "tint"`](src/viewer/README.md#tinting-a-volume) to show registered
  labels or scalar colours in a 3D cutaway. The underlying anatomy determines
  visibility and picks. Existing overlays remain on the slices by default.
- Read a FreeSurfer volume with `readScalarImage(file, { format: "mgh" })`
  to retain the typed [surface-to-scanner transform](docs/formats/mgh.md).
- Rehearse host integration with the [BIDS Explorer replay](test/explorer/README.md).
  Compare reflected and permuted coordinates and delay a NIfTI-1 or NIfTI-2 tail.
- Attach [registered scalar and segmentation overlays](src/viewer/README.md#registered-slice-overlays)
  to slices and Lightbox. Fixed or linked frames keep a separate sample.
  Reopen a layered session with its trusted image and registration.
  Older clients can still open plain sessions. The [migration guide](docs/guides/migration.md)
  covers rollback.
- Use `readScalarImage` for bounded sequential decoding without mounting
  a viewer. Use `createGridSampler` to probe a second image at registered
  voxel centres without allocating a resampled volume.
- Both frame sliders in the example now start at 1. Frame indices in
  code and saved sessions still start at 0.
- Load a surface before its overlays. [Classic surface workers](docs/guides/classic.md#surface-input-limits)
  reject malformed faces and scalar data. The viewer preserves its current
  overlay on a size mismatch and ignores late replies for a replaced mesh.
- Choose stored voxels, RAS voxels or RAS millimetres in the example
  viewer. Use the arrow keys, Home and End to navigate a signal plot.
- Pausing a paged series preserves the displayed frame. Edits during
  a delayed reset or session restore survive completion and read errors.
- Apply the same colour map to slices and the 3D raycaster. Pass
  `{ panels: "visible" }` to [exportPNG](src/viewer/README.md) to include
  the volume and optional captions. Numeric calls still export slices.
- Load [MGH or MGZ](docs/formats/mgh.md) with `format: "mgh"`. Link native
  FreeSurfer vertices through the reconstruction's surface-to-scanner matrix.
- Pass [decoded scalar images](src/geometry/README.md#other-scalar-sources)
  from MINC, DICOM or host readers to the typed viewer, measurements and
  findings. DICOM display respects polarity, threshold windows and padding.
- Select [slice-aligned cutaways](docs/guides/cutaway.md) with
  `cutawaySpace: "rasVoxel"`. The default stays in world millimetres.
  Earlier previews reject the new native cut field and affine-only grids.
- Use the private [viewer](src/viewer/README.md) and
  [geometry](src/geometry/README.md) packages for ES modules and TypeScript.
  Existing classic viewers remain available. The new geometry API uses
  explicitly named coordinate spaces and zero-based frames.
- Inspect scalar NIfTI-1 and NIfTI-2, including reflected and oblique
  images. Read frame timing in seconds when the file describes a regular
  time axis. Check the supported [scalar formats](docs/formats/nifti-codec.md).
- Load a local file, provide an HTTP response body or supply a revision-pinned
  range reader. [Paged access](docs/formats/progressive.md) can retain one
  frame or slice. A normal gzip download is sequential and previews can fail
  later if a trailer or the expected payload is missing.
- View linked slices, Lightbox, 4D signals and WebGL2 volume cutaways.
  Preserve the slice backend for systems
  without WebGL2. An optional host-supplied Three.js adapter displays
  indexed meshes and disconnected line segments.
- Save and replay versioned selections and findings. Compare registered
  volumes with reslicing, checkerboard, flicker, segmentation outlines
  and [paired measurements](docs/guides/review.md). Hosts provide
  registration, permissions and persistence.
- Measure [landmark distances](docs/guides/deformation.md#measure-landmark-distances)
  by ID in either direction, with explicit missing results. Apply
  [per-frame rotations](docs/guides/inspection.md#preserve-diffusion-frame-identity)
  to diffusion gradients by original acquisition ID.
- Select a 3D ray with the keyboard and return focus to a slice after
  context loss. Use [six surface view presets](src/viewer/README.md#whole-and-split-surface-views)
  on whole and split models with independent styles and depth-ordered picks.
- The optional [DICOM pilot](docs/formats/dicom.md) handles coherent
  monochrome stacks, explicit group selection, patient-space ordering,
  padding, scaling, windowing and cancellation. Compressed transfer
  syntaxes and enhanced multi-frame data remain unsupported.

### Fixes and compatibility

- Both classic bundles include the Zlib notice from the locked pako source.
  The classic directory includes the project license. The build checks
  the full vendor notices against their expected hashes.
- The [private package checks](docs/guides/candidate-inventory.md) rebuild
  runtime code, declarations and source maps from source to detect stale
  output even when the archive matches the local build directory.
- Keep a marker visible when the viewing ray lies on a world or native
  cut plane. An oblique view or noninteger pixel spacing could previously
  hide the whole ray on one side of the crosshair.
- Corrected classic world-to-voxel inversion, negative-axis cursor
  placement, overlay and mixed 3D/4D sampling. Recheck saved points against
  original data and [known coordinates](docs/formats/nifti-volume.md).
- Added explicit teardown of classic and typed viewers. Call `dispose()`
  on removal. Continue to release host-owned UI, listeners and data.
- Released the host header callback that could retain a full source
  buffer after disposal or cancellation of a paged series. The default
  suite now [checks actual collection](test/benchmark-retention.mjs).
- Reuse magnified display rows on orthogonal planes. The
  [paired benchmark](docs/guides/benchmark-baseline.md) measures the
  first usable slice and linked pick against the pinned classic viewer.
- Corrected oblique cut-plane boundary loss and ray sample counts.
  Surface picking uses original vertex IDs, including signed GIFTI indices.
- The classic GIFTI worker now uses locked SAX with native gzip and zlib
  decoding. Replace both worker files together. The internal
  `gifti-reader.js` global changed. See [worker limits](docs/guides/classic.md#surface-input-limits).
- Updated classic demo dependencies, QUnit and the locked build toolchain.
  Use [the migration guide](docs/guides/migration.md) for offline smoke
  checks and rollback. Keep public distribution, host adoption and
  upstream submissions separate from this private preview.
