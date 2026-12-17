// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type MatrixInput } from "./affine.mjs";
import type { ComparisonVolume } from "./comparison.mjs";
import { copyLocation } from "./sampling.mjs";
import type { Location, Point, Position } from "./voxel-geometry.mjs";

/** Packed XYZ triples in original vertex order, before any display transformations. */
export interface SurfaceMesh {
  readonly vertices: ArrayLike<number>;
  readonly values?: ArrayLike<number>;
  readonly labels?: readonly string[];
}

export interface SurfaceLinkOptions {
  /** Maps raw surface coordinates into the volume's world millimetres. */
  readonly registration?: "same-world" | { readonly surfaceToWorld: MatrixInput } | null;
  readonly maxDistanceMM: number;
}

type LinkIssue = "missing-mesh" | "missing-volume" | "missing-registration" | "invalid-registration" |
  "missing-world" | "invalid-vertex" | "invalid-position" | "invalid-frame" | "out-of-bounds" |
  "too-far" | "missing-value";

export interface SurfaceProbe {
  readonly linked: boolean;
  readonly reason: LinkIssue | null;
  readonly frame: number;
  readonly vertex: number | null;
  readonly label: string | null;
  readonly scalar: number | null;
  /** Registered vertex position, distinct from the volume cursor. */
  readonly worldMM: Point | null;
  readonly distanceMM: number | null;
  readonly location: Location | null;
  readonly value: number | null;
}

export interface SurfaceLink {
  probeVertex(vertex: number, frame?: number): SurfaceProbe;
  probeVolume(position: Position, frame?: number): SurfaceProbe;
}

// A balanced k-d tree stored as a permutation of original vertex IDs.
// Each internal node owns its interval's midpoint. Small leaves are scanned
// directly. No reordered coordinates, object per node or per-query candidate list.
function vertexIndex(points: Float64Array) {
  const count = points.length / 3;
  const leafSize = 16;
  const ids = new Uint32Array(count);
  const axes = new Uint8Array(count);
  for (let i = 0; i < count; i++) ids[i] = i;

  function build(start: number, end: number) {
    if (end - start <= leafSize) return;
    const middle = (start + end) >>> 1;
    // Split along the widest dimension, including for near-planar patches.
    let axis = 0, widest = -1;
    for (let r = 0; r < 3; r++) {
      let min = Infinity, max = -Infinity;
      for (let i = start; i < end; i++) {
        const x = points[3 * ids[i] + r];
        if (x < min) min = x;
        if (x > max) max = x;
      }
      if (max - min > widest) {
        widest = max - min;
        axis = r;
      }
    }
    axes[middle] = axis;
    // Partition around a median in place. Bound work for hostile input order
    // by sorting the remaining interval if repeated pivots make little progress.
    let lo = start, hi = end - 1, budget = 3 * (end - start);
    while (lo < hi) {
      budget -= hi - lo + 1;
      if (budget < 0) {
        ids.subarray(lo, hi + 1).sort((a, b) => points[3 * a + axis] - points[3 * b + axis]);
        break;
      }
      const pivot = points[3 * ids[(lo + hi) >>> 1] + axis];
      let left = lo, right = hi;
      while (left <= right) {
        while (points[3 * ids[left] + axis] < pivot) left++;
        while (points[3 * ids[right] + axis] > pivot) right--;
        if (left <= right) {
          const id = ids[left];
          ids[left++] = ids[right];
          ids[right--] = id;
        }
      }
      if (middle <= right) hi = right;
      else if (middle >= left) lo = left;
      else break;
    }
    build(start, middle);
    build(middle + 1, end);
  }
  build(0, count);

  return function nearest(point: Point) {
    let distance = Infinity, vertex = -1;
    function consider(id: number) {
      const i = 3 * id;
      const d = Math.hypot(points[i] - point[0], points[i + 1] - point[1], points[i + 2] - point[2]);
      if (d < distance || (d === distance && id < vertex)) {
        distance = d;
        vertex = id;
      }
    }
    function visit(start: number, end: number) {
      if (end - start <= leafSize) {
        for (let i = start; i < end; i++) consider(ids[i]);
        return;
      }
      const middle = (start + end) >>> 1;
      const axis = axes[middle];
      const delta = point[axis] - points[3 * ids[middle] + axis];
      consider(ids[middle]);
      if (delta < 0) visit(start, middle);
      else visit(middle + 1, end);
      // Equality matters when a lower original vertex ID is tied across the split.
      if (Math.abs(delta) <= distance) {
        if (delta < 0) visit(middle + 1, end);
        else visit(start, middle);
      }
    }
    visit(0, count);
    return { vertex, distance };
  };
}

