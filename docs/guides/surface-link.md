# Inspect a surface vertex and its corresponding volume sample

In the public example, drag the left cortex or focus it and use the arrow
keys to rotate. **Lateral** and **Medial** restore the two standard views.
Rotation keeps the selected vertex and slice fixed. A dashed ring means
another part of the cortex hides the selected vertex.

Click a point or choose **Next point** to move the sagittal crosshair.
Move the crosshair to highlight the nearest vertex within 4 mm. The
[example renderer](../../examples/consumer/surface.mjs) projects the
same mesh into a new view on each turn. It uses the frontmost triangle
at the pointer position to pick a vertex.

Use [createSurfaceLink](../../src/geometry/surface-link.mts) when a host can establish the relationship between a mesh and a volume. A picked cortical vertex can report its original index, label, scalar, registered position, nearest stored voxel and value at a chosen frame. A slice cursor can also find a nearby registered vertex.

The [optional Three.js adapter](../../src/viewer/README.md#optional-surface-adapter)
renders indexed triangles. Use `hit.index` for the link and keep mesh
transforms separate from the registration supplied to the link. The
[renderer comparison](../../test/verify-modern-surface.mjs) checks ray hits
on the same FreeSurfer geometry with both r69 and r187.

**Opacity during migration.** The classic r69 renderer uses the shape's
opacity and ignores the alpha component of vertex colours. The r187 adapter
multiplies vertex alpha by the shape's opacity. A vertex with alpha 0.5 at
shape opacity 0.5 therefore renders at 0.25 in r187 and 0.5 in r69. To
preserve classic opacity, supply vertex alpha 1 and use `setOpacity`.

## Prepare the data

Use the geometry module [included in the viewer](installation.md).
These examples assume a decoded image, mesh data and host callbacks for
moving the cursor, marking vertices and showing the result.

Keep the original vertex order from the [FreeSurfer ASCII](../../src/brainbrowser/workers/freesurferasc.worker.js) or [GIFTI](../../src/brainbrowser/workers/gifti.worker.js) parser. Supply packed XYZ triples from the mesh worker, optional per-vertex values from a scalar worker, and optional per-vertex text labels from the host. A label table keyed by region ID must first be mapped to vertex order. Render labels as text. Use the original vertex ID when the display mesh has been deindexed.

Supply a verified affine that maps the **original** mesh coordinates to the volume's world millimetres. Use `"same-world"` only when both inputs already use the same world frame and units. A common subject, hemisphere or dataset name cannot establish registration. Neither the worker output nor a low spatial distance proves anatomical correspondence. FreeSurfer surface coordinates may need a separate transform from the image's scanner coordinates.

```js
import { createSurfaceLink } from "@brainbrowser/viewer/geometry";

// image is a loaded NIfTI geometry. The host provides the affine and cutoff.
const link = createSurfaceLink({
  vertices: mesh.vertices,
  values: intensity.values,
  labels: vertexLabels
}, image, {
  registration: { surfaceToWorld },
  maxDistanceMM: 1.5
});

const hit = link.probeVertex(originalVertexID, frame);
if (hit.linked) {
  showReadout(hit.label, hit.scalar, hit.value, hit.distanceMM);
  moveVolumeCursor(hit.location.nearestStoredVoxel);
} else {
  showUnavailable(hit.reason);
}

const match = link.probeVolume({ space: "storedVoxel", xyz: [2, 3, 1] }, frame);
if (match.linked) highlightVertex(match.vertex);
```

See the [NIfTI bridge](../formats/nifti-volume.md) for loading an image. The example cutoff is a host choice. Both probes default to zero-based frame 0. The link never moves a cursor automatically.

## Interpret the readout

- **Vertex to volume.** Transform the vertex, sample the nearest voxel and measure the distance from the registered vertex to the voxel centre.
- **Volume to vertex.** Find the nearest vertex to the continuous volume cursor in registered millimetres. Ties select the lowest original ID. Sample the volume at the cursor's nearest voxel. Unequal sampling densities mean that a reverse probe can select a different vertex.
- **Limits.** Both directions include the cutoff itself. Check `linked` before using the result. Missing registration, missing world coordinates, out-of-bounds samples and excessive distance leave the probe unlinked. The scalar and label can be null even for a successful link. Volume intensity and vertex scalar may represent unrelated quantities.
- **Cost.** The link snapshots registered XYZ coordinates and supplied attributes. Vertex lookup is constant time. Reverse lookup searches a balanced k-d tree built in registered world coordinates. Reuse the link until the mesh, registration or volume changes. The search uses vertex distance, without triangle interpolation, cortical depth sampling or geodesic distances.

The [test](../../test/surface-link.test.mjs) runs the actual FreeSurfer ASCII mesh and intensity parser code against a three-vertex synthetic fixture. The labelled vertex 1 has scalar −1.25 and maps to (1, 24, 34) mm in a permuted image. Stored voxel (2, 3, 1) yields 34 at frame 0 and 94 at frame 1. Other cases exercise incorrect registration, missing inputs, distance thresholds and tied vertices.

## Save a surface finding

Use `createSurfaceReview` when a measurement must survive a reload or
move to another application. Supply a revision for the original mesh,
vertex order and scalar data together. Use a separate revision for the
volume. The review exposes the same probes as a link and builds one index.

```js
import { createSurfaceReview, parseSurfaceFinding } from "@brainbrowser/viewer/geometry";

const review = createSurfaceReview({ vertices, values: thickness }, image, {
  mesh: { id: "left", revision: "midpoint-v1" },
  volume: { id: "anatomy", revision: "v3" },
  registration: { surfaceToWorld },
  maxDistanceMM: 1
});
const saved = review.captureFinding({ vertex: originalVertexID, frame });
const json = JSON.stringify(saved);

// A receiving host can parse the record before resolving its own sources.
const parsed = parseSurfaceFinding(JSON.parse(json));
const checked = review.verifyFinding(parsed);
highlightVertex(checked.vertex);
moveVolumeCursor(checked.volume.state.storedVoxel);
```

- A vertex selection retains the original ID, registered point and scalar.
  A missing scalar stays `null`. A finite volume sample is required.
- To start at a voxel, pass `{ position, frame }` instead. Capture snaps
  to the sampled voxel centre **before** looking for the nearest vertex.
  A continuous `probeVolume` can select another vertex. The live mapping
  and the stored grid must agree on the nearest ID, including ties.
- Either selection accepts optional `display` settings for the volume.
  A second argument to `captureFinding` sets the shared plain-text note.
  The nested `volume` is a regular finding with an empty note. Mesh labels,
  raw data and camera settings stay with the host.
- Parsing checks the record shape and coordinate consistency. Resolve
  both sources through the receiving host's access controls and create
  its review with the trusted transform and cutoff. Verify before changing
  the UI. Replay rejects changed revisions, vertex count, transform, cutoff,
  registered point, scalar, voxel value or mapping in the saved direction.
  Resampling cannot authenticate the author or detect unrelated edits.
  Follow the [privacy guidance](review.md) for source tokens and notes.

The [regressions](../../test/surface-finding.test.mjs) cover two vertices
sharing a voxel, reverse ties and a transform change that leaves the
selected vertex fixed.

## Try the dense synthetic surface

This stress test requires a [local checkout](project.md#set-up-the-fork).
Run `npm run review` and open the URL printed in the terminal.

In the [review example](../../examples/review/index.html), choose **Folded · 163,330 vertices**. The [synthetic mesh](../../examples/review/dense-mesh.mjs) is a triangulated folded ellipsoid with 326,656 faces. It is a stress fixture, without patient anatomy or inferred correspondence. The demo explicitly scales its Z extent into the nine slices of the phantom. The benchmark retains the full shape.

- Drag the canvas or focus it and press the arrow keys to orbit. Rotation changes only the projection. Reset view restores the initial camera.
- Click a visible triangle to select the vertex with the largest barycentric weight at that pixel. Enter an original vertex ID for an exact selection, including hidden vertices. A dashed ring marks a point behind the visible surface.
- Select ID **81409** to inspect the reference landmark at (34, 0, 0) mm. The linked scan controls move to the nearest voxel centre. Multiple vertices can map to that voxel. The demo retains the chosen ID until the reference point moves or the link changes.
- Move the reference cursor to see the closest registered vertex within 5 mm. Turn off **Link to reference A** to inspect vertex labels and scalar values independently. Re-enabling the link follows the current reference position.

The demonstration uses a software depth buffer and orthographic projection.
The [MNI template check](../../test/registration/README.md) also tests a
354,450-vertex white matter interface and a T1 image from the same reference
space. It checks the worker geometry and verifies both probe directions.
The [individual reconstruction check](../../test/registration/README.md#individual-cortical-surfaces)
uses two hemispheres, original thickness values and the matching
[MGH surface transform](../formats/mgh.md). Expert anatomical review remains outstanding.

## Index cost and benchmark

The index partitions original IDs along each interval's widest registered axis. It keeps one Uint32 ID and one byte of split-axis storage per vertex. Leaves of up to 16 vertices use direct distance checks. Searching the nearer partition first permits skipping the farther partition only when the separating plane is strictly beyond the best distance. This preserves exact ties and the nearest distance even beyond the cutoff. Worst-case search still visits every vertex, for example when all coordinates coincide.

The index uses 5 bytes per vertex in retained typed arrays, in addition to 24 bytes for registered XYZ, 8 bytes if a scalar is supplied and optional label references. This accounting excludes input buffers, JS objects, transient sorting storage, labels and rendering resources. The demo fixture adds 816,650 index bytes. Construction is synchronous. Measure the setup cost on supported devices before using larger surfaces.

Run from the repository root after installing the locked test dependencies.

```sh
npm run build:geometry --prefix test
node test/benchmark-surface.mjs
```

The [benchmark](../../test/benchmark-surface.mjs) warms each path and compares 256 seeded cursor positions near the folds and throughout the surrounding volume. It checks vertex identity and cutoff decisions exactly and distances within 10⁻¹² mm. The indexed timing includes the volume transform and scalar probe. The exhaustive timing covers only a linear search. Build time is reported separately and excludes mesh generation.

One local run on an Apple M3 with Node 24.24.0 took 81.34 ms to construct the link. Across those 256 queries, the median and p95 were 0.008 and 0.303 ms for the indexed probe, versus 1.888 and 1.979 ms for the exhaustive search. Both paths found 195 points within 5 mm. These measurements describe one synthetic workload and do not measure browser rendering or end-to-end interaction latency.
