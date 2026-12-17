// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point } from "../geometry/voxel-geometry.mjs";

/** Borrowed, immutable XYZ triples in file order. Indices refer to original vertices. */
export interface IndexedShape {
  readonly vertices: Float32Array;
  readonly indices: Uint16Array | Uint32Array | Int32Array;
  /** Linear RGBA in [0, 1], one colour for the shape or one per vertex. */
  readonly colors?: Float32Array;
}
export interface IndexedSurface extends IndexedShape {
  readonly normals?: Float32Array;
}

// Only the host imports Three.js. Preserve its concrete mesh type for scene.add(),
// camera controls and raycasting without requiring Three.js in the viewer package.
interface Attribute { set needsUpdate(value: boolean); }
type AttributeConstructor<A> = new (array: Float32Array | Uint16Array | Uint32Array, size: number) => A;
interface Geometry<A> {
  setAttribute(name: string, attribute: A): void;
  setIndex(index: A): void;
  computeVertexNormals(): void;
  computeBoundingBox(): void;
  computeBoundingSphere(): void;
  dispose(): void;
}
interface Material {
  visible: boolean;
  vertexColors: boolean;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  set needsUpdate(value: boolean);
  dispose(): void;
}
interface MeshMaterial extends Material {
  wireframe: boolean;
  polygonOffset: boolean;
  polygonOffsetUnits: number;
}
interface Vector { x: number; y: number; z: number; }
interface Node {
  visible: boolean;
  parent: Node | null;
  position: { set(x: number, y: number, z: number): void };
  removeFromParent(): void;
}
interface Renderable<A> extends Node {
  geometry: Geometry<A>;
  add(node: Node): void;
  raycast(...args: never[]): void;
  worldToLocal(point: Vector): Vector;
}
interface Intersection {
  object: Node;
  point: { clone(): Vector };
  face?: { a: number; b: number; c: number } | null | undefined;
  index?: number | undefined;
}

export interface SurfaceVertex {
  readonly index: number;
  readonly point: Point;
  readonly scalar: number | null;
}

/** Retain the host renderer's concrete object type even in exported declarations. */
export interface ShapeHandle<O> {
  readonly object: O;
  vertex(index: number): SurfaceVertex | null;
  pick(hits: readonly Intersection[], minimumOpacity?: number):
    (SurfaceVertex & { annotation: boolean; segment?: [number, number] }) | null;
  annotate(index: number, marker: Node): () => void;
  setScalars(input: ArrayLike<number>, map: (value: number, index: number) => Point): void;
  setOpacity(opacity: number): void;
  dispose(): void;
}

export interface SurfaceHandle<O> extends ShapeHandle<O> {
  setWireframe(enabled: boolean, keepSurface?: boolean): void;
}

function buffers({ vertices, indices, colors }: IndexedShape, size: 2 | 3) {
  const count = vertices.length / 3;
  if (!(vertices instanceof Float32Array) || !Number.isInteger(count) || count < size ||
      !vertices.every(Number.isFinite)) throw new RangeError("Expected finite XYZ triples");
  if (!(indices instanceof Uint16Array || indices instanceof Uint32Array || indices instanceof Int32Array) ||
      !indices.length || indices.length % size || indices.some(index => index < 0 || index >= count)) {
    throw new RangeError(size === 2 ? "Expected valid indexed segments" : "Expected valid indexed triangles");
  }
  if (indices instanceof Uint16Array && indices.includes(65535)) {
    throw new RangeError("Use Uint32 indices for WebGL2's reserved restart index");
  }
  // GIFTI supplies signed indices. After validating every ID, reuse the
  // exact byte range as an unsigned WebGL element array without a copy.
  if (indices instanceof Int32Array) {
    indices = new Uint32Array(indices.buffer, indices.byteOffset, indices.length);
  }
  if (colors !== undefined && (!(colors instanceof Float32Array) ||
      (colors.length !== 4 && colors.length !== 4 * count) ||
      !colors.every(c => c >= 0 && c <= 1))) throw new RangeError("Expected RGBA colours in [0, 1]");
  return { vertices, indices, colors, count, size };
}

