# Read scalar NIfTI-1 and NIfTI-2

To inspect a local `.nii` or `.nii.gz` file, choose **Open NIfTI** in
[the viewer](../../examples/consumer/index.html). The viewer handles
gzip decompression before decoding.

Use `decodeNifti` from the geometry module [included in the viewer](../guides/installation.md)
for a complete, uncompressed single-file image already in memory. The codec
borrows a `Uint8Array`, including a Node Buffer or a view into a larger buffer.
Keep its backing storage alive and unchanged while the image is in use.
Reading a value performs byte-order conversion and scaling on demand.

```js
import { decodeNifti } from "@brainbrowser/viewer/geometry";

const image = decodeNifti(bytes);
const first = { space: "storedVoxel", xyz: [0, 0, 0] };
const lastFrame = image.frames - 1;
const value = image.sample(first, lastFrame);
const location = image.locate(first);
```

The first stored axis varies fastest. Frames and voxel centres are zero-based.
The [coordinate contract](nifti-volume.md) applies to both versions. The
default selection prefers a valid sform and falls back to qform. To require a
specific form, pass `"sform"` or `"qform"` as the second argument. The qform
uses the stored quaternion, positive spatial spacing, translation and the
sign of qfac on the third axis. A zero qfac acts as +1.
Inspect [transform diagnostics](nifti-affine.md) before linking images.
Stored samples remain accessible when missing units or transforms make
`location.worldMM` unavailable.

## Frame times

Read `image.timing` from the typed reader, the classic NIfTI adapter or
a paged series. A regular rank-four time axis provides `stepSeconds` and
`offsetSeconds`. For zero-based frame `t` use
`offsetSeconds + t * stepSeconds`. The file can start before time zero.
Header seconds, milliseconds and microseconds are converted to seconds
using the [NIfTI time convention](https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h#L1158-L1203).

Timing is null for a 3D image, unknown or frequency units, or invalid
timing such as a nonpositive step. Retain frame numbers in those cases.
A playback rate controls presentation only. The host supplies any
irregular acquisition times, offsets relative to external events and
slice-specific timing. The [NiBabel reference](../../test/nifti-reference/README.md)
checks the 2.5-second interval in the repository's functional example.

## Supported inputs

Both byte orders are supported for rank 3 or 4 scalar images. The codec
follows the [NIfTI-1 header definition](https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h)
and the [NIfTI-2 field layout](https://github.com/NIFTI-Imaging/nifti_clib/blob/master/nifti2/nifti2.h).
The [NIfTI committee](https://nifti.nimh.nih.gov/nifti-2/) describes the
shared field semantics. The formats have different fixed header lengths,
magic bytes, numeric widths and field offsets.

| File scalar | NIfTI datatype code |
| --- | --- |
| Unsigned 8, 16, 32-bit | 2, 512, 768 |
| Signed 8, 16, 32-bit | 256, 4, 8 |
| Float 32, 64-bit | 16, 64 |

Values are JavaScript numbers. A zero slope disables scaling and ignores
the intercept. Otherwise the value is `raw * scl_slope + scl_inter`. Active
scaling fields must be finite. Unsigned 32-bit values retain their full
range. Floating-point NaN and infinity remain nonfinite. Check
`Number.isFinite(value)` for quantitative use. An out-of-bounds spatial
sample returns null. An invalid frame throws.

This reader rejects paired files, compressed input, colour, complex, 64-bit
integer and other unsupported voxel types. It requires an exact byte count,
a matching bit depth and a 16-byte-aligned image offset. It checks NIfTI-2
dimensions and offsets as signed 64-bit integers before converting to safe
JavaScript integers. The offset must leave room for the fixed header and
at least 16 more bytes if extensions are flagged. Extension bodies and padding
are skipped without parsing or exposing their contents.

## Inspect a header or page

For bounded reads, use the [progressive and on-demand readers](progressive.md).
Hosts with their own cache can also use the codec directly.

```js
import { niftiHeaderSize, parseNiftiHeader, createNiftiSampler } from "@brainbrowser/viewer/geometry";

const prefix = niftiHeaderSize(bytes.subarray(0, 4));
const header = parseNiftiHeader(bytes.subarray(0, prefix), bytes.length);
const { offset, frameBytes } = header.info;
const readFirstFrame = createNiftiSampler(header, bytes.subarray(offset, offset + frameBytes));
const firstValue = readFirstFrame(0);
```

The prefix includes four extension indicator bytes and totals 352 or 544
bytes. Supply the exact uncompressed file size independently of the prefix.
The parser checks sizes without allocating the declared image. The sampler
accepts a nonempty range of whole voxels from the payload. The host must
start it on a voxel boundary relative to `offset`. Index zero addresses the
first sample of the supplied range. A fractional or out-of-range index throws.

The [synthetic tests](../../test/nifti-codec.test.mjs) exercise both versions
and byte orders, conflicting transforms, signed and unsigned limits,
extensions, scaling, borrowed pages and invalid sizes.
