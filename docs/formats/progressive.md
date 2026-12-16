# Reading NIfTI images within a memory budget

Both [readers](../../src/geometry/progressive.mts) accept the same uncompressed
[single-file NIfTI-1 and NIfTI-2 encodings](nifti-codec.md). They require a
usable spatial transform with known units. Use the in-memory decoder for
index-only data. The classic viewer has a separate NIfTI-1 loader.

| What you need | Use | What stays in memory |
| --- | --- | --- |
| Jump to a frame or inspect slices in a large scan | `openNiftiSeries` | Requested raw pages up to a fixed limit |
| Show a preview and finish a forward-only transfer | `loadProgressiveNifti` | All raw image bytes by completion |
| Sample a file the host already has in memory | `decodeNifti` | A borrowed view of the original bytes |

## Read just the selected slice

The host supplies an immutable snapshot and its exact size in bytes. Each
read must return a `Uint8Array` of exactly the requested length, with no
content encoding. For a browser File named `file` the adapter can be as
small as this.

```js
import { openNiftiSeries } from "@brainbrowser/geometry";

const reader = {
  size: file.size,
  async read(offset, length, signal) {
    signal.throwIfAborted();
    return new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  }
};
const controller = new AbortController();
const options = {
  signal: controller.signal, maxBytes: 3 * 1024 ** 2, chunkBytes: 1024 ** 2
};
const series = await openNiftiSeries(reader, options);
try {
  const frame = series.frames - 1;
  await series.loadSlice(frame, 0);
  const point = { space: "storedVoxel", xyz: [0, 0, 0] };
  console.log(series.sample(point, frame), series.cachedBytes);
} finally {
  series.dispose();
}
```

Opening reads only the header. Frames and stored Z slices are zero-based.
One slice and a transfer must fit. Use `loadFrame(t)` when a whole frame
fits in `capacityBytes`. Requests run one at a time. Explicit loads refresh
the least-recently-used page order. Sampling is synchronous and never starts
I/O. A missing page or an outside point returns `null`. Use
`isResident(t, k)` to check availability before interpreting a gap.
Await each load and consume its samples before requesting more pages.
An oblique plane or a time series may span many pages.

Pages divide frames evenly. `cachedBytes` counts resident image bytes.
`maxBytes` covers page buffers including any being filled and one range
in flight. Slots are reused. Disposing clears the cache and invalidates
pending work. Abort the controller to also signal the host transport.
The host owns authentication, stable revisions, retries and cleanup.
For HTTP check 206, exact Content-Range and length, and pin the resource
revision for every read. See the [local adapter](../../examples/review/remote.mjs).

## Preview a sequential transfer

```js
import { loadProgressiveNifti } from "@brainbrowser/geometry";

const image = await loadProgressiveNifti(reader, {
  ...options, maxBytes: 512 * 1024 ** 2, maxPreviewBytes: 8 * 1024 ** 2,
  onPreview(first) {
    console.log(first.sample({ space: "storedVoxel", xyz: [0, 0, 0] }, 0));
  }
});
```

For a multi-frame file the callback receives frame zero if the header,
padding and first frame fit `maxPreviewBytes`. Further reads wait for it
to finish. Zero disables the callback. A single frame is the final image.
The loader validates the full budget before transfer, then allocates raw
blocks of up to 8 MiB as needed. Keeping only the preview retains just
frame zero. The completed image supports synchronous access to every voxel.

The budget must fit both the header phase and the payload plus the largest
payload read. Header reading starts with 352 bytes and a range of up to
352 bytes. Expanding a NIfTI-2 header needs 544 + 352 bytes. Budgets exclude
host allocations, larger backing buffers, garbage collection delays,
JavaScript bookkeeping and rendering. A host can provide a sequential
decompressor with an exact uncompressed size and its own limits, as in
the [gzip test](../../test/progressive-stream.test.mjs). Random reads need a
seekable uncompressed source or an indexed host adapter.

## Reproduce the measurements

In the [review example](../guides/review.md), load the same 1,472-byte image on
demand and in preview mode. The first 632 bytes suffice to inspect a frame.
The [series tests](../../test/series.test.mjs) also check explicit file offsets
in the repository's structural and functional images.

```sh
npm run build:geometry --prefix test
node test/benchmark-progressive.mjs volume
node test/benchmark-progressive.mjs series
node test/benchmark-progressive.mjs paged
node --expose-gc test/benchmark-retention.mjs
```

One local Node 24 run used a 1 MiB range buffer. The [benchmark](../../test/benchmark-progressive.mjs)
traverses every frame, so both 4D runs transfer 251,658,592 bytes in total.
First-frame transfer was 2,097,504 bytes in each. Process RSS includes
the runtime. It varies across runs and is separate from the reader budget.

| Case | Payload | Resident image at completion | Peak process RSS |
| --- | ---: | ---: | ---: |
| Single 256³ volume | 32 MiB | 32 MiB | 77.7 MiB |
| Sequential 128 × 128 × 64 × 120 | 240 MiB | 240 MiB | 288.8 MiB |
| Same 120 frames on demand | 240 MiB | 2 MiB | 49.8 MiB |

The separate [retention check](../../test/benchmark-retention.mjs) forces Node
garbage collection after dropping the host and full image. A 256 KiB preview
of its 32 MiB image retained 256 KiB. Disposing its series retained zero
image bytes. Treat this as a diagnostic for the tested runtime.
