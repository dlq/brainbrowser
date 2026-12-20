# Match a cutaway to the displayed slices

On the public site, choose **3D cutaway** in [Examples](examples.md).
Drag to rotate the brain. Move a crosshair in any slice to move the cut,
or choose another corner to expose it from a different angle. **Cutaway**
toggles the cut without changing the camera. **Reset view** restores the
starting position. If WebGL2 is unavailable, you can still use the slices.

## Compare cut planes locally

The public example follows the displayed slices. To compare both plane
settings, start the separate developer demo with `npm run review` from
[a configured checkout](../../CONTRIBUTING.md#set-up-a-checkout).

In the [volume demo](http://127.0.0.1:8011/viewer/) select a corner in
**Cutaway**, then change **Cut planes** between **World axes** and **Slice
axes**. Try an oblique image to see the difference. Changing the axes keeps
the current camera and selected voxel.

Choose the three half-spaces by sign in right, anterior, superior (RAS)
order. A positive sign selects right, anterior or superior. A negative sign
selects left, posterior or inferior. The [WebGL2 renderer](../../src/viewer/volume3d.mts)
removes a sample only when all three signed distances from the selection
are strictly positive. A ray lying in a plane stays visible with either
cut direction. For a parallel ray the shader treats a screen offset within
the float32 projection error as on the plane. Crossing rays keep the
strict sign test. Rotating the camera and changing the 2D display
convention leave the planes fixed. Moving the crosshair moves the planes.

| `cutawaySpace` | Plane through the crosshair | Example use |
| --- | --- | --- |
| `"worldMM"` (default) | Constant world R, A or S coordinate | Comparing anatomy across physical grids |
| `"rasVoxel"` | Constant index on an oriented voxel axis | Exposing the three displayed native slices |

The spaces agree for axis-aligned grids, including reflected and permuted
axes. With shear, a point one voxel left and two voxels superior can be
0.5 mm to the right in world space if each superior step adds 0.75 mm to R.
The point is therefore eligible for a right cut in world space and a left
cut in voxel space. The native option uses the [geometry mapping](../../src/geometry/voxel-geometry.mts).
When that mapping is ambiguous, an active native cut fails with a volume
error and the viewer returns to slices. An invalid saved cut is rejected
before changing the session.

## Port a host control

The [reference webview](https://github.com/dlq/bids-explorer/blob/6f050996f27edf9092c93c5e128dd1a4db0244a9/src/webview/niftiClient.ts#L253-L274)
sets three clipping planes in RAS texture coordinates. For an oriented
axis with length `N`, voxel centre `i` has fraction `(i + 0.5) / N`.
Subtracting the selected fraction cancels the half-voxel offset. Multiplying
by the positive length preserves the sign. This gives the native voxel
predicate when the renderers agree on the affine and signed axis order.
Check those assumptions on new images, especially near orientation ties.

The example uses the reference's initial corner and 35° elevation. For a
different corner, replace the three signs. The camera yaw from
`faceOctant` is the negative of the reference azimuth modulo 360°.
Its default pitch points down the exact diagonal at about 35.264°.

```ts
import type { Octant } from "@brainbrowser/viewer";
import { faceOctant } from "@brainbrowser/viewer/volume3d";

const corner: Octant = [1, 1, 1];
const active = await viewer.setVolume("alongside", {
  cutaway: corner,
  cutawaySpace: "rasVoxel",
  camera: { ...faceOctant(corner), pitch: 35 * corner[2] }
});
```

Use `"only"` for a standalone volume. Set `cutaway: null` for the full
volume. Omitted settings persist while 3D stays active. Explicitly set
`cutawaySpace: "worldMM"` to return to world planes. Capturing a session
preserves native cuts and keeps the original JSON shape for world cuts.
Readers predating native cuts reject the additional field.

## Reproduce the checks

The [default browser test](../../test/verify-volume3d.mjs) verifies the
rendered intensities for all eight choices on a sheared, permuted and
reflected grid. It checks a pick, moves the selection and reverses the
camera. It also checks a 1 mm marker on parallel rays at the cut and
one millionth of a voxel on either side. The [session tests](../../test/cutaway.test.mjs)
also run without a GPU.

The [optional comparison](../../test/compare-cutaways.mjs) takes the local
`dist/index.js` from `@niivue/niivue@0.69.0`. It validates the file hash
before loading it into an isolated browser page. After [setup](../../README.md),
run from the repository root with a trusted local copy.

```sh
npm run build:viewer --prefix test
node test/compare-cutaways.mjs /path/to/niivue/dist/index.js
BROWSER_ENGINE=webkit node test/compare-cutaways.mjs /path/to/niivue/dist/index.js
```

Each run reads both programs' WebGL uniforms on three 5 × 7 × 9 scalar
fixtures. At two crosshair positions and eight corners per grid, compare
9,216 off-plane voxel classifications and 48 world ray directions. Exactly
1,152 classifications should be clipped. The maximum absolute difference
per unit direction component must be below 10⁻⁵. The comparison excludes
samples on a plane, where clip interval endpoints and floating-point
rounding matter. BrainBrowser checks its own boundary policy separately.
This verifies plane placement and camera direction. Transfer functions,
interpolation, projection scale, gestures and display timing remain
renderer-specific. Validate the final controls in the host application.
