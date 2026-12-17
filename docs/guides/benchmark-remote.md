# Measure HTTP loading and playback

Use the [locked test tools](../../test/README.md#command-line) from the
repository root. The [benchmark](../../test/benchmark-remote.mjs) serves
synthetic data and compiled modules on a temporary loopback port. It needs
no external dataset or credentials. Save each run separately.

```sh
npm ci --prefix test --ignore-scripts
npm run browsers --prefix test -- chromium
npm run benchmark:remote --prefix test --silent -- --verify-only > /tmp/remote-check.json
npm run benchmark:remote --prefix test --silent > /tmp/remote.json
```

Pass `-- --browser webkit` or `-- --browser firefox` after installing the
corresponding Playwright browser. Use one browser at a time. Allow about a
minute for the full run. The player deliberately uses real elapsed time.

## Live HTTPS transfer

Run this [external check](../../test/registration/check-https.mjs) separately
after setup. Each engine makes two credential-free requests for the
[public diffusion acquisition](https://github.com/dfsp-spirit/sub-01/tree/165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi)
used for the [scanner direction tests](../../test/registration/diffusion.md).
See its [CC0 notice](https://github.com/dfsp-spirit/sub-01/blob/165428dea0eae88536063894af68686bea686c1c/LICENSE).
The runner opens fresh browser contexts, bypasses the browser cache and
allows only the compiled local modules and that exact public file.
It saves no images. Allow up to 127 MB of transfer per engine and
space for about 124 MiB of decoded data, browser buffers and graphics.

```sh
npm run build:viewer --prefix test
node test/registration/check-https.mjs --download
BROWSER_ENGINE=webkit node test/registration/check-https.mjs --download
```

The first request aborts after the preview and must leave no selection
or canvases. The second runs through gzip EOF. At stored voxel (47, 63, 34)
the axial pixel must be 108 in the preview and 109 on frame 71 with a
[0, 255] window. The check also verifies the RAS position and the complete
72-frame trace against NiBabel. The frame dimension enumerates diffusion
measurements. A change of value here need not reflect a time effect.

To reproduce the constants, use the [reference environment](../../test/registration/README.md#reproduce)
and save the pinned compressed input as `series.nii.gz` in scratch storage.
The browser computes the SHA-256 of the concatenated binary block hashes,
including the final partial block, so it can verify the transfer without
retaining the compressed file. For the trace, hash signed little-endian
16-bit samples in original frame order.

```py
import hashlib
import nibabel as nib
import numpy as np

image = nib.load("series.nii.gz")
trace = np.asarray(image.dataobj[47, 63, 34, :], dtype="<i2")
print(hashlib.sha256(trace.tobytes()).hexdigest())
blocks = hashlib.sha256()
with open("series.nii.gz", "rb") as stream:
    assert hashlib.file_digest(stream, "sha256").hexdigest() == "b35402d3f05a27cdb04850cf6813fef4d86c247d393fd1ba14467c7d81558a3f"
with open("series.nii.gz", "rb") as stream:
    while chunk := stream.read(1024**2):
        blocks.update(hashlib.sha256(chunk).digest())
print(blocks.hexdigest())
```

The `visibleMS` checkpoint reads back a verified pixel after two animation
callbacks while the response is still arriving. Byte counts measure body
bytes reaching the monitor, excluding transport and browser buffering.
The clock includes network setup, digest checks and decompression.
Each run measures one cancellation and one completion. Do not derive
percentiles or deployment budgets from it. Use the controlled procedure
below for repeated measurements.

## Correctness first

Both commands verify the SHA-256 of the bytes received for each encoding.
A changed ETag and a damaged gzip CRC must reject without leaving a usable
selection or canvas. Positive cases check an axial pixel, click it using the
browser mouse, and verify the stored location, world coordinates, intensity
and linked sagittal pixel. Selection must survive completion and a seek to
the last frame. Each case gets a fresh viewer.

The little-endian int16 NIfTI-1 series measures 32 × 40 × 24 × 8. The
header takes 352 bytes and each frame takes 61,440 bytes. The sform reflects
stored X. The marker at (8, 10, 12) maps to (92, 0, −3) mm and has intensity
`1700 + 300t` at zero-based frame `t`. The remaining values come from a
seeded generator. With a fixed [0, 4096] grayscale window, the marker lies
above background and changes at every frame.

The server waits 8 ms before each write of up to 16 KiB. This limits long
responses to about 2 MiB/s before timer and protocol overhead. The server
disables caching and reports payload bytes written, excluding HTTP headers
and framing. Loopback transport cannot reproduce wide-area latency or loss.

| Case | Transfer and verification |
| --- | --- |
| `paged` | The host supplies a known length and strong ETag to `createSnapshotReader`. Every read uses a single byte range and `If-Match`. The viewer budget allows one cached frame plus one staging range. After visiting frame seven, the server holds frame six after 16 KiB. Seeking to frame one must reject the interrupted operation, close its response and display frame one. |
| `gzip` | A single chunked HTTP response supplies `.nii.gz` bytes directly to `viewer.load(response.body, { compression: "gzip" })`. The server omits HTTP content encoding and length. It holds the tail after 128 KiB until the first frame and click are verified. The viewer must validate the trailer before full readiness. |

## Interpret the report

Check the exit code, `status` and `failures` first. The quick command stops
after `correctness`. The full run then alternates transfer order for 20
measured repetitions of each case. Raw `samples` include request offsets,
byte counts, observed cancellations and browser long-task durations where
supported. The payload and build hashes, browser, OS, CPU, viewport, device
scale and network settings identify the experiment.

The `summaryMS` times use the browser clock. Header, preview, first visible
slice, release and ready are offsets from the request start. The preview
event follows the first provisional draw. The visible check waits for two
animation callbacks and reads the canvas. Click and seek durations include
verification of the new raster. Cancellation measures the time from the
superseding command to rejection of the interrupted seek. Replacement measures
the same command through the verified frame. Gzip readiness includes the
deliberate wait for interaction. Paged readiness means frame zero is resident.

## Playback

Each target rate of 1, 2, 5 and 10 fps gets three independent paged runs.
Each starts on frame zero and stops on frame seven. For each selection the
benchmark records elapsed time and checks the linked pixels on the next
animation callback. `lagMS` measures how late that verification was relative
to the requested frame deadline. `intervalMS` measures elapsed time since the
previous verified frame, starting from the play command. `deliveredFPS` uses
the number of verified advances divided by the sum of play durations.
`dropped` counts skipped frame indices among the 21 requested advances.
Physical monitor presentation and compositor drops remain unmeasured.

Summaries report medians and nearest-rank p95 values. A p95 with fewer than
20 observations is null. Compare repeated runs under the same conditions
before attributing a change to the viewer. See the [in-memory and WebGL2
benchmarks](benchmark-viewer.md) for complementary measurements.
