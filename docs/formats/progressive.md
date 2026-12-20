# Reading NIfTI images within a memory budget

The public fMRI example streams a gzip file in [one HTTP response](#one-http-response).
It can show frame one early but keeps all eight frames once loading
finishes. If the full scan will exceed your budget, start with
[reading a selected slice](#read-just-the-selected-slice).

The [paged and sequential readers](../../src/geometry/progressive.mts) accept the same uncompressed
[single-file NIfTI-1 and NIfTI-2 encodings](nifti-codec.md). By default they require a
usable spatial transform with known units. Set `allowIndexOnly: true`
for stored-index inspection when a physical location is unavailable.
The typed viewer enables this mode. It leaves missing coordinates null. The classic viewer has a separate NIfTI-1 loader.

| What you need | Use | What stays in memory |
| --- | --- | --- |
| Jump to a frame or inspect slices in a large scan | `openNiftiSeries` | Requested raw pages up to a fixed limit |
| Read a voxel trace through a long scan | `series.sampleSignal` | The page cache and a capped list of frame/value pairs |
| Show a preview and finish a forward-only transfer | `loadProgressiveNifti` | All raw image bytes by completion |
| Consume plain bytes without a known size | `loadNiftiStream` | Sequential image blocks and bounded chunks |
| Seek across independently compressed gzip members | `createIndexedGzipReader` and `openNiftiSeries` | Size index, requested range, decoder and page cache |
| Stream a gzip member without a known decoded size | `loadGzipNifti` | Sequential image blocks, transfer buffers and the host decoder |
| Sample a file the host already has in memory | `decodeNifti` | A borrowed view of the original bytes |

## Read just the selected slice

The following examples use the [installed viewer](../guides/installation.md)
and its bundled geometry module.

The host supplies an immutable snapshot and its exact size in bytes. Each
read must return a `Uint8Array` of exactly the requested length, with no
content encoding. For a browser File named `file` the adapter can be as
small as this.

```js
import { openNiftiSeries } from "@brainbrowser/viewer/geometry";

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
fits in `capacityBytes`. To abandon a single seek, pass an optional
signal to `loadFrame(t, signal)` or `loadSlice(t, k, signal)`. A seek
uses the same cancellation rules as a [voxel trace](#pin-a-remote-scan-and-read-its-signal).
Cancellation still takes effect when the next queued read starts, before
the current request settles. A host can pass any abort reason, including
`null`. Check `signal.aborted` before relying on an error's properties.
Requests run one at a time. Explicit loads refresh
the least-recently-used page order. Sampling is synchronous and never starts
I/O. A missing page or an outside point returns `null`. Use
`isResident(t, k)` to check availability before interpreting a gap.
Await each load and consume its samples before requesting more pages.
An oblique plane or a time series may span many pages.

Use `await series.readVoxel(point, frame, signal)` for a single measurement
without loading a whole page. It uses the nearest stored voxel, reads only
the scalar bytes on a cache miss and leaves the page order unchanged.
The frame is required and the signal is optional. Out-of-bounds locations
or frames reject. A nonfinite measurement returns `null`. For example,
on a 5 × 7 × 4 int16 series with a 352-byte header, stored voxel (1, 2, 3)
in frame 3 is at byte 1424. With a two-byte or larger staging range,
this lookup needs one two-byte request when that page is absent.

Pages contain whole stored slices and never cross a frame boundary.
`pageBytes` is the maximum page size. A frame's last page can be shorter.
For example, a 65,537-slice image with one byte per slice and 32 KiB
transfers needs just three reads for a frame, including its final byte.
`cachedBytes` counts the actual resident image bytes. `maxBytes` covers
page buffers including any being filled and one range in flight.

The cache holds at most 4,096 pages to bound the extra memory used by
its index. When necessary, a page spans several transfers so a frame
that fits alongside a range can still load in full. Replacing a page
can evict several shorter pages. A partial read never publishes a new
page. Disposing clears the cache and invalidates pending work. Abort the
controller to also signal the host transport.
The host owns authentication, stable revisions, retries and cleanup.

## Pin a remote scan and read its signal

Get the exact size and strong ETag of one authorized, uncompressed file
from the host. Preserve the quotes around the entity tag. The
[HTTP adapter](../../src/geometry/stream.mts) supplies Range and If-Match
to the host's request function. It checks the 206 response, exact
Content-Range, ETag, content encoding and returned byte count. A mismatched
response never enters the page cache. To switch revisions, dispose of the
old series and open a new one with fresh metadata. Cross-origin servers
must allow these request headers and expose the response metadata.

```js
import { createSnapshotReader, openNiftiSeries } from "@brainbrowser/viewer/geometry";

const snapshot = createSnapshotReader({
  size, etag,
  request(headers, signal) { return fetch(url, { headers, signal }); }
});
const series = await openNiftiSeries(snapshot, {
  signal: lifetime.signal, maxBytes: 16 * 1024 ** 2, chunkBytes: 256 * 1024
});
const probe = new AbortController();
try {
  const point = { space: "storedVoxel", xyz: [1, 2, 3] };
  const samples = await series.sampleSignal(point, { maxSamples: 256, signal: probe.signal });
  console.log(samples[0].frame, samples[0].value);
} finally {
  series.dispose();
}
```

Here `lifetime` is the host's controller for the series. Call `probe.abort()`
to cancel just the trace, including queued work, without closing the series.
Aborting a queued frame or probe removes it immediately. Surviving requests
keep their original order. A snapshot read rejects even if the provider
has yet to return headers. If a response arrives later the reader cancels
its body. Even a stalled read releases its lock on cancellation.

Aborting the series rejects pending and queued work with the lifetime
signal's reason. The closed handle releases the host reader and signal.
Calls made after the abort fail as disposed. To retry, open a new series.

Forward the signal supplied to `read` to the underlying transport. With
plain native signals in the same realm and `AbortSignal.any` available,
each seek or trace gets one signal combining the operation and series
lifetimes. Aborting the series stops the transfer and leaves the caller’s
probe controller unchanged. For custom signals, signals from another
realm or older runtimes, the provider receives the operation signal
unchanged. In those cases the host must link it to the series lifetime
to stop the underlying transfer on either event.

In-memory providers can return thousands of already-resolved promises
without giving a keyboard event or abort timer a chance to run. In hosts
with `setTimeout` and `clearTimeout`, the reader gives the host a turn
every 1,024 range requests or page hits. A response body, compressed input
and decoded stream each count their own chunks at the same interval.
These are work counts per reader, not time guarantees. A host without
timers must supply its own scheduling through the reader or decoder.

The reader resolves one voxel centre before the first request. It returns
all frames up to the cap. For longer scans it samples evenly across the
original frame indices, rounding ties up. A cap of one selects frame zero.
Nonfinite values become `null`. Uniform sampling can miss short spikes.
Use all frames and the [temporal envelope](../guides/inspection.md) when
extrema matter. A cache miss normally costs one scalar range per selected
frame. If even one scalar exceeds the allowed transfer size, the reader
assembles just that scalar in smaller ranges. It refuses an insufficient
scratch budget before evicting a displayed page. Budget the returned list
separately from the cache and allow for request latency.

## Preview a sequential transfer

```js
import { loadProgressiveNifti } from "@brainbrowser/viewer/geometry";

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
JavaScript bookkeeping and rendering.

## Stream gzip with separate size limits

Pass an async iterable of compressed bytes and a strict streaming decoder.
This Node 24 example uses the platform decoder with an existing input
stream named `compressed`. The host controls the transport and decoder,
including their buffering and cancellation.

```js
import { loadGzipNifti } from "@brainbrowser/viewer/geometry";

const image = await loadGzipNifti(compressed, {
  signal: controller.signal,
  maxCompressedBytes: 64 * 1024 ** 2, maxDecodedBytes: 256 * 1024 ** 2,
  maxBytes: 260 * 1024 ** 2, chunkBytes: 1024 ** 2, maxPreviewBytes: 8 * 1024 ** 2,
  decompress(input, signal) {
    return ReadableStream.from(input).pipeThrough(new DecompressionStream("gzip"), { signal });
  }
});
```

The host decoder must consume the input through EOF, validate the gzip
trailer and emit nonempty byte chunks no larger than `chunkBytes`.
The library limits compressed input, decoded output and the size declared
by the NIfTI header. It reserves room in `maxBytes` for one decoder output
chunk in addition to the sequential reader's budget. Host internals,
including read-ahead, remain outside that limit.

For a native `ReadableStream`, the geometry loaders release the reader
on success and cancel an unfinished read on failure or abort. This covers
both compressed input and decoder output, even if the next chunk never
arrives. For a custom async iterable, pass the same signal to its transport.
The loader calls the iterator's `return()`, which may have to wait for
the underlying producer.

Preview data is provisional. Clear it if the operation rejects. Completion
requires the exact payload, no extra decoded bytes and a clean decoder
end. The [stream tests](../../test/progressive-stream.test.mjs) cover
one-byte input, withheld tails, abort, changed revisions, overlong ranges
and a bad checksum after preview. Random access still requires an
uncompressed snapshot or an indexed host adapter.

## One HTTP response

A browser host can start a single fetch inside `viewer.load()` or
`readScalarImage()`. Use the signal supplied to the callback. The viewer
can then stop the request before headers arrive, during preview or after
a decoding error. The host chooses the URL, access policy and status checks.
This example assumes the body still contains gzip file bytes.

```js
const lifetime = new AbortController();
await viewer.load(async signal => {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error("Missing image body");
  return response.body;
}, {
  compression: "gzip", signal: lifetime.signal,
  maxCompressedBytes: 64 * 1024 ** 2, maxBytes: 260 * 1024 ** 2
});
```

The optional caller signal governs the image lifetime. Replacing the
scan or disposing the viewer stops the transfer without aborting the
caller's controller. If the host already has a response body, it can
still pass it directly. In that case keep the original fetch controller
and abort it on cancellation. Releasing a reader can leave the connection
open in Firefox while the server is waiting to send the rest.

If the bytes arriving at the application are already uncompressed, omit
`compression`. This includes transparent HTTP content decoding. Use a
[host-controlled transfer cap](../guides/benchmark-remote.md) as needed.
The viewer cannot limit host read-ahead or measure compressed wire bytes
after transparent decoding. The request body is consumed once and its lock
released even if the load fails. Pass only unused bodies. In a headless
client feed an async iterable of nonempty chunks up to `chunkBytes` to
`loadNiftiStream` for plain bytes or `loadGzipNifti` for gzip.

## Seek across independent gzip members

For a host that stores complete, separately gzipped blocks of one NIfTI
file, supply a trusted size index in storage order. Each member must decode
independently. The uncompressed concatenation must be exactly one image.
Bind the index and every compressed byte range to the same revision.

```js
import { createIndexedGzipReader } from "@brainbrowser/viewer";
import { createSnapshotReader } from "@brainbrowser/viewer/geometry";

const compressed = createSnapshotReader({
  size: index.compressedSize, etag: index.etag,
  request: (headers, signal) => fetch(url, { headers, signal })
});
const decoded = createIndexedGzipReader(compressed, index.members);
await viewer.load(decoded, { mode: "paged", signal, maxBytes: 4 * 1024 ** 2 });
```

Each entry is `{ compressedBytes, decodedBytes }`, with the gzip header and
trailer included in the first count. The adapter copies offsets into two
tables of 8-byte numbers, at most 1,000,001 entries each. It checks encoded
coverage at construction. Each read decodes just the contributing members
through their trailers and verifies the output lengths. Untouched members
remain unchecked. A bad trusted index can mislocate an untouched boundary.
Validate provenance before opening. Default limits are 8 MiB for each
encoded member, decoded member and requested range, with 64 KiB chunks.
The browser adapter splits native gzip writes at 4 KiB even when a
transport read is larger. Native decoder overhead and index tables
are additional to the series budget. Align
members with the expected access pattern to avoid repeated work.

An ordinary single-member `.nii.gz` remains sequential. The
[reader tests](../../test/viewer-input.test.mjs) verify a direct jump
from frame zero to frame three with only one frame resident and check
cancellation, inconsistent lengths and corrupt partial reads.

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

The default [retention check](../../test/benchmark-retention.mjs) forces Node
garbage collection in a separate process. Keep a handle alive after releasing
the host. A header callback deliberately captures a 32 MiB source. The check
requires that source to be collectible even while the disposed or aborted
handle remains reachable. Cache size alone would miss this leak. On Node 24,
the preview retained 256 KiB, the complete image retained 32 MiB, and both
disposed and aborted handles retained zero image bytes.

The check also stalls nine kinds of provider operations while the host
aborts with the scan itself as the reason. Plain NIfTI ranges, snapshot
headers and bodies, stream opening and reading, and range reads for MGH, MGZ,
compressed NIfTI and indexed gzip must release the source before the
provider responds. A weak reference verifies collection independently
of the byte count.

The same test stalls a transfer, cancels 32 queued frame and signal requests
and checks collection of their 1 MiB abort payloads before the transfer
resumes. It also verifies that the two surviving requests still read the
expected ranges in order.
