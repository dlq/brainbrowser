# Measure viewer latency and retention

Run this opt-in [Playwright benchmark](../../test/benchmark-viewer.mjs) from
the repository root with the [locked test tools](../../test/README.md#command-line).
The command compiles the typed viewer and starts a temporary loopback server.
It writes one JSON report to stdout. Keep each run in a separate file.

```sh
npm ci --prefix test --ignore-scripts
npm run browsers --prefix test -- chromium
npm run benchmark:viewer --prefix test --silent > /tmp/series.json
npm run benchmark:viewer --prefix test --silent -- --volume > /tmp/volume.json
npm run benchmark:viewer --prefix test --silent -- --overlay > /tmp/series-mask.json
npm run benchmark:viewer --prefix test --silent -- --volume --overlay > /tmp/volume-mask.json
npm run benchmark:viewer --prefix test --silent -- --paged > /tmp/paged.json
npm run benchmark:viewer --prefix test --silent -- --large-series > /tmp/large.json
npm run benchmark:viewer --prefix test --silent -- --large-series --paged > /tmp/large-paged.json
```

The default run uses 100 warm cycles of a 32 × 40 × 24 × 8 series. The
optional volume run uses 20 warm cycles of a 256³ image with a 32 MiB payload.
For a longer retention check, pass `--cycles` with a count of at least 20
so the runner can still report p95. For example, compare the same paged
fixture with and without a label layer.

```sh
npm run benchmark:viewer --prefix test --silent -- --paged --cycles 1000 > /tmp/long-paged.json
npm run benchmark:viewer --prefix test --silent -- --paged --overlay --cycles 1000 > /tmp/long-mask.json
```

In Chromium, group the post-collection `disposed` samples by cycle number.
Compare equal-sized early and late batches to distinguish initial heap
growth from continued retention. Check `samples[].live` on every cycle.

Allow space for both the source and decoded volume plus canvas and browser
overhead. Run one browser at a time. After installing the corresponding
Playwright browser, pass `-- --browser webkit` or `-- --browser firefox` to
repeat the timing checks without Chromium's memory instrumentation.

Use `--large-series` for 20 warm cycles of a 128 × 128 × 64 × 120 series.
Allow for a 240 MiB host array, a temporary copy during hashing, decoder
allocations and browser overhead. Use a dedicated machine with enough
headroom for uncollected arrays from earlier cycles. Alternate run order
and save both sets of reports. The default suite skips the large workload.

Both series sizes support `--paged`. The cache holds a single frame
and the loader has room for one additional range capped at 256 KiB.
The host retains the same complete source in both modes. For the 120-frame
series, paging should read 2 MiB at load and 2 MiB on each of the two
seeks. Sequential loading should read 240 MiB and serve both seeks from
memory. Each reads a 352-byte header once. Check `readyBytes` at load
and `bytesRead` at disposal, including that header.

## What one cycle checks

Each cycle mounts a three-plane viewer, starts a stalled read, replaces it
and checks that cancellation reaches the provider. The replacement reads
uncompressed little-endian int16 NIfTI-1 from a host-owned byte array in
contiguous ranges of at most 256 KiB within each requested region.
Sequential series loading withholds the tail until the provisional axial
slice shows the correct landmark. Paged loading must reach readiness with
only the first frame. All cases click the landmark with the browser mouse and verify
the selected voxel, world position, value and newly visible sagittal landmark.
The series seeks to the last frame and back, checks both pixels and
readouts and schedules playback. Double disposal must leave zero pending playback callbacks, stalled
reads, attached viewer elements and dedicated workers on the page.

For dimensions `X × Y × Z`, the stored landmark is `(X/4, Y/4, Z/2)`.
Its value at zero-based frame `t` is `9200 + 100t` for the small series
and `9200 - 100t` for the large one, ending at −2700. Elsewhere the value is
`(x + 13y + 59z + 1501t) % 18000 - 10000`. The sform maps stored coordinates
to `(100 - x, y - 10, z - 15)` mm. This reflected axis, the high marker value
and the fixed grayscale window make incorrect picks or stale frames visible.
The test calculates expected screen positions independently of viewer code.

Use `--overlay` to repeat each cycle with a registered static label map
after the first usable base image. It swaps X and Y, doubles each voxel
step and contains one nonzero label, 4, at `(Y/8, X/8, Z/4)`. The map uses
one byte per coarse voxel. This adds 2 MiB of input for the 256³ case.
The `overlay` timing includes mask creation, attachment and synchronous
rendering. `overlayVerified` also includes two animation callbacks and
pixel readback. The pointer pick must report the original base value
and the label. The sagittal pixel becomes red after the pick. The axial
marker stays red across both seeks. A second pixel four stored X voxels
away must show the correct base frame outside the label. The test recreates
the mask on every cycle and disposes the viewer with the layer attached.

## Read the report

The report separates the first mount (`cold`, after loading modules and
generating the fixture), three warmup cycles and all measured `samples`.
`summaryMS` gives the median and nearest-rank p95 of the measured cycles.
Each sample also records delivered ranges, bytes and remaining resources.
Check the command exit status and `failures` before using any result. A
failed check stops the run and preserves the completed samples.

| Time in milliseconds | Interval |
| --- | --- |
| `mount`, `dispose` | Synchronous creation and first disposal, measured separately |
| `abort` | Replacement request to rejection of the old load |
| `headerRead`, `firstFrameRead` | Replacement request to delivery of header bytes or the last range of frame zero |
| `header`, `preview` | Replacement request to header event or provisional image event, where applicable |
| `usable` | Replacement request to verified axial pixel, during preview for sequential series |
| `tailHold` | Deliberate wait before returning the first range after frame zero |
| `ready` | Replacement request to load resolution, including any tail hold. Paged readiness covers the first frame only. |
| `pick`, `pickVerified` | Canvas click handler to selection event or verified sagittal pixel |
| `seekVerified`, `returnVerified` | Command to verified axial pixel for the last frame and the return to frame zero |

Pixel checks wait for two animation callbacks and read the canvas raster.
This includes scheduling and readback time. Physical display latency and
exact decoder milestones remain unavailable. Very short timings can round
to zero at browser timer precision.

Chromium records `memory` after load and after disposal every ten cycles.
The last warmup (cycle zero) also samples the held preview and the last
frame where applicable. These extra probes can extend the warmup tail hold.
Only snapshots with `collected: true` follow forced garbage collection.
For an estimate of live backing storage above the host baseline, subtract
the cycle-zero disposed sample from each earlier sample in that cycle.
Compare the disposed samples across batches. The final `sourceReleased`
sample follows release of the host fixture. `retention` reports the highest
sampled value and the difference between final and warmup post-collection
values. Heap, native backing storage, DOM nodes and JavaScript listener counts
cover the page, including Playwright instrumentation and the retained source.
Backing storage includes ArrayBuffers and other V8 data. A positive heap delta
alone cannot establish a leak. Investigate sustained growth across batches
and repeat runs. Short-lived allocations between samples can go unobserved.

For comparisons, match fixture SHA-256, browser, viewport, device scale, OS,
CPU, graphics backend and settings. `buildSHA256` hashes the sorted list of
served script paths and their SHA-256 digests. Alternate baseline and
candidate runs on the same idle machine before deciding whether a change
exceeds normal variation. There is no absolute speed gate.

This run measures the typed 2D viewer with an in-memory source. The
[progressive reader benchmark](../formats/progressive.md#reproduce-the-measurements)
and [mesh benchmark](surface-link.md#index-cost-and-benchmark) cover other
parts of the [acceptance protocol](../design/acceptance.md#testing-and-benchmarking).
Remote transport, gzip and playback cadence require separate measurements.

## Measure the WebGL2 volume renderer

Run the [3D benchmark](../../test/benchmark-volume3d.mjs) separately. Choose
one installed engine, as for the slice experiment.

```sh
npm run benchmark:volume3d --prefix test --silent > /tmp/volume3d.json
npm run benchmark:volume3d --prefix test --silent -- --browser webkit > /tmp/volume3d-webkit.json
npm run benchmark:volume3d --prefix test --silent -- --large > /tmp/volume3d-large.json
```

To measure the effect of drawing more rays, keep the input fixed and pass
`--raster 256` (default), `--raster 512` or `--raster 1024`. This sets the
width and height of the WebGL drawing buffer in pixels. For example, on
a Mac with Metal, run this after building the viewer.

```sh
for side in 256 512 1024
do
  BB_REQUIRE_METAL=1 node test/benchmark-volume3d.mjs --large --raster "$side" > "volume-$side.json"
done
```

Check `summaryMS.rotate.readbackMS` for a rotation of the resident volume.
The test verifies that the rotation submits no new texture. Compare with
`summaryMS.first.readbackMS` for a draw that includes initial upload.
These timings include synchronous readback and cannot establish a
continuous display frame rate.

Check `status` first. An unavailable WebGL2 context yields `unsupported`
with a reason and no timings. A failed pixel check, unexpected context loss
or other error gives `failed` and a nonzero exit code. A `verified` run
records three warmups and 24 measured cycles with a fresh canvas and context
per cycle. Each cycle mounts the renderer, uploads and draws frame zero
(`first`), optionally replaces it with frame one (`upload`), turns the camera
through 180° with the current frame (`rotate`) and disposes the view. Each
cycle verifies that disposal removes the canvas and invalidates the active
texture and program handles. `released.contextLost` records whether the
context was lost at that point.

The default fixture contains two 128 × 128 × 64 int16 frames with 1 mm spacing.
The host holds 4 MiB of samples. One R32F texture and a reusable staging
array each take another 4 MiB. Each half of the volume contains two emitting
slabs one voxel thick at y = 24 and 96. After each draw, the benchmark
reads a horizontal strip from the 256 × 256 canvas. It compares the rays
at (64, 128) and (192, 128) with the exact two-layer emission integral.
The expected grayscale pairs are (116, 52), (154, 89) and (84, 172) in
draw order, with a tolerance of one channel level.

Use `--large` for one 256³ int16 frame with 1 mm spacing. Allow 32 MiB for
the source, 4 MiB for staging and 64 MiB for the R32F texture,
plus browser and driver overhead. The first draw includes the entire upload.
There is no replacement frame. The two intensity patterns occupy opposite
halves along Z, with emitting faces at y = 0 and 255. Each of the four
corner rays crosses both faces. From bottom left to top right in row order,
the grayscale values should be (116, 52, 154, 89) and then (51, 121, 84, 172)
after rotation.

For large runs, Chromium samples page memory after rotation and after forced
garbage collection following each disposal. These samples are outside the
timed calls. Compare `memory.postGCDelta` from the final warmup to the last
measured cycle. `memory.afterSourceRelease` captures a final collection once
the host drops the fixture. Backing storage includes ArrayBuffers and other
V8 data. Other engines report these counters as unavailable. Texture size
is calculated from the format and dimensions. Actual GPU memory use and the
time when the driver reclaims it remain unmeasured.

| Field | Interpretation |
| --- | --- |
| `mountMS`, `disposeMS` | Browser wall time for synchronous setup or teardown. Graphics driver cleanup can continue after disposal. |
| `submitMS` | Browser wall time inside the draw call, including CPU sample conversion, texture submission where needed and any driver stalls |
| `readbackMS` | Wall time from the same start through synchronous pixel readback, including the wait for rendering |
| `gpuMS` | Elapsed command-stream time from `EXT_disjoint_timer_query_webgl2` around the draw, excluding readback. This can include stalls between commands. |

These intervals overlap. Do not add them or interpret any as physical screen
latency. The upload phase includes rendering. A missing timer extension,
disjoint result, timeout or invalid query yields a null `gpuMS` with a reason
in `timer`. Summaries require at least 20 valid observations for each metric.
Keep software renderer results separate from physical GPU measurements and
compare reports with matching `environment.device` and fixture settings.

### Verify a registered 3D tint

Repeat the command with `--tint` for an additional registered label map.
The posterior slab is red on frame zero. On frame one the anterior slab
is red. In the single-frame large case the posterior slab stays red on
both halves. The expected RGB integral uses the same transmittance as the
plain run and replaces the labelled slab's emitted colour by pure red.
The benchmark checks all three channels through camera reversal and
verifies that disposal releases the additional mask texture. That R8
texture costs one byte per base voxel. The mask and R32F image share
one CPU upload buffer. Each cycle records its observed `stagingBytes` and
counts transfers with pixel data. A 256³ tinted draw requires 16 base
and four mask transfers. Rotation must reuse the textures. These counts
exclude driver-managed buffers and the caller's input arrays.

The [browser test](../../test/verify-texture-upload.mjs) also checks
uneven final transfers, missing labels, a late error and retry, a host
sampler overriding the decoded values and a plane wider than the buffer
on devices supporting the 1025 × 1025 × 1 fixture.

On macOS, request Chromium's Metal backend explicitly to measure an
available device. The [launcher](../../test/graphics-browser.mjs) checks
the WebGL2 renderer and Chromium device information, writes the driver
description to stderr and fails on software substitution. Run from the
repository root after compiling the viewer.

```sh
BB_REQUIRE_METAL=1 BB_REQUIRE_WEBGL2=1 node test/run-qunit.cjs
BB_REQUIRE_METAL=1 node test/benchmark-volume3d.mjs --large --tint > metal.json 2> metal.log
```

The same flag works with the Chromium [MGZ and cortical checks](../../test/registration/README.md)
and [Explorer replay](../../test/explorer/README.md). The default
Playwright launch may select SwiftShader on the same computer. Keep the
driver record with the corresponding results.

### Repeat the volume camera regression

Run the [offline camera test](../../test/verify-camera-replay.mjs) from the
repository root with a trusted local viewer archive and Playwright Chromium.
Use the second command on macOS to require Metal.

```sh
node test/verify-camera-replay.mjs build/viewer/brainbrowser-viewer-0.0.0-dev.45.tgz
BB_REQUIRE_METAL=1 node test/verify-camera-replay.mjs build/viewer/brainbrowser-viewer-0.0.0-dev.45.tgz
```

The test captures a session after drag, keyboard and wheel input. It draws
295 views of each ramp (identity, oblique and permuted), resets the viewer,
restores the session in a fresh WebGL2 context and repeats the views.
At 320 × 160 all 45,312,000 pick IDs must match. Each RGBA channel may
change by at most one level. The comparison is within each device.

Keep the archive digest, Chromium version, driver and canvas renderer with
the results. For a discrete GPU trial, verify the active renderer against
the machine's hardware inventory. A Metal run alone can use integrated
graphics. A SwiftShader run supplies software evidence only.
