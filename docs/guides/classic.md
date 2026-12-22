# Classic viewers

From a checkout or source archive with Node 24, run `npm run classic`. Open
[the classic examples](http://127.0.0.1:8000/) and choose the Volume Viewer
or Surface Viewer. To change the port on macOS or Linux, run
`PORT=8080 npm run classic`. Stop the server with Ctrl+C.

The local server serves only [listed assets](../../scripts/classic-assets.txt)
on loopback. Add new public example assets to that list explicitly. Keep
private scans outside these paths. The server refuses symlink targets. It serves compressed models and colour maps
at their uncompressed names with the gzip content encoding. A plain static
server needs the same mapping or uncompressed copies. Host the files over
HTTP so workers and image requests share an origin.

## Embed a viewer

When using the minified files in [the classic build](../../build/brainbrowser-2.5.6),
keep its `LICENSE`, worker directory and embedded vendor notices with the
scripts. Preserve the matching source revision. The [candidate inventory](candidate-inventory.md)
describes the checks and remaining distribution review.

Serve the classic build at `/assets/brainbrowser/`. Choose one of the
following examples per page. Each minified bundle initializes
`window.BrainBrowser`, so loading the second replaces the first.

For slices, start the [Volume Viewer](../../examples/volume-viewer-demo.html).

```html
<div id="slices"></div>
<script src="/assets/brainbrowser/brainbrowser.volume-viewer.min.js"></script>
<script>
  const viewer = BrainBrowser.VolumeViewer.start("slices", function(viewer) {
    viewer.setPanelSize(256, 256);
    viewer.render();
    // Configure the colour map and volume descriptors here.
  });
</script>
```

For meshes, start the [Surface Viewer](../../examples/surface-viewer-demo.html)
in a browser with WebGL. Give the container a height before mounting.

```html
<div id="mesh" style="height: 320px"></div>
<script src="/assets/brainbrowser/brainbrowser.surface-viewer.min.js"></script>
<script>
  BrainBrowser.config.set("worker_dir", "/assets/brainbrowser/workers/");
  const viewer = BrainBrowser.SurfaceViewer.start("mesh", function(viewer) {
    viewer.render();
    // Load a model and its measurements here.
  }, { inline_workers: false });
</script>
```

See the classic API for [core functions](https://dlq.ca/brainbrowser/classic-api.html#brainbrowser),
the [Volume Viewer](https://dlq.ca/brainbrowser/classic-api.html#volume-viewer)
and the [Surface Viewer](https://dlq.ca/brainbrowser/classic-api.html#surface-viewer).
The latter renders meshes with three.js. It does not raycast scalar images.
Both `start` calls return an instance immediately. Use the callback for
initialization and call `viewer.dispose()` on unmount, even during loading
or after removing the container. Dispose is idempotent. `clearVolumes()`
and `clearScreen()` keep their respective viewers reusable. Store the
unsubscribe function returned from `viewer.addEventListener` if a host
callback should end sooner. The host owns any intervals, external UI
handlers and data caches it creates. A listener or propagation target
installed during a draw starts with the next draw. This includes a target
that the host disconnects and reconnects to the same viewer.

For classic NIfTI, MGH, MINC and PNG file or URL loads, supply
`onError(error)` in the volume description to retry a failed read or decode.
Initial display failures on asynchronous loads also reach this callback.
The viewer releases the pending load before this callback. A page-wide
`error` listener can run earlier. Aborting or replacing a load suppresses
its late replies. Invalid in-memory inputs can still throw synchronously.
If you specify `views`, list each desired axis once.

For PNG, pass a URL, file, canvas or a fully decoded image. When providing
an `HTMLImageElement` directly, wait for `await image.decode()` first.
Display dimensions alone do not mean that pixels are available.

Set `viewer.synced = true` to share a world point across volumes. The
same point can fall on different slice numbers. Pan with Shift and drag,
or pinch to zoom. A vertical wheel gesture zooms both classic viewers.
Horizontal wheel scrolling stays with the host.
Each canvas tracks the fingers that started there. A touch on another
panel leaves that panel's gesture independent. After a surface pinch,
lifting one finger lets the remaining finger rotate from its current point.
`viewer.setPanelSize(width, height, { scale_image: true })`
refits each image while preserving the selected voxel and relative zoom.
Cursor events use canvas pixels. Picking accounts for CSS scaling and
selects the sample that the nearest-neighbour scaler drew at that pixel.
Hold Ctrl while dragging to measure the straight-line distance between
selected world points in the source units. This accounts for shear and
unequal voxel spacing. Zoom and pan keep the first point fixed.
Use `panel.updateSlice(done, onError)` to handle a failed redraw. Without
an error callback, the panel emits an `error` event. It clears the canvas
and ignores picks and arrow keys until a successful redraw. Moving a
linked cursor on the same plane can retry a failed panel.

Standalone colour maps accept RGB or RGBA rows, or an integer label followed
by RGBA. Labels are nonnegative array indices. Blank lines and `#` comments
are ignored. An empty map or a nonfinite channel fails before replacing
the active map. When the minimum and maximum coincide, the matching value
uses the middle palette entry. Missing samples and gaps in sparse label
tables are transparent unless the caller supplies `default_colors`, such
as the original vertex colours of a surface. Single-value lookups use
the same flip and clamp settings as the image.

Use `viewer.createOverlay()` to blend the loaded source scans. A scan still
drawing its first panels contributes only after it succeeds. Cancelled
slots and previous overlays do not count as layers. Pass `signal` or
`onError` in the overlay options as for `loadVolume()`. After changing a
source's `current_time`, call `viewer.redrawVolume(id)` to refresh that
scan and the overlays that use it. When calling the
low-level overlay loader directly, pass a dense array of source volumes.
Picks during a pending zoom use the scale of the image still on screen.

Classic overlays sample the requested plane in world coordinates. They
choose the nearest source voxel for each pixel and apply each layer's
weight once. `overlay.getWorldCoords()` keeps the exact picked point, even
between cells of the virtual overlay grid. `overlay.getIntensityValue()`
samples that point. `overlay.getVoxelCoords()` returns the nearest integer
grid position. A keyboard step changes only its own axis.
Use registered inputs with compatible units. The viewer
cannot infer a registration from matching image dimensions.

`BrainBrowser.loader.loadFromURL` uses the supplied URL for the request and
passes the last path component to the callback as the filename. The label
now omits the query and fragment. If surface models share a path and
differ only by query, give each a unique identifier using
`viewer.loadModelFromURL(url, { name: "baseline" })`. An explicit name
overrides any embedded model name. Treat filenames and successful
responses as private. The loader reports HTTP status without the request
URL, server text or body. If the callback throws, the `error` event and
the document's `failedToLoad` event carry a generic processing message.
The loader passes the sanitized error to `onError` or throws it if no
handler is present. If a page-wide listener aborts the request, it
suppresses subsequent notifications and callbacks for that request.
Browser network diagnostics remain outside the viewer.

The classic viewers retain shared script configuration. A key already
holding a scalar cannot also be used as a namespace, even when its value
is `false`, `0` or `""`. Missing paths return `null`. Set
`BrainBrowser.config.set("worker_dir", "/assets/brainbrowser/workers/")`
before the surface mount. Copy all twelve files, including the GIFTI
reader, from the matching build. If the browser cannot create a blob URL
the viewer keeps the original worker path. Pass `{ inline_workers: false }` as the
third argument to `SurfaceViewer.start` to use same-origin worker URLs when
Blob workers are disallowed. Allow the directory in your worker and
script policies. Check the legacy examples separately for inline scripts.
The [typed viewer](../../src/viewer/README.md) uses independent mount
settings and supports linked voxel volume rendering.

## Surface input limits

Give each simultaneous model a distinct `name` in `loadModelFromURL` or
`loadModelFromFile`. Starting a second request with the same explicit
name cancels the first download or parser. When the name comes from the
file, a late response cannot replace a newer model already displayed
under that name. A successful replacement removes the old meshes,
wireframes and annotations together. Save notes in the host before
replacing a model. Pass `model_name` to target a particular model when
separating hemispheres, picking vertices or adding annotations.

An annotation belongs to one model and vertex. Adding a second note there
replaces the first and releases its marker. The marker follows a separated
or rotated hemisphere. The note's `position` stays in source coordinates.
Use `activate: false` to read or edit without highlighting the vertex.
Run this example after loading a model named `left` with at least 43 vertices.

```js
const options = { model_name: "left", activate: false };
viewer.annotations.add(42, { text: "Check boundary" }, options);
const note = viewer.annotations.get(42, options);
viewer.annotations.activate(42, options);
```

`modelCentric()` uses the bounds of the loaded shapes, including split
hemispheres. Grids, dots and axes stay out of the calculation. Call
`drawAxes(size)` for a fixed length. Before a model loads the default
is 100 units. Register each effect by name with `addEffect()`.
Repeating a name reuses the effect. `canvasDataURL()` draws pending
edits before exporting, even between animation frames.

JSON meshes accept flat arrays and nested rows of complete records. Keep
all three vertex coordinates together, and group triangle indices in
threes or line indices in pairs. Set `one_indexed` to a boolean or numeric
`0` or `1`. Strings such as `"false"` are rejected.

Global mesh colours and normals follow the original vertex IDs. A JSON
shape can also supply one RGBA tuple per face corner, in index order.
When the corner count equals the vertex count, shape-local colours use
corner order. The classic viewer expands corners when separate shapes
share vertex IDs or a corner palette repeats a vertex in one shape.
This preserves the colours and independent shape centres at the cost of
extra memory for positions, colours and any normals. Picks still refer to
the original vertex IDs. Malformed indices, normals or expanded coordinates
leave the previous model and its annotations in place.

Wavefront OBJ files can name a different normal at each triangle corner.
The worker supplies `shape.cornerNormals` in index order when shared
vertices need different directions on adjacent faces. The classic
loader expands these triangles even on devices with indexed rendering.
Update the parser, deindex worker and viewer together.

Load the mesh before applying a dense scalar overlay. Each original vertex
needs one value, including vertices shared by several faces. Splitting
hemispheres or expanding a mesh for rendering does not change that count.
The viewer rejects a different length before it applies the colour map or
replaces an earlier overlay. A successful replacement aborts the old
model's pending overlay downloads and stops its parser workers. A failed
replacement leaves the displayed model and its overlays active.

Use `model_name` when loading local labels onto a specific mesh. Scalar
data can arrive before the colour map. Painting waits for the map, and
blend weights and fixed ranges follow request order even if workers finish
out of order. A shape-specific update changes only its vertices. A blend
combines global layers with those targeting that shape, normalizing their
relative weights. With zero total weight it uses equal weights. Discard
old intensity handles when replacing a model or overlay. Each shape and
its wireframe retain their own overlay colour. The `updatecolors` event
has one colour per original vertex. At shared IDs it reports the last
shape painted in that update.

[Text and FreeSurfer ASCII overlays](../../test/worker-intensity.test.mjs)
accept finite Float32 values. Plain text follows vertex order. FreeSurfer
rows supply the zero-based vertex ID, three coordinates and one value.
The reader uses the ID even if rows arrive out of order. Sparse, repeated
and missing IDs are unsupported.

FreeSurfer ASCII, Wavefront OBJ and JSON surface workers check indices
before unsigned conversion. FreeSurfer counts must agree with the number
of vertex and triangle rows. Wavefront negative indices are relative to the
records available at the face. JSON defaults to zero-based indices.

The FreeSurfer binary workers check declared counts against the supplied
bytes before allocating output arrays. The triangle reader also rejects
nonfinite coordinates and indices outside the vertex array. Limit file
size in the host before sending a worker its input. The
[binary fixtures](../../test/freesurfer-worker.test.mjs) check both scripts
and the [cortical reconstruction](../../test/registration/README.md#individual-cortical-surfaces)
exercises full-size inputs.

The [GIFTI worker](../../src/brainbrowser/workers/gifti.worker.js) accepts
Float32 points with Int32 triangles, or the first one-dimensional scalar
or label array. ASCII, Base64 and compressed Base64 are covered, including
column-major arrays and big-endian samples. Compression requires native
`DecompressionStream` with gzip or zlib framing. Output must match the
declared dimensions and the decoder must finish cleanly.

For `NIFTI_INTENT_LABEL`, the worker sets `is_label` on the intensity
data. An embedded table uses the stored signed ID directly. Label 7
keeps its colour even if the mesh contains only 7 or omits the largest
ID in the table. Unknown IDs retain the original vertex colour. The table
belongs to its layer, so two meshes can assign different colours to 7.
For a picked layer, use `(layer.color_map || viewer.color_map).colorFromValue(id)`
after painting. A missing key returns transparent RGBA. A file without
colours uses the scalar map. Loading a new standalone map explicitly
overrides the existing layers.

Keep `gifti.worker.js` and `gifti-reader.js` together from the same build.
The latter now supplies the locked SAX parser. Its internal global changed
from `gifti` to `sax`. The typed arrays and transfer list stay the same.
The parser skips metadata and coordinate matrices. Supply any registration
explicitly. The conventional external DOCTYPE is accepted without fetching
a DTD. Internal subsets, custom entities, nested data, a mismatched array
count and invalid colours are refused. Input limits include 64 XML levels,
16,384 arrays, and 65,536 label entries. [NiBabel fixtures](../../test/gifti-reference/README.md)
cover compressed surfaces, shapes and labels.

The default and maximum decoded budget is 512 MiB across the selected
arrays. A model's `parse.maxDecodedBytes` can lower it. The worker rejects
XML over 536,870,912 UTF-16 code units. Apply a smaller transfer limit at
the host as appropriate. XML, strings, decoder scratch space and array
transposition require additional memory. This worker reads a subset of
GIFTI. It does not validate the full XML schema. For example, the SAX
parser can retain the first of two duplicate attributes.

The [MNI OBJ worker](../../src/brainbrowser/workers/mniobj.worker.js)
handles triangles and polylines. It validates indices and preserves line
boundaries. Different polyline colours at a shared vertex are expanded for drawing
without duplicating original vertex IDs. Conflicting per-polygon colours
at a shared vertex remain unsupported. Keep original
vertex IDs when [linking to a volume](surface-link.md).

### Unload per-vertex data

In the [BigBrain demo](../../examples/bigbrain-viewer-demo.html), select
the mesh tab before loading per-vertex data. **Unload All** under **Per
vertex data** removes the scalar overlays from every mesh. The meshes,
annotations, camera and rotation centre stay in place. Select a data
file again to apply a new overlay. **Unload All** under **Model File**
removes the entire scene.

Pressing **Load** again for the current model selects its existing tab.
If you browse to a file with a name already in use, the demo asks you to
unload the models first. This also applies when reselecting the same
path. Save any annotations before clearing the scene.

In an embedded classic surface viewer, call `viewer.clearIntensityData()`
to cancel pending overlay reads and colour updates and restore the original
surface and wireframe colours. Discard any handles to the removed layers.
Call `viewer.clearScreen()` when the models should also be removed.

## Read MINC values

For paired JSON and raw files, list each spatial axis exactly once in
`order`. A leading `time` entry requires a time dimension. Lengths must
be positive integers. Numeric strings are allowed, including exponents,
but units and other suffixes must be stored separately.

The [binary loader](../../src/brainbrowser/volume-viewer/volume-loaders/hdf5.js)
reads MINC 1 (NetCDF) and MINC 2 (HDF5). It rejects spatial dimensions
marked `irregular`. A fixed start and step cannot locate all samples on
such an axis. Resample the scan onto a regular grid before viewing it.
Floating samples retain their
stored precision. For integer data, the loader clips codes to `valid_range`.
If absent, it uses `valid_min` and `valid_max`, taking any missing endpoint
from the storage type. MINC 1 integer bounds use the image's signedness.
The loader then applies `image-min` and `image-max` for the matching block
of voxels. A missing pair defaults to 0 and 1. Incomplete or inconsistent
tables raise an error.

For MINC 1 the reader checks the complete NetCDF header before loading
the arrays. It rejects overlapping variables, duplicate metadata and
inconsistent record sizes. A sole record variable can store successive
frames without four-byte padding, including signed 16-bit images with an
odd number of samples per frame.

For multi-resolution MINC 2 scans, the reader uses the full-resolution
image and calibration from `/minc-2.0/image/0` regardless of group order.
For legacy contiguous layouts it derives the calibration table size from
the dataset dimensions and scalar width. Numeric reads and metadata indexes
stop at the declared end of the HDF5 file even if the input buffer contains
trailing bytes. Each attribute block must belong to the expected heap at the
correct logical offset.

MINC 2 attributes such as dimension order and axis spacing can occupy
several HDF5 index nodes. The loader follows nested symbol tables and the
name index even when the file also tracks attribute creation order. File
addresses and lengths can each occupy four or eight bytes. Circular group
references, duplicate attributes, damaged indexes and integers packed
into only part of a storage word are rejected.
The reader supports direct heap blocks and one level of indirect blocks.
It rejects deeper indirect tables.

For RGB data the last, fastest dimension must be `vector_dimension`
with three unsigned bytes per voxel. The classic loader displays those
channels directly as opaque RGBA without a scalar colour map. It rejects
other vector layouts and dimension lengths inconsistent with the stored
image. Keep RGB images out of scalar measurement workflows.

For chunked MINC 2 the loader places blocks by their stored coordinates,
including partial rows and planes at the image edges. It accepts unfiltered
blocks and DEFLATE. Numeric datasets and attributes can have different byte
orders. Missing blocks and unallocated datasets use their declared fill
values, including NaN. Integer fills follow the same calibration as stored
codes. The loader also applies `maxDecodedBytes` to chunked and unallocated
dataset storage before calibration (default 1 GiB). Budget separately for the file, temporary
blocks and converted samples.

Use the returned `datatype` to interpret the buffer. Calibrated integers
use `float64` if a finite result would change in `float32`. Existing JSON
header and raw data pairs still use the type specified in the header.

## Convert MINC files

Install the external MINC tools `mincinfo` and `minctoraw` on PATH.
Choose either converter. Each writes a JSON header and normalized raw
data in the current directory, replacing existing files with the same names.
Use a fresh output directory for important data. A failed final rename
can leave a mismatched pair.

```sh
node scripts/minc2volume-viewer.js -T int16 /path/to/scan.mnc
python3 scripts/minc2volume-viewer.py -T int16 /path/to/scan.mnc
```

The default output type is uint8. Supply `scan.mnc.header` and
`scan.mnc.raw` together to the viewer. The [converter tests](../../test/minc-converter.test.mjs)
cover argument handling and failures with stand-ins. When both tools
are on PATH, the suite also checks the JavaScript and Python converters
against eight independently generated MINC 1 and 2 inputs. Force this
check with `BB_REQUIRE_MINC_TOOLS=1 node --test test/minc-converter.test.mjs`.
