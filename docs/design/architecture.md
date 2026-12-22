# Architecture and public contracts

[Current status](../../PLANS.md) · [Baseline assessment](../research/README.md)

The [headless geometry package](../../src/geometry/README.md) and
[DOM viewer](../../src/viewer/README.md) are private, separately installable
ES modules. The viewer contains the core and exposes it under `./geometry`.
Use the [review example](../guides/review.md) for multi-source workflows.
The classic scripts and workers remain available. See the
[code audit](../audit.md) for the refactor and compatibility evidence.

## Ownership and dependencies

Follow a [measurement](positioning.md) from a host source to a displayed
value. The source revision, frame, coordinate space, transform and stored
position identify the sample. A camera move must leave that identity intact.

| Start here | Owns | Boundary |
| --- | --- | --- |
| [Geometry](../../src/geometry/index.mts) | Geometry, units, transforms, sampling and records | Pure measurement works without a browser, network or renderer |
| [Input](../../src/viewer/input.mts) | Format selection, browser files and host-provided sources | Hosts own authorization and the immutable source revision |
| [Progressive access](../../src/geometry/progressive.mts) | Read queue, page layout and cache | A seek can cancel its own request. Disposal ends the series |
| [Viewer](../../src/viewer/index.mts) | Selection, navigation, loading, playback and event subscriptions | One independent session per mount |
| [Panels](../../src/viewer/panels.mts) | Slice and volume lifetimes, focus, fallback and PNG composition | Retain the working display until its replacement is valid |
| [Slices](../../src/viewer/slices.mts) | Canvas 2D rendering, tile layout, labels and picks | Windowing and mirroring affect display only |
| [3D controls](../../src/viewer/volume3d.mts) | Camera, crosshair and keyboard interaction | Load on demand. The [renderer](../../src/viewer/volume-renderer.mts) owns WebGL2 resources |
| [Surface adapter](../../src/viewer/surface.mts) | Mesh attributes, scalars, markers and picks | The host supplies Three.js and the scene |
| [Classic viewers](../../src/brainbrowser/) | Global scripts, callbacks, workers and header-order indices | Retain matching bundles and external worker URLs |

BIDS indexing, metadata inheritance, access policy and portal navigation
stay in the host. The [embedding guide](../guides/embedding.md) shows how
to load the installed viewer in a restricted origin.

## Module boundaries

Run `npm run test:boundaries` after setup. The same checks run under
`npm run test:unit` and in browser CI. The [policy](../../module-boundaries.json)
lists the allowed package directions, private imports, lazy 3D modules
and classic namespaces.

- Geometry builds without the DOM or viewer. When two files need the
  same type, define it in the lower-level module and re-export it from
  the original public entry. The [source check](../../test/architecture/typed.mjs)
  includes type references, re-exports and literal dynamic imports in
  cycle detection. It rejects computed imports and outside dependencies.
- The viewer imports public geometry subpaths and can use the geometry
  root for types. The private [viewer interface](../../src/geometry/viewer.mts)
  shares six helpers. Only input reads the MGH implementation directly.
  Only slice layout reads sampling directly, keeping the standalone slice
  path independent of stream and volume helpers. The viewer state module
  shares the private record-field validator; the two viewer input modules
  share the private [input wait](../../src/geometry/input-wait.mts). Hosts
  use package exports; they do not import these private helpers.
- Panels load the 3D controller with `import()`. The renderer and ray
  code stay behind it. The surface adapter takes its scene from the host.
  The [embedding test](../../test/verify-embedding.mjs) checks actual requests.
- The [classic check](../../test/architecture/classic.mjs) isolates the two viewer
  namespaces, the shared core, workers and optional DICOM plugin. It checks
  direct global references in first-party scripts. Vendor implementations
  and values passed indirectly through host callbacks are outside its scope.

When adding a dependency, check whether the code belongs in the host or
whether a shared type can move down a layer. If a boundary really changes,
update the policy and its [tests](../../test/architecture/typed.test.mjs) together.

## Trace a viewer action

Start in [createViewer](../../src/viewer/index.mts), rather than the
renderer, when following a host request or event.

| Action | Follow these calls | Check the contract |
| --- | --- | --- |
| Host loads a scan | `load` → `readImage` in [input.mts](../../src/viewer/input.mts) → a geometry decoder → `show` → `redrawAndPublish` | A preview can publish before the full image is ready; a superseded load cannot publish again. |
| Host moves to another frame | `setFrame` → `move` → `navigate` → `applyFrame` → `commitSelection` | A paged series must finish loading the requested frame before the selection changes. |
| Host restores a finding | `restoreFinding` → [prepareFindingRestore](../../src/viewer/state.mts) → `navigate` | Check the source and grid before seeking, then verify the sampled value before publishing. |
| A draw or callback fails | `editViewWithRollback` / `recover` → `draw` or `failLoad` | Restore the previous view unless a newer host edit has superseded it. |
| Host unmounts | `dispose` → `clearImage` | Invalidate the load and navigation, release owned readers and panels, and remove mount-owned handlers. |

Three identities prevent stale work from becoming visible:

- The load ID tags events and changes on each new load or disposal.
- The navigation revision distinguishes requests within a single load.
  A frame seek, reset or restore can supersede an earlier operation
  without changing the load ID.
- The published selection object is the last successful measurement and
  readout. It can remain visible while a paged seek evicts its buffers.

These are separate from the event subscription lifetime. Abort handlers and
selection listeners can call the viewer again synchronously, so checking
only after an `await` is insufficient. Keep the identity checks around
those callbacks and retain the rollback boundary for display edits.
For host source failures, see the [input tests](../../test/viewer-input.test.mjs)
and [snapshot tests](../../test/progressive-stream.test.mjs). For viewer
lifetimes and selections, use the [browser checks](../../test/verify-viewer.mjs).

