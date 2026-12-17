# Architecture and public contracts

[Current status](../../PLANS.md) · [Baseline assessment](../research/README.md)

The [headless geometry package](../../src/geometry/README.md) and
[DOM viewer](../../src/viewer/README.md) are private, separately installable
ES modules. The viewer contains the core and exposes it under `./geometry`.
Use the [review example](../guides/review.md) for multi-source workflows.
The classic scripts and workers remain available. The table records
ownership boundaries for both implemented and planned features.

## Ownership and dependencies

The [measurement workflow](positioning.md) guides these boundaries. A host should be able to reproduce a displayed value from the source identifier, frame, coordinate space, selected transform, sampling rule and stored indices. Keep that record independent of camera position, panel layout and renderer. Surface picks also need a mesh identifier, vertex or face reference and the explicit registration used for linking.

| Boundary | Owns | Constraints |
| --- | --- | --- |
| core | Immutable geometry, units, transforms, frame metadata, typed errors, sampling contracts | No DOM, network, GPU or application state |
| io | ArrayBuffer, typed view, Blob or supplied byte stream, validated headers, optional decompression and worker decoding | Depends on core. Respect view offsets and caller budgets |
| viewer | Session, selection, linked panels, events, frame scheduler, loading generations, resize and disposal | One instance per mount. No shared mutable defaults |
| slices | Canvas 2D rendering, picking, layout, plane labels, bounded tiles and export | Keep today's panel path behind an adapter |
| volume3d | Optional WebGL2 scalar renderer, camera, cutaway, GPU caches | Load on demand. No dependency on mesh renderer |
| surface | Existing mesh loaders, geometry, scalars, annotations and picking behind their own adapter | Separate worker assets and three.js migration |
| legacy | Script-global builds, callbacks, existing index order, example pages | Forward only tested operations. Publish a migration table |

A host supplies authorized data, budgets, optional worker URLs and a target element. BIDS indexing, metadata inheritance, archives, credentials, remote access, patient identity, UI text, save destinations and plot timing policy remain with the host. Support CBRAIN, plain pages and webviews through the same contract. Never infer registration from shared names. Require an explicit spatial relationship before linking layers.

## Coordinate contract

Keep stored indices zero-based at voxel centres. Preserve dimensions, strides and the original 4 × 4 affine A. World points use a declared anatomical frame and units. Normalize convertible units to mm and retain source units and provenance. Expose both forms, codes, selected form and disagreement. Prefer valid sform, then valid qform by default, allow explicit selection and disclose fallback. With missing units or no valid transform, permit index inspection and disable unsupported physical navigation. Do not label arbitrary scanner space as registered template space.

Define a signed permutation P from oriented RAS indices to stored indices. For each reversed stored axis use dimension − 1 − index. Map orientation with a one-to-one axis assignment over the normalized basis, report ambiguous ties, and keep the original oblique/sheared transform for physical positions. An orientation permutation alone does not resample oblique data into anatomical planes. Document native versus resliced planes. Use world = A P ras and ras = inverse(P) inverse(A) world. Retain fractional coordinates through transformation. Round only for nearest-voxel sampling, specify half ties toward increasing index and return out-of-bounds explicitly. Reject nonfinite or ill-conditioned inverses with diagnostics.

Keep continuous coordinates through transformation. The viewer selects the nearest stored voxel and a frame. Derive world, oriented readout, display pixels and 3D planes from that snapshot. Display mirroring changes the forward and inverse screen transforms only. Test the inverse for picking at every zoom and device scale. Preserve legacy header-order operations unchanged. Introduce space-tagged commands for new consumers. Keep world selection across different images only with compatible frames and units.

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

1. A new load supersedes the old generation. Abort owned reads, cancel readers and worker jobs, ignore stale completions and release their buffers. Distinguish a borrowed immutable view from an explicitly transferred buffer. Never detach or byte-swap borrowed input.
2. Validate single-file magic, endian, dimensions, offsets, bit depth, datatype, frame count and checked products before allocation. Keep NIfTI-2 integer fields exact until representability and budgets are checked. Reject unsupported pairs, vectors or complex data explicitly until supported. Preserve raw samples, apply scaling exactly once, and avoid a full Float32 copy for identity scaling.
3. Track encoded bytes, decoded bytes, preview, scratch space, retained CPU and GPU allocations separately. Apply backpressure, enforce limits during expansion and verify compressed stream completion. Keep the host's 64 MiB web limit and 1 GiB decoded / 128 MiB preview extension limits as test profiles only.
4. Start with a single decoded stream and a bounded first-frame copy. Expose expected and available frames separately. Stage and validate the final image, then swap within the same session while retaining position, layout, window, map and zoom. If two buffers exceed budget, skip preview or use paged frames. Invalidate provisional results on corrupt EOF and surface the failure. Never present a partial scan as complete.
5. Bind input to a focusable mount. Observe resize and visibility, suspend unnecessary painting and schedule only invalidated frames. Teardown must be idempotent during any load phase. Release listeners, timers, observers, jobs, object URLs, caches, DOM and GL resources. Resolve disposal after owned work is quiescent. Keep a useful 2D view when graphics are unavailable.

## GPU feasibility experiment

Prototype WebGL2 first. Query texture limits, supported scalar formats and filtering before allocation. Upload one frame initially. Maintain a CPU reference sampler for values, a documented precision policy and explicit fallback when capacity is exceeded. Intersect rays with the image box, transform sample points using the same affine, apply window and transfer function, and composite front to back with physical step size. Test against a small CPU reference before optimizing. Restore resources after context loss or revert to slices.

For corner signs s in anatomical RAS and crosshair c, skip a sample p only when **all three** signed differences sᵢ(pᵢ − cᵢ) are positive. Retain the boundary planes. The renderer defaults to an uncut view. The example opens on right/posterior/superior. Compare anatomical world axes with the reference's oriented texture axes on oblique images before declaring equivalence. Rotating the camera or mirroring slices cannot change the selected anatomy. Provide a separate face-corner camera command. Test all eight asymmetric corner labels, moving crosshair and frame changes.

Keep surface rendering independent. Capture the r69 patch diff, mesh transforms, vertex/scalar associations and image baselines first. Replace one dependency seam at a time behind the same scene contract. Avoid coupling the first voxel renderer milestone to a three.js upgrade.
