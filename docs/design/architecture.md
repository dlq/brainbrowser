# Proposed architecture and public contracts

[Current status](../../PLANS.md) · [Baseline assessment](../research/README.md)

This is a target design. The [private geometry package](../../src/geometry/README.md)
and [review example](../guides/review.md) implement parts of it. The mount,
lifecycle and GPU interfaces below are proposals.

Adopt a small typed façade around working engines. Extract only the parts that need isolated tests or replacement. Start with one package and explicit subpath exports. Keep the package name provisional until publisher rights are confirmed. A plain DOM mount is sufficient for the first release. A custom element can delegate to it later.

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

## Coordinate decision to settle first

Keep stored indices zero-based at voxel centres. Preserve dimensions, strides and the original 4 × 4 affine A. World points use a declared anatomical frame and units. Normalize convertible units to mm and retain source units and provenance. Expose both forms, codes, selected form and disagreement. Prefer valid sform, then valid qform by default, allow explicit selection and disclose fallback. With missing units or no valid transform, permit index inspection and disable unsupported physical navigation. Do not label arbitrary scanner space as registered template space.

Define a signed permutation P from oriented RAS indices to stored indices. For each reversed stored axis use dimension − 1 − index. Map orientation with a one-to-one axis assignment over the normalized basis, report ambiguous ties, and keep the original oblique/sheared transform for physical positions. An orientation permutation alone does not resample oblique data into anatomical planes. Document native versus resliced planes. Use world = A P ras and ras = inverse(P) inverse(A) world. Retain fractional coordinates through transformation. Round only for nearest-voxel sampling, specify half ties toward increasing index and return out-of-bounds explicitly. Reject nonfinite or ill-conditioned inverses with diagnostics.

Keep one continuous stored point per image plus frame. Derive world, oriented readout, display pixels and 3D planes from that snapshot. Display mirroring changes the forward and inverse screen transforms only. Test the inverse for picking at every zoom and device scale. Preserve legacy header-order operations unchanged. Introduce space-tagged commands for new consumers. Keep world selection across different images only with compatible frames and units.

## Proposed use

Illustrative TypeScript. The names below are design candidates.

```ts
const viewer = createViewer(element, { workerURL, limits });
const off = viewer.on("selection", snapshot => updatePanel(snapshot));
try {
  await viewer.load(source, { signal, onPreview });
  viewer.setPosition({ space: "rasVoxel", xyz: [9, 17, 8] });
  viewer.setFrame(3);
  viewer.setDisplay({ layout: "three", convention: "neurological" });
  const samples = await viewer.sampleSeries({ signal, maxSamples: 4096 });
  showPlot(samples);
} finally {
  // In a persistent UI, run this on unmount.
  off();
  await viewer.dispose();
}
```

Define versioned types for capabilities, progress, preview, ready, selection, frame and error. Each event carries a load ID. Selection snapshots include stored and oriented indices, optional world position, validity, frame, value and origin of change. Coalesce pointer updates per paint and prevent event feedback between linked views. Expose resize, reset, export and cancellation. Distinguish unsupported, invalid, budget exceeded, aborted and GPU unavailable. State which commands are valid during preview. Avoid silent clipping or blank views.

## Resource and data flow

1. A new load supersedes the old generation. Abort owned reads, cancel readers and worker jobs, ignore stale completions and release their buffers. Distinguish a borrowed immutable view from an explicitly transferred buffer. Never detach or byte-swap borrowed input.
2. Validate single-file magic, endian, dimensions, offsets, bit depth, datatype, frame count and checked products before allocation. Keep NIfTI-2 integer fields exact until representability and budgets are checked. Reject unsupported pairs, vectors or complex data explicitly until supported. Preserve raw samples, apply scaling exactly once, and avoid a full Float32 copy for identity scaling.
3. Track encoded bytes, decoded bytes, preview, scratch space, retained CPU and GPU allocations separately. Apply backpressure, enforce limits during expansion and verify compressed stream completion. Keep the host's 64 MiB web limit and 1 GiB decoded / 128 MiB preview extension limits as test profiles only.
4. Start with a single decoded stream and a bounded first-frame copy. Expose expected and available frames separately. Stage and validate the final image, then swap within the same session while retaining position, layout, window, map and zoom. If two buffers exceed budget, skip preview or use paged frames. Invalidate provisional results on corrupt EOF and surface the failure. Never present a partial scan as complete.
5. Bind input to a focusable mount. Observe resize and visibility, suspend unnecessary painting and schedule only invalidated frames. Teardown must be idempotent during any load phase. Release listeners, timers, observers, jobs, object URLs, caches, DOM and GL resources. Resolve disposal after owned work is quiescent. Keep a useful 2D view when graphics are unavailable.

## GPU feasibility experiment

Prototype WebGL2 first. Query texture limits, supported scalar formats and filtering before allocation. Upload one frame initially. Maintain a CPU reference sampler for values, a documented precision policy and explicit fallback when capacity is exceeded. Intersect rays with the image box, transform sample points using the same affine, apply window and transfer function, and composite front to back with physical step size. Test against a small CPU reference before optimizing. Restore resources after context loss or revert to slices.

For corner signs s in anatomical RAS and crosshair c, skip a sample p only when **all three** signed differences sᵢ(pᵢ − cᵢ) are positive. Retain the boundary planes. Default to right/anterior/superior. Compare anatomical world axes with the reference's oriented texture axes on oblique images before declaring equivalence. Rotating the camera or mirroring slices cannot change the selected anatomy. Provide a separate face-corner camera command. Test all eight asymmetric corner labels, moving crosshair and frame changes.

Keep surface rendering independent. Capture the r69 patch diff, mesh transforms, vertex/scalar associations and image baselines first. Replace one dependency seam at a time behind the same scene contract. Avoid coupling the first voxel renderer milestone to a three.js upgrade.
