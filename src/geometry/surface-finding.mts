// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix } from "./affine.mjs";
import { captureFinding, parseFinding, plainText, verifyFinding, type Finding } from "./finding.mjs";
import { recordFields, sameMatrix, sameSource } from "./record.mjs";
import { copyPoint } from "./sampling.mjs";
import type { ScalarImage } from "./scalar-image.mjs";
import { indexSurface, type SurfaceLink, type SurfaceLinkOptions, type SurfaceMesh } from "./surface-index.mjs";
import { captureViewerState, sourceRef, type DisplayState, type SourceRef } from "./viewer-state.mjs";
import { createVoxelGeometry, type Point, type Position } from "./voxel-geometry.mjs";

type Mapping = "same-world" | { readonly surfaceToWorld: Matrix };

export interface SurfaceReviewOptions extends SurfaceLinkOptions {
  /** Identifies the original vertex order, coordinates and scalar data together. */
  readonly mesh: SourceRef;
  readonly volume: SourceRef;
  readonly registration: NonNullable<SurfaceLinkOptions["registration"]>;
}

/** A volume selection snaps to its sample centre before searching for a vertex. */
export type SurfaceSelection = {
  readonly frame?: number;
  readonly display?: Partial<DisplayState>;
} & ({ readonly vertex: number; readonly position?: never } | { readonly position: Position; readonly vertex?: never });

/** A reproducible surface/volume measurement. Free-text labels remain in the host. */
export interface SurfaceFinding {
  readonly kind: "brainbrowser.surface-finding";
  readonly version: 1;
  readonly from: "vertex" | "volume";
  readonly mesh: SourceRef;
  readonly vertexCount: number;
  readonly vertex: number;
  readonly vertexWorldMM: Point;
  readonly scalar: number | null;
  readonly registration: Mapping;
  readonly maxDistanceMM: number;
  readonly volume: Finding;
  readonly note: string;
}

export interface SurfaceReview extends SurfaceLink {
  captureFinding(selection: SurfaceSelection, note?: string): SurfaceFinding;
  verifyFinding(input: unknown): SurfaceFinding;
}

const fields = recordFields("surface finding");
function mapping(input: unknown): Mapping {
  if (input === "same-world") return input;
  const affine = validateAffine(fields(input, ["surfaceToWorld"]).surfaceToWorld);
  if (!affine.valid) throw new RangeError("Expected an invertible surface registration");
  return Object.freeze({ surfaceToWorld: affine.matrix });
}

function sameMapping(a: Mapping, b: Mapping) {
  if (a === "same-world" || b === "same-world") return a === b;
  return sameMatrix(a.surfaceToWorld, b.surfaceToWorld);
}

/** Validate decoded JSON. Only a live review can check the mesh, nearest vertex and samples. */
export function parseSurfaceFinding(input: unknown): SurfaceFinding {
  const raw = fields(input, [
    "kind",
    "version",
    "from",
    "mesh",
    "vertexCount",
    "vertex",
    "vertexWorldMM",
    "scalar",
    "registration",
    "maxDistanceMM",
    "volume",
    "note"
  ]);
  const { kind, version, from, vertexCount, vertex, scalar, maxDistanceMM } = raw;
  if (kind !== "brainbrowser.surface-finding" || version !== 1 || (from !== "vertex" && from !== "volume")) {
    throw new TypeError("Unsupported surface finding");
  }
  if (
    typeof vertexCount !== "number" ||
    !Number.isSafeInteger(vertexCount) ||
    vertexCount > 0x7fffffff ||
    typeof vertex !== "number" ||
    !Number.isSafeInteger(vertex) ||
    vertex < 0 ||
    vertex >= vertexCount ||
    (scalar !== null && (typeof scalar !== "number" || !Number.isFinite(scalar))) ||
    typeof maxDistanceMM !== "number" ||
    !Number.isFinite(maxDistanceMM) ||
    maxDistanceMM < 0
  ) {
    throw new RangeError("Invalid surface measurement");
  }
  const volume = parseFinding(raw.volume);
  if (volume.note) throw new TypeError("Use the shared note for a surface finding");
  const vertexWorldMM = copyPoint(raw.vertexWorldMM);
  const { worldMM, storedVoxel, grid } = volume.state;
  if (!worldMM || Math.hypot(...vertexWorldMM.map((v, i) => v - worldMM[i])) > maxDistanceMM) {
    throw new RangeError("Vertex outside the registered distance limit");
  }
  // Snapping a selected vertex and searching from a voxel are not inverses.
  if (from === "vertex") {
    const geometry = createVoxelGeometry(grid.dimensions, grid);
    const nearest = geometry.locate({ space: "worldMM", xyz: vertexWorldMM }).nearestStoredVoxel;
    if (!nearest || nearest.some((v, i) => v !== storedVoxel[i])) throw new RangeError("Vertex maps to another voxel");
  }
  return Object.freeze({
    kind,
    version,
    from,
    mesh: sourceRef(raw.mesh),
    vertexCount,
    vertex,
    vertexWorldMM,
    scalar: scalar === 0 ? 0 : scalar,
    registration: mapping(raw.registration),
    maxDistanceMM,
    volume,
    note: plainText(raw.note)
  });
}

