# Progressive NIfTI loading from a bounded reader

[loadProgressiveNifti](../src/geometry/progressive.mts) reads one image from a host-supplied snapshot. It validates the header and memory budget, reads frame zero, waits for the optional preview callback, then fetches the remaining frames. Both the preview and the result are [NIfTI geometry objects](nifti-volume.md) with the same spatial mapping.

The initial decoder accepts uncompressed, single-file NIfTI-1 with little-endian signed int16 samples, three or four dimensions, a 352-byte data offset, no extensions, a valid sform, no qform and known spatial units. It supports disabled scaling (slope 0) or identity scaling (slope 1 and intercept 0). It rejects other encodings, unsafe dimensions, truncated files and unexpected trailing bytes. Hosts can offer a different loader when needed.

## Host integration

The host supplies a byte count and `read(offset, length, signal)` returning a promise for exactly `length` bytes as a Uint8Array. The following example assumes the host has already opened a local browser File.

```js
import { loadProgressiveNifti } from "../build/geometry/progressive.mjs";

const controller = new AbortController();
const reader = {
  size: file.size,
  async read(offset, length, signal) {
    signal.throwIfAborted();
    return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  }
};
const point = { space: "storedVoxel", xyz: [1, 2, 3] };
const image = await loadProgressiveNifti(reader, {
  signal: controller.signal,
  maxBytes: 64 * 1024 * 1024,
  maxPreviewBytes: 8 * 1024 * 1024,
  chunkBytes: 256 * 1024,
  onHeader(info) { showExpectedFrameCount(info.frames); },
  async onPreview(first) { await render(first, point, 0); }
});
await render(image, point, image.frames - 1);
```

`onHeader` receives the three file dimensions, frame count, byte offset, frame byte size and total file byte size. Both callbacks are optional. An eligible multi-frame image invokes `onPreview` once with a single usable frame. No tail range is requested until the callback resolves. The host can wait for an actual paint if that matters. A single-frame scan only produces the final image.

Use a separate controller per load. Abort superseded loads and check the current load ID before publishing asynchronous host work. Aborting rejects pending reads and callbacks from the loader's perspective. The host must pass the signal to its transport to stop underlying IO when supported. If the tail fails, discard the provisional preview or mark it incomplete. A retained preview continues to reference the same allocation.

For HTTP, the host owns authorization and snapshot consistency. Validate the status, byte interval, total length, content encoding and revision on every response. Refuse full-file fallback and cap actual received bytes before buffering. A server returning the wrong same-length range cannot be detected by this decoder. The API also works with a provider that reads a single sequential stream and returns each requested interval.

## Budgets and copies

All three byte limits are required safe integers. `chunkBytes` must be positive. Only one range is in flight at a time. `maxPreviewBytes` is an eligibility limit on the header plus first frame. Passing zero or a smaller budget skips the preview without preventing full loading.

`maxBytes` bounds live image buffers owned by the decoder plus one requested range. Let H be 352, C the chunk limit, F one frame in bytes, and P all voxel bytes. The two phases use the following limits.

| Phase | Binary bytes |
| --- | --- |
| Parse header | H + min(C, H) |
| Fill image | P + min(C, max(F, P − F)) |

The loader checks each phase before allocating its destination. The header buffer is released after extracting numeric metadata. The final voxel buffer is reserved once before preview. The preview uses a first-frame view of that allocation, and the final image uses all of it. No second copy of the preview frame is made. These limits exclude host-side data, transport buffers retained by the provider, JS bookkeeping, garbage collection delays and rendering resources. A provider returning views into larger buffers must budget that backing storage separately.

The [automated checks](../test/progressive.test.mjs) exercise one-byte reads, real preview backpressure, signed values, late truncation, cancellation and budget boundaries. Build the geometry modules with `npm run build:geometry` from `test/`, then run `node --test progressive.test.mjs` in that directory.

## Measure transfer and memory

The [loopback demo](review.md) serves a 1,472-byte scan in exact HTTP ranges.
At 632 bytes the column control and all 35 preview pixels are usable. The
server delays the next range by 1.8 seconds. The [gzip test](../test/progressive-stream.test.mjs)
uses a host decompressor that withholds the rest of the compressed member
until the viewer has sampled frame zero.

Run the larger cases separately from the repository root after installing
the test dependencies. Allow space for the selected case plus Node itself.

```sh
npm run build:geometry --prefix test
node test/benchmark-progressive.mjs volume
node test/benchmark-progressive.mjs series
```

The [benchmark](../test/benchmark-progressive.mjs) generates signed ramps
into one reusable 1 MiB range buffer. It validates endpoint values, records
the bytes received at each step and samples memory before each range returns.
The process high-water mark includes the runtime, host and decoder. It can
exceed the decoder's working-set limit. The 120-frame case reserves the
full buffer before preview, even though only one frame has crossed the
reader boundary. The following figures are one local run with Node 24.24.0
on macOS arm64. Use the emitted JSON for machine-specific results.

| Image | Preview bytes | Total bytes | Ranges | Process peak RSS |
| --- | ---: | ---: | ---: | ---: |
| 256³, one frame | Final image only | 33,554,784 | 33 | 77.3 MiB |
| 128 × 128 × 64, 120 frames | 2,097,504 | 251,658,592 | 241 | 288.1 MiB |
