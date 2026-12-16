# Inspect a surface vertex and its corresponding volume sample

Use [createSurfaceLink](../src/geometry/surface-link.mts) when a host can establish the relationship between a mesh and a volume. A picked cortical vertex can report its original index, label, scalar, registered position, nearest stored voxel and value at a chosen frame. A slice cursor can also find a nearby registered vertex.

## Prepare the data

Keep the original vertex order from the [FreeSurfer ASCII](../src/brainbrowser/workers/freesurferasc.worker.js) or [GIFTI](../src/brainbrowser/workers/gifti.worker.js) parser. Supply packed XYZ triples from the mesh worker, optional per-vertex values from a scalar worker, and optional per-vertex text labels from the host. A label table keyed by region ID must first be mapped to vertex order. Render labels as text. Use the original vertex ID when the display mesh has been deindexed.

Supply a verified affine that maps the **original** mesh coordinates to the volume's world millimetres. Use `"same-world"` only when both inputs already use the same world frame and units. A common subject, hemisphere or dataset name cannot establish registration. Neither the worker output nor a low spatial distance proves anatomical correspondence. FreeSurfer surface coordinates may need a separate transform from the image's scanner coordinates.

```js
import { createSurfaceLink } from "@brainbrowser/geometry/surface-link";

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

See the [NIfTI bridge](nifti-volume.md) for loading an image. The example cutoff is a host choice. Both probes default to zero-based frame 0. The link never moves a cursor automatically.

## Interpret the readout

- **Vertex to volume.** Transform the vertex, sample the nearest voxel and measure the distance from the registered vertex to the voxel centre.
- **Volume to vertex.** Find the nearest vertex to the continuous volume cursor in registered millimetres. Ties select the lowest original ID. Sample the volume at the cursor's nearest voxel. Unequal sampling densities mean that a reverse probe can select a different vertex.
- **Limits.** Both directions include the cutoff itself. Check `linked` before using the result. Missing registration, missing world coordinates, out-of-bounds samples and excessive distance leave the probe unlinked. The scalar and label can be null even for a successful link. Volume intensity and vertex scalar may represent unrelated quantities.
- **Cost.** The link snapshots registered XYZ coordinates and supplied attributes. Vertex lookup is constant time. Reverse lookup scans all vertices. Use it on selection changes and measure on representative meshes before using it during pointer movement. The search uses vertex distance, without triangle interpolation, cortical depth sampling or geodesic distances.

The [test](../test/surface-link.test.mjs) runs the actual FreeSurfer ASCII mesh and intensity parser code against a three-vertex synthetic fixture. The labelled vertex 1 has scalar −1.25 and maps to (1, 24, 34) mm in a permuted image. Stored voxel (2, 3, 1) yields 34 at frame 0 and 94 at frame 1. Other cases exercise incorrect registration, missing inputs, distance thresholds and tied vertices.
