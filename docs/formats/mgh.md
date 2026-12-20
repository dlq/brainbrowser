# FreeSurfer volumes and cortical coordinates

[Scalar reader](../../src/geometry/mgh.mts) · [Linking surfaces](../guides/surface-link.md) · [Reconstruction check](../../test/registration/README.md#individual-cortical-surfaces)

The public example uses a [prepared mesh and NIfTI volume](../../examples/scans/README.md).
To open your own `.mgh` or `.mgz`, pass the file to the
[installed viewer](../guides/installation.md#install-in-your-app) with
`format: "mgh"`. A gzip signature alone cannot identify the image.

```ts
import { createViewer, readScalarImage } from "@brainbrowser/viewer";
import { createSurfaceLink } from "@brainbrowser/viewer/geometry";

const viewer = createViewer(element);
// Passing the literal format preserves the MghImage type and surfaceToWorld.
const image = await readScalarImage(file, { format: "mgh" }); // .mgh or .mgz
const link = createSurfaceLink({ vertices, values: thickness }, image, {
  registration: { surfaceToWorld: image.surfaceToWorld }, maxDistanceMM: 2
});
const point = link.probeVertex(vertexID);
await viewer.load(image);
if (point.linked && point.worldMM) {
  viewer.setPosition({ space: "worldMM", xyz: point.worldMM });
}
```

For uncompressed bytes, `decodeMgh(bytes)` in the geometry package also
returns an `MghImage`. Use vertices in the matching reconstruction's
**surface RAS** frame. An
inflated display mesh, scanner coordinates, another subject's surface or
a mesh already transformed by the host requires a different mapping. Keep
original vertex IDs and thickness values together. Each hemisphere has its
own vertex numbering. Multiple surface points can map to one voxel.

## What the matrices mean

[FreeSurfer's coordinate guide](https://surfer.nmr.mgh.harvard.edu/fswiki/CoordinateSystems)
distinguishes the physical scanner frame from the centred frame used for
surface points. Given a voxel column vector `p`, volume dimensions `n`,
spacing `d`, direction matrix `M` and scanner centre `c`, the world point is
`c + M diag(d) (p - n/2)`. Using `(n-1)/2` would shift the grid by half a
voxel. The centre in the header may be far from the scanner origin.

- `image.transform.affineMM` maps stored voxel centres to scanner RAS mm.
- `image.surfaceToWorld` maps surface RAS mm to scanner RAS mm. It equals
  `vox2ras × inverse(vox2ras_tkr)`. Its linear columns are the negated first,
  third and negated second columns of `M`, in that order. Its translation is
  `c`. The spacing cancels between the two mappings.
- The [asymmetric test](../../test/mgh.test.mjs) uses dimensions (3, 4, 5),
  spacing (2, 3, 4) and centre (11, −7, 10) mm. Stored (1, 3, 2) corresponds
  to surface (1, −2, −3) mm and scanner (9, −8, 7) mm. Frame one has value 34.

## Input contract

The [MGH format description](https://surfer.nmr.mgh.harvard.edu/fswiki/FsTutorial/MghFormat)
defines a 284-byte header and optional trailing scan information. The typed
reader supports big-endian version 1 and requires explicit, invertible
scanner geometry and positive spacing. It rejects unsupported types and
incomplete payloads. Time intervals are unspecified. Multiple frames can
represent different scalar components.

| Type | Representation |
| --- | --- |
| 0 | Unsigned 8-bit |
| 1 | Signed 32-bit |
| 3 | Float32 |
| 4 | Signed 16-bit |

`decodeMgh` borrows a byte view, including its byte offset, and reads
samples on demand. Keep the bytes unchanged while using the image.
For MGZ a host decoder must enforce its own decompression limits and
validate gzip EOF before passing the result to `decodeMgh`. The viewer's
sequential reader handles local MGZ decompression. The classic loader
remains available with its historical fallback for missing geometry.
It preserves singleton spatial axes and treats a zero frame count as one
volume for legacy files. The typed reader requires a positive frame count.

For streams, blobs and range readers, set `maxBytes` to cover the header,
payload and one staging chunk of `chunkBytes`. Total decoded bytes,
including discarded footer data, must also fit `maxBytes`. The header
event's `totalBytes` counts the header and samples only. Set
`maxCompressedBytes` separately for MGZ. The reader retains the full
sample array in blocks as it arrives and checks gzip completion before
display. Pass `compression: "gzip"` for compressed remote bytes. Use
sequential mode and omit NIfTI-specific form and preview options.
