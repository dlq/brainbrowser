// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Point } from "../geometry/voxel-geometry.mjs";

/** Borrowed, immutable triples in file order. Indices always refer to original vertices. */
export interface IndexedSurface {
  readonly vertices: Float32Array;
  readonly indices: Uint16Array | Uint32Array | Int32Array;
}

// Only the host imports Three.js. Preserve its concrete mesh type for scene.add(),
// camera controls and raycasting without requiring Three.js in the viewer package.
interface Attribute { set needsUpdate(value: boolean); }
interface Geometry<A> {
  setAttribute(name: string, attribute: A): void;
  setIndex(index: A): void;
  computeVertexNormals(): void;
  dispose(): void;
}
interface Material {
  visible: boolean;
  vertexColors: boolean;
  wireframe: boolean;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  polygonOffset: boolean;
  polygonOffsetUnits: number;
  set needsUpdate(value: boolean);
  dispose(): void;
}
interface Vector { x: number; y: number; z: number; }
interface Node {
  visible: boolean;
  parent: Node | null;
  position: { set(x: number, y: number, z: number): void };
  removeFromParent(): void;
}
interface Mesh<A> extends Node {
  geometry: Geometry<A>;
  add(node: Node): void;
  raycast(...args: never[]): void;
  worldToLocal(point: Vector): Vector;
}
interface Intersection {
  object: Node;
  point: { clone(): Vector };
  face?: { a: number; b: number; c: number } | null;
}

/** One indexed shape. The host owns the scene, transforms, renderer, lights and markers. */
export function createSurface<A extends Attribute, M extends Material, O extends Mesh<A>>(three: {
  BufferAttribute: new (array: Float32Array | Uint16Array | Uint32Array, size: number) => A;
  MeshPhongMaterial: new () => M;
  Mesh: new (geometry: O["geometry"] | undefined, material: M) => O;
}, { vertices, indices }: IndexedSurface) {
  const count = vertices.length / 3;
  if (!(vertices instanceof Float32Array) || !Number.isInteger(count) || count < 3 ||
      !vertices.every(Number.isFinite)) throw new RangeError("Expected finite XYZ triples");
  if (!(indices instanceof Uint16Array || indices instanceof Uint32Array || indices instanceof Int32Array) ||
      !indices.length || indices.length % 3 || indices.some(index => index < 0 || index >= count)) {
    throw new RangeError("Expected valid indexed triangles");
  }
  if (indices instanceof Uint16Array && indices.includes(65535)) {
    throw new RangeError("Use Uint32 indices for WebGL2's reserved restart index");
  }
  // GIFTI supplies signed indices. After validating every ID, reuse the
  // exact byte range as an unsigned WebGL element array without a copy.
  if (indices instanceof Int32Array) {
    indices = new Uint32Array(indices.buffer, indices.byteOffset, indices.length);
  }
  const fill = new three.MeshPhongMaterial();
  const lines = new three.MeshPhongMaterial();
  fill.vertexColors = lines.vertexColors = true;
  lines.wireframe = true;
  const object = new three.Mesh(undefined, fill);
  const geometry = object.geometry;
  geometry.setIndex(new three.BufferAttribute(indices, 1));
  geometry.setAttribute("position", new three.BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  const rgb = new Float32Array(vertices.length).fill(1);
  const color = new three.BufferAttribute(rgb, 3);
  geometry.setAttribute("color", color);
  // Share the index and colour attributes. Three generates wireframe edges
  // from the triangles only when the overlay is first drawn.
  const wire = new three.Mesh(geometry, lines);
  wire.visible = false;
  wire.raycast = () => {}; // Avoid testing all faces twice on recursive picks.
  object.add(wire);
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
    const colors = new Float32Array(rgb.length);
    for (let index = 0; index < count; index++) {
      const value = input[index];
      if (!Number.isFinite(value)) throw new RangeError("Expected finite scalars");
      scalars[index] = value;
      const triple = map(value, index);
      if (triple.length !== 3) throw new RangeError("Expected an RGB triple");
      for (let channel = 0; channel < 3; channel++) {
        const c = triple[channel];
        if (!Number.isFinite(c) || c < 0 || c > 1) throw new RangeError("Expected RGB components in [0, 1]");
        colors[3 * index + channel] = c;
      }
    }
    live();
    values = scalars;
    rgb.set(colors);
    color.needsUpdate = true;
  }

  function setOpacity(opacity: number) {
    live();
    if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new RangeError("Invalid opacity");
    for (const material of [fill, lines]) {
      material.opacity = opacity;
      if (material.transparent !== (opacity < 1)) {
        material.transparent = opacity < 1;
        material.depthWrite = !material.transparent;
        material.needsUpdate = true;
      }
    }
  }

  function setWireframe(enabled: boolean, keepSurface = false) {
    live();
    wire.visible = enabled;
    fill.visible = !enabled || keepSurface;
    fill.polygonOffset = enabled && keepSurface;
    fill.polygonOffsetUnits = 1;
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

  /** Resolve sorted Raycaster intersections to the closest original triangle vertex. */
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
      if (hit.object !== object || !hit.face || fill.opacity < minimumOpacity) continue;
      const local = object.worldToLocal(hit.point.clone());
      let closest = hit.face.a, best = Infinity;
      for (const index of [hit.face.a, hit.face.b, hit.face.c]) {
        const distance = (local.x - vertices[3 * index]) ** 2 +
          (local.y - vertices[3 * index + 1]) ** 2 + (local.z - vertices[3 * index + 2]) ** 2;
        if (distance < best) { best = distance; closest = index; }
      }
      return { ...vertex(closest)!, annotation: false };
    }
    return null;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const marker of markers.keys()) if (marker.parent === object) marker.removeFromParent();
    markers.clear();
    values = undefined;
    wire.removeFromParent();
    object.removeFromParent();
    geometry.dispose();
    fill.dispose();
    lines.dispose();
  }
  return { object, vertex, pick, annotate, setScalars, setOpacity, setWireframe, dispose };
}