/** Bind independently resolved sources and build one index for all captures and replays. */
export function createSurfaceReview(
  mesh: SurfaceMesh,
  image: ScalarImage,
  options: SurfaceReviewOptions
): SurfaceReview {
  const source = sourceRef(options.mesh);
  const volume = sourceRef(options.volume);
  const registration = mapping(options.registration);
  const { maxDistanceMM } = options;
  const vertexCount = mesh.vertices.length / 3;
  const { link, nearest } = indexSurface(mesh, image, { registration, maxDistanceMM });

  // A decoder's live world position may differ from its affine by less than the
  // state tolerance and still break a tie. Require the portable centre to agree.
  function probeCentre({ storedVoxel, worldMM, frame }: Finding["state"]) {
    const hit = link.probeVolume({ space: "storedVoxel", xyz: storedVoxel }, frame);
    if (hit.linked && (!worldMM || nearest(worldMM).vertex !== hit.vertex)) {
      throw new RangeError("Surface measurement disagrees with the stored grid");
    }
    return hit;
  }

  function capture(selection: SurfaceSelection, note = "") {
    const { frame = 0, display } = selection;
    if ((selection.vertex === undefined) === (selection.position === undefined)) {
      throw new TypeError("Select a vertex or a volume position");
    }
    const stateAt = (position: Position) => captureViewerState(image, { source: volume, position, frame, display });
    const selected = selection.position === undefined ? null : stateAt(selection.position);
    const hit = selected ? probeCentre(selected) : link.probeVertex(selection.vertex!, frame);
    if (!hit.linked || !hit.location?.nearestStoredVoxel) throw new RangeError("Unavailable surface measurement");
    const state = selected ?? stateAt({ space: "storedVoxel", xyz: hit.location.nearestStoredVoxel });
    const sample = captureFinding(image, volume, state);
    if (hit.value !== sample.value || hit.location.nearestStoredVoxel.some((v, i) => v !== state.storedVoxel[i])) {
      throw new RangeError("Inconsistent volume sample");
    }
    return parseSurfaceFinding({
      kind: "brainbrowser.surface-finding",
      version: 1,
      from: selected ? "volume" : "vertex",
      mesh: source,
      vertexCount,
      vertex: hit.vertex,
      vertexWorldMM: hit.worldMM,
      scalar: hit.scalar,
      registration,
      maxDistanceMM,
      volume: sample,
      note
    });
  }

  return Object.freeze({
    ...link,
    captureFinding: capture,
    verifyFinding(input: unknown) {
      const saved = parseSurfaceFinding(input);
      if (!sameSource(source, saved.mesh) || vertexCount !== saved.vertexCount) {
        throw new RangeError("Surface source or revision has changed");
      }
      if (maxDistanceMM !== saved.maxDistanceMM || !sameMapping(registration, saved.registration)) {
        throw new RangeError("Surface registration or distance limit has changed");
      }
      const { state } = verifyFinding(image, volume, saved.volume);
      const hit = saved.from === "vertex" ? link.probeVertex(saved.vertex, state.frame) : probeCentre(state);
      if (
        !hit.linked ||
        hit.vertex !== saved.vertex ||
        hit.scalar !== saved.scalar ||
        hit.value !== saved.volume.value ||
        !hit.worldMM ||
        hit.worldMM.some((v, i) => v !== saved.vertexWorldMM[i]) ||
        !hit.location?.nearestStoredVoxel ||
        hit.location.nearestStoredVoxel.some((v, i) => v !== state.storedVoxel[i])
      ) {
        throw new RangeError("Surface measurement has changed");
      }
      return saved;
    }
  });
}