## Coordinate contract

Keep stored indices zero-based at voxel centres. Preserve dimensions, strides and the original 4 × 4 affine A. World points use a declared anatomical frame and units. Normalize convertible units to mm and retain source units and provenance. Expose both forms, codes, selected form and disagreement. Prefer valid sform, then valid qform by default, allow explicit selection and disclose fallback. With missing units or no valid transform, permit index inspection and disable unsupported physical navigation. Do not label arbitrary scanner space as registered template space.

Define a signed permutation P from oriented RAS indices to stored indices. For each reversed stored axis use dimension − 1 − index. Map orientation with a one-to-one axis assignment over the normalized basis, report ambiguous ties, and keep the original oblique/sheared transform for physical positions. An orientation permutation alone does not resample oblique data into anatomical planes. Document native versus resliced planes. Use world = A P ras and ras = inverse(P) inverse(A) world. Retain fractional coordinates through transformation. Round only for nearest-voxel sampling, specify half ties toward increasing index and return out-of-bounds explicitly. Reject nonfinite or ill-conditioned inverses with diagnostics.

The viewer selects the nearest stored voxel and a frame. Derive world, oriented readout, display pixels and 3D planes from that snapshot. Display mirroring changes the forward and inverse screen transforms only. Test the inverse for picking at every zoom and device scale. Preserve legacy header-order operations unchanged. Introduce space-tagged commands for new consumers. Keep world selection across different images only with compatible frames and units.

## Embedding

```ts
import { createViewer } from "@brainbrowser/viewer";

const viewer = createViewer(element);
const off = viewer.on("selection", snapshot => updatePanel(snapshot));
try {
  await viewer.load(source, { signal });
  viewer.setPosition({ space: "rasVoxel", xyz: [9, 17, 8] });
  await viewer.setFrame(3);
  viewer.setDisplay({ layout: "three", convention: "neurological" });
  showPlot(await viewer.sampleSeries({ signal, maxSamples: 4096 }));
} finally {
  // In a persistent UI, run this on unmount.
  off();
  viewer.dispose();
}
```

The [session API](../../src/viewer/index.mts) tags events with a load ID.
Display options, position and frame are independent of camera orientation.
The [state codec](../../src/viewer/state.mts) validates the saved selection,
Lightbox configuration and camera before attempting a restore. During preview,
use the available first frame and wait for readiness before capturing state.
Keep private paths and host error details out of exported records.

## Lifecycle ownership

| Resource | Owner | End of use |
| --- | --- | --- |
| Parent element, host controls, input buffers and credentials | Application | Unsubscribe host handlers, dispose the mount, drop borrowed data and revoke host URLs. |
| Slice canvases, resize observer, visibility and keyboard handlers | Typed viewer | Replacement releases image panels. `dispose()` also removes mount handlers and owned DOM. Repeated calls are safe. |
| Paged series opened by `viewer.load`, previews, signal probes and seeks | Typed viewer | Supersession, abort or disposal invalidates the generation and stops owned work. A caller-supplied decoded image remains borrowed. |
| Fetch, streamed body and immutable range provider | Shared boundary | Host supplies an abortable transport. Viewer cancels unfinished bodies and releases locks. Hosts close their files, credential scopes and sessions. |
| Playback timer and GL resources | Viewer and its volume module | Pause on page hide. Stop on replacement. Drop GPU resources when leaving 3D or disposing. |
| Surface scene, camera, renderer, lights and marker assets | Application | Dispose adapter-owned geometry and materials through the adapter. Release host assets separately. |
| Classic workers, listeners, draw loops and object URLs | Classic viewer | Dispose the instance. Keep shared script configuration and host intervals under host control. |

The [decision records](decisions.md) explain these boundaries.
[Two independent mounts](../../test/verify-embedding.mjs) exercise them under
a restrictive content security policy.

## Resource and data flow

1. Each load gets a new ID. Superseding a load revokes the previous
   preview and cancels owned reads. A stale completion cannot publish
   a selection.
2. The [codec](../../src/geometry/nifti-codec.mts) validates the header,
   data type, dimensions and byte ranges before allocation. A paged
   source supports repeatable reads. An ordinary gzip stream decodes
   sequentially. The [progressive guide](../formats/progressive.md)
   explains memory budgets and the first-frame preview.
3. A successful seek commits its frame and position together. During
   display changes the viewer keeps the last usable selection. If a draw
   fails, recovery redraws that selection or clears an unusable image.
4. During a 3D failure the panels restore slices and their focus. A
   missing frame must be reloaded before showing those slices. See the
   [failure tests](../../test/verify-volume-failures.mjs).
5. Disposal is synchronous and idempotent. It invalidates callbacks and
   releases owned data and controls. An underlying host transfer may
   outlive cancellation if the host ignores its signal.

## GPU rendering

The optional renderer uploads one frame and its registered tint when
present. The [ray module](../../src/viewer/volume-ray.mts) holds the
shader sources and projection math. The CPU sampler remains available
for values and [independent ray checks](../../test/verify-volume3d.mjs).

The [octant cut](../guides/cutaway.md) removes a point only when all
three signed distances from the crosshair are positive. The boundary
planes remain visible. The host chooses world or oriented voxel axes.
Camera rotation and display mirroring preserve the selection.

Surface rendering has its own lifetime. Compare vertex identity, opacity,
layer order, depth picks and annotations using the
[classic and modern scenes](../../test/verify-modern-surface.mjs).