/** One indexed triangle shape. The host owns the scene, renderer, lights and markers. */
export function createSurface<A extends Attribute, M extends MeshMaterial, O extends Renderable<A>>(three: {
  BufferAttribute: AttributeConstructor<A>;
  MeshPhongMaterial: new () => M;
  Mesh: new (geometry: O["geometry"] | undefined, material: M) => O;
}, input: IndexedSurface): SurfaceHandle<O> {
  const data = buffers(input, 3);
  const normals = input.normals;
  if (normals !== undefined && (!(normals instanceof Float32Array) ||
      normals.length !== data.vertices.length || !normals.every(Number.isFinite))) {
    throw new RangeError("Expected one finite normal per vertex");
  }
  const fill = new three.MeshPhongMaterial();
  const lines = new three.MeshPhongMaterial();
  lines.wireframe = true;
  const object = new three.Mesh(undefined, fill);
  const geometry = object.geometry;
  // Share the index and colour attributes. Three generates wireframe edges
  // from the triangles only when the overlay is first drawn.
  const wire = new three.Mesh(geometry, lines);
  wire.visible = false;
  wire.raycast = () => {}; // Avoid testing all faces twice on recursive picks.
  object.add(wire);
  const { api, live } = bindShape(three.BufferAttribute, data, object, [fill, lines], wire);
  if (normals) geometry.setAttribute("normal", new three.BufferAttribute(normals, 3));
  else geometry.computeVertexNormals();

  function setWireframe(enabled: boolean, keepSurface = false) {
    live();
    wire.visible = enabled;
    fill.visible = !enabled || keepSurface;
    fill.polygonOffset = enabled && keepSurface;
    fill.polygonOffsetUnits = 1;
  }
  return { ...api, setWireframe };
}

/** Each consecutive pair of indices defines one segment, including inside polylines. */
export function createLineSegments<A extends Attribute, M extends Material, O extends Renderable<A>>(three: {
  BufferAttribute: AttributeConstructor<A>;
  LineBasicMaterial: new () => M;
  LineSegments: new (geometry: O["geometry"] | undefined, material: M) => O;
}, input: IndexedShape): ShapeHandle<O> {
  const data = buffers(input, 2);
  const material = new three.LineBasicMaterial();
  const object = new three.LineSegments(undefined, material);
  const { api } = bindShape(three.BufferAttribute, data, object, [material]);
  object.geometry.computeBoundingBox();
  object.geometry.computeBoundingSphere();
  return api;
}