/** Snapshot the mesh once. Volume samples are read from the active frame on demand. */
export function createSurfaceLink(
  mesh: SurfaceMesh | null, volume: ComparisonVolume | null,
  { registration, maxDistanceMM }: SurfaceLinkOptions
): SurfaceLink {
  if (!Number.isFinite(maxDistanceMM) || maxDistanceMM < 0) {
    throw new RangeError("Expected a finite nonnegative distance cutoff in mm");
  }
  const count = mesh ? mesh.vertices.length / 3 : 0;
  if (!Number.isSafeInteger(count) || count < 0 || count > 0x7fffffff ||
      (mesh?.values && mesh.values.length !== count) || (mesh?.labels && mesh.labels.length !== count)) {
    throw new RangeError("Expected complete XYZ triples and one entry per vertex for each supplied attribute");
  }
  const labels = mesh?.labels && Array.from(mesh.labels);
  if (labels?.some(label => typeof label !== "string")) throw new TypeError("Expected text labels");
  // JS hosts may supply missing scalars. Numeric coercion would turn null into zero.
  const values = mesh?.values && Float64Array.from(mesh.values, value => Number.isFinite(value) ? value : NaN);
  const checked = registration && registration !== "same-world" ? validateAffine(registration.surfaceToWorld) : null;
  const matrix = checked?.matrix;
  const blocked = !count ? "missing-mesh" : !volume ? "missing-volume" :
    registration == null ? "missing-registration" : registration !== "same-world" && !matrix ?
      "invalid-registration" : null;

  // Compare distances after registration, including nonuniform scale and shear.
  const points = new Float64Array(blocked ? 0 : 3 * count);
  if (mesh && !blocked) {
    for (let i = 0; i < points.length; i += 3) {
      const x = mesh.vertices[i], y = mesh.vertices[i + 1], z = mesh.vertices[i + 2];
      if (![x, y, z].every(Number.isFinite)) throw new RangeError("Invalid surface coordinates");
      for (let r = 0; r < 3; r++) {
        const row = matrix?.[r];
        const value = row ? row[0] * x + row[1] * y + row[2] * z + row[3] : mesh.vertices[i + r];
        if (!Number.isFinite(value)) throw new RangeError("Invalid registered coordinates");
        points[i + r] = value;
      }
    }
  }

  const nearest = vertexIndex(points);

  function probe(vertex: number | null, position: Position | null, frame: number): SurfaceProbe {
    let location: Location | null = null;
    let distanceMM: number | null = null;
    function result(reason: LinkIssue | null, value: number | null = null): SurfaceProbe {
      const i = vertex === null ? 0 : 3 * vertex;
      const worldMM: Point | null = vertex === null || blocked ? null :
        Object.freeze([points[i], points[i + 1], points[i + 2]]);
      const scalar = vertex === null ? null : values?.[vertex] ?? null;
      return Object.freeze({
        linked: reason === null, reason, frame, vertex, worldMM, location, distanceMM, value,
        label: vertex === null ? null : labels?.[vertex] ?? null,
        scalar: Number.isFinite(scalar) ? scalar : null
      });
    }

    if (vertex !== null && (!Number.isSafeInteger(vertex) || vertex < 0 || vertex >= count)) {
      vertex = null;
      return result(count ? "invalid-vertex" : "missing-mesh");
    }
    if (blocked || !volume) return result(blocked ?? "missing-volume");
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= volume.frames) return result("invalid-frame");
    if (vertex !== null) {
      const i = 3 * vertex;
      position = { space: "worldMM", xyz: [points[i], points[i + 1], points[i + 2]] };
    }
    if (!position?.xyz || position.xyz.length !== 3 || !Array.from(position.xyz).every(Number.isFinite)) {
      return result("invalid-position");
    }
    try {
      location = copyLocation(volume.locate(position));
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return result(position.space === "worldMM" ? "missing-world" : "invalid-position");
    }
    if (!location.worldMM) return result("missing-world");
    const xyz = location.nearestStoredVoxel;
    if (!xyz) return result("out-of-bounds");
    const sample = { space: "storedVoxel", xyz } as const;

    if (vertex === null) {
      const hit = nearest(location.worldMM);
      distanceMM = hit.distance;
      vertex = hit.distance <= maxDistanceMM ? hit.vertex : null;
    } else {
      const centre = volume.locate(sample).worldMM;
      if (!centre) return result("missing-world");
      const i = 3 * vertex;
      distanceMM = Math.hypot(points[i] - centre[0], points[i + 1] - centre[1], points[i + 2] - centre[2]);
    }
    if (distanceMM > maxDistanceMM) return result("too-far");
    const value = volume.sample(sample, frame);
    return value !== null && Number.isFinite(value) ? result(null, value) : result("missing-value");
  }

  return Object.freeze({
    probeVertex: (vertex: number, frame = 0) => probe(vertex, null, frame),
    probeVolume: (position: Position, frame = 0) => probe(null, position, frame)
  });
}