function bindShape<A extends Attribute, O extends Renderable<A>>(BufferAttribute: AttributeConstructor<A>,
  { vertices, indices, colors, count, size }: ReturnType<typeof buffers>, object: O, materials: Material[], wire?: Node) {
  const geometry = object.geometry;
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.setAttribute("position", new BufferAttribute(vertices, 3));
  const channels = colors ? 4 : 3;
  const rgb = new Float32Array(count * channels);
  if (colors) {
    for (let offset = 0; offset < rgb.length; offset += colors.length) rgb.set(colors, offset);
  } else rgb.fill(1);
  const translucent = colors?.some((c, i) => i % 4 === 3 && c < 1) ?? false;
  const color = new BufferAttribute(rgb, channels);
  geometry.setAttribute("color", color);
  for (const material of materials) {
    material.vertexColors = true;
    material.transparent = translucent;
    material.depthWrite = !translucent;
  }
  const markers = new Map<Node, { index: number }>();
  let values: Float64Array | undefined;
  let disposed = false;
  function live() {
    if (disposed) throw new Error("Surface disposed");
  }

  /** Stage all linear RGB triples before committing a scalar update. */
  function setScalars(input: ArrayLike<number>, map: (value: number, index: number) => Point) {
    live();
    if (input.length !== count) throw new RangeError("Expected one scalar per vertex");
    const scalars = new Float64Array(count);
    const staged = rgb.slice(); // Preserve any authored alpha while replacing RGB.
    for (let index = 0; index < count; index++) {
      const value = input[index];
      if (!Number.isFinite(value)) throw new RangeError("Expected finite scalars");
      scalars[index] = value;
      const triple = map(value, index);
      if (triple.length !== 3) throw new RangeError("Expected an RGB triple");
      for (let channel = 0; channel < 3; channel++) {
        const c = triple[channel];
        if (!Number.isFinite(c) || c < 0 || c > 1) throw new RangeError("Expected RGB components in [0, 1]");
        staged[channels * index + channel] = c;
      }
    }
    live();
    values = scalars;
    rgb.set(staged);
    color.needsUpdate = true;
  }

  function setOpacity(opacity: number) {
    live();
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new RangeError("Invalid opacity");
    const transparent = translucent || opacity < 1;
    for (const material of materials) {
      material.opacity = opacity;
      if (material.transparent !== transparent) {
        material.transparent = transparent;
        material.depthWrite = !material.transparent;
        material.needsUpdate = true;
      }
    }
  }

  function vertex(index: number) {
    live();
    if (!Number.isSafeInteger(index) || index < 0 || index >= count) return null;
    const point: Point = [vertices[3 * index], vertices[3 * index + 1], vertices[3 * index + 2]];
    return { index, point, scalar: values?.[index] ?? null };
  }

  /** Attach a host-supplied marker at its local anchor. Return a detach function. */
  function annotate(index: number, marker: Node) {
    const anchor = vertex(index);
    if (!anchor || marker.parent) throw new RangeError("Invalid vertex or attached marker");
    for (let parent: Node | null = object; parent; parent = parent.parent) {
      if (parent === marker) throw new RangeError("Cannot attach an ancestor");
    }
    marker.position.set(...anchor.point);
    object.add(marker);
    markers.set(marker, anchor);
    return () => {
      if (markers.get(marker) !== anchor) return;
      markers.delete(marker);
      if (marker.parent === object) marker.removeFromParent();
    };
  }

  /** Resolve sorted Raycaster intersections to the closest original vertex. */
  function pick(hits: readonly Intersection[], minimumOpacity = 0.25) {
    live();
    if (!Number.isFinite(minimumOpacity) || minimumOpacity < 0 || minimumOpacity > 1) {
      throw new RangeError("Invalid minimum opacity");
    }
    for (let ancestor: Node | null = object; ancestor; ancestor = ancestor.parent) {
      if (!ancestor.visible) return null;
    }
    for (const hit of hits) {
      const anchor = markers.get(hit.object);
      if (anchor && hit.object.visible && hit.object.parent === object) {
        return { ...vertex(anchor.index)!, annotation: true };
      }
      if (hit.object !== object || materials[0].opacity < minimumOpacity) continue;
      let candidates: number[];
      let segment: [number, number] | undefined;
      if (size === 2) {
        // Three reports the offset into the pair list, not a vertex ID.
        const offset = hit.index;
        if (offset === undefined || !Number.isSafeInteger(offset) || offset < 0 ||
            offset % 2 || offset + 1 >= indices.length) continue;
        segment = [indices[offset], indices[offset + 1]];
        candidates = segment;
      } else {
        if (!hit.face) continue;
        candidates = [hit.face.a, hit.face.b, hit.face.c];
      }
      const local = object.worldToLocal(hit.point.clone());
      let closest = candidates[0], best = Infinity;
      for (const index of candidates) {
        const distance = (local.x - vertices[3 * index]) ** 2 +
          (local.y - vertices[3 * index + 1]) ** 2 + (local.z - vertices[3 * index + 2]) ** 2;
        if (distance < best) { best = distance; closest = index; }
      }
      return { ...vertex(closest)!, annotation: false, ...(segment && { segment }) };
    }
    return null;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const marker of markers.keys()) if (marker.parent === object) marker.removeFromParent();
    markers.clear();
    values = undefined;
    wire?.removeFromParent();
    object.removeFromParent();
    geometry.dispose();
    for (const material of materials) material.dispose();
  }
  return { api: { object, vertex, pick, annotate, setScalars, setOpacity, dispose }, live };
}
