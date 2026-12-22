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
  /** XYZ per triangle corner in index order. Overrides vertex normals at hard edges. */
  readonly cornerNormals?: Float32Array;
}

// Only the host imports Three.js. Preserve its concrete mesh type for scene.add(),
// camera controls and raycasting without requiring Three.js in the viewer package.
interface Attribute {
  set needsUpdate(value: boolean);
}
type AttributeConstructor<A> = new (array: Float32Array | Uint16Array | Uint32Array, size: number) => A;
interface Geometry<A> {
  readonly boundingBox?: Box | null;
  readonly boundingSphere?: Sphere | null;
  setAttribute(name: string, attribute: A): void;
  deleteAttribute(name: string): void;
  setIndex(index: A | null): void;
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
interface Vector {
  x: number;
  y: number;
  z: number;
}
interface Sphere {
  center: Vector;
}
interface Box {
  min: Vector;
  max: Vector;
  expandByPoint(point: Vector): void;
  getBoundingSphere(sphere: Sphere): void;
}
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
interface Group extends Node {
  add(node: Node): void;
  position: Node["position"] & Vector;
  rotation: { set(x: number, y: number, z: number): void };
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
  pick(
    hits: readonly Intersection[],
    minimumOpacity?: number
  ): (SurfaceVertex & { annotation: boolean; segment?: [number, number] }) | null;
  annotate(index: number, marker: Node): () => void;
  setScalars(input: ArrayLike<number>, map: (value: number, index: number) => Point): void;
  setOpacity(opacity: number): void;
  dispose(): void;
}

export interface SurfaceHandle<O> extends ShapeHandle<O> {
  setWireframe(enabled: boolean, keepSurface?: boolean): void;
}

export type SurfaceView = "superior" | "inferior" | "anterior" | "posterior" | "medial" | "lateral";
export type SurfacePart = "whole" | "left" | "right";
export type SurfaceModelInput =
  | { whole: IndexedSurface; left?: never; right?: never }
  | { left: IndexedSurface; right: IndexedSurface; whole?: never };
export interface SurfaceModel<G, O> {
  readonly object: G;
  /** Shapes belong to the model and are released together. */
  shape(part: SurfacePart): Omit<SurfaceHandle<O>, "dispose"> | null;
  /** Centre of the indexed bounds across the whole model, in file coordinates. */
  readonly center: Point;
  /** Reset separation and opacity, then rotate about a file point (default origin). */
  setView(view: SurfaceView, pivot?: Point): void;
  /** Move each hemisphere by this amount along its outward model X axis. */
  separateHalves(increment?: number): void;
  pick(
    hits: readonly Intersection[],
    minimumOpacity?: number
  ): (SurfaceVertex & { part: SurfacePart; annotation: boolean }) | null;
  dispose(): void;
}

function buffers({ vertices, indices, colors }: IndexedShape, size: 2 | 3) {
  const count = vertices.length / 3;
  if (
    !(vertices instanceof Float32Array) ||
    !Number.isInteger(count) ||
    count < size ||
    !vertices.every(Number.isFinite)
  )
    throw new RangeError("Expected finite XYZ triples");
  if (
    !(indices instanceof Uint16Array || indices instanceof Uint32Array || indices instanceof Int32Array) ||
    !indices.length ||
    indices.length % size ||
    indices.some(index => index < 0 || index >= count)
  ) {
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
  if (
    colors !== undefined &&
    (!(colors instanceof Float32Array) ||
      (colors.length !== 4 && colors.length !== 4 * count) ||
      !colors.every(c => c >= 0 && c <= 1))
  )
    throw new RangeError("Expected RGBA colours in [0, 1]");
  return { vertices, indices, colors, count, size };
}

interface MeshEngine<A extends Attribute, M extends MeshMaterial, O extends Renderable<A>> {
  BufferAttribute: AttributeConstructor<A>;
  MeshPhongMaterial: new () => M;
  Mesh: new (geometry: O["geometry"] | undefined, material: M) => O;
}

/** One indexed triangle shape. The host owns the scene, renderer, lights and markers. */
export function createSurface<A extends Attribute, M extends MeshMaterial, O extends Renderable<A>>(
  three: MeshEngine<A, M, O>,
  input: IndexedSurface
): SurfaceHandle<O> {
  const data = buffers(input, 3);
  const { normals, cornerNormals } = input;
  if (
    normals !== undefined &&
    (!(normals instanceof Float32Array) || normals.length !== data.vertices.length || !normals.every(Number.isFinite))
  ) {
    throw new RangeError("Expected one finite normal per vertex");
  }
  if (
    cornerNormals !== undefined &&
    (!(cornerNormals instanceof Float32Array) ||
      cornerNormals.length !== data.indices.length * 3 ||
      !cornerNormals.every(Number.isFinite))
  ) {
    throw new RangeError("Expected one finite normal per triangle corner");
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
  const { api, live } = bindShape(three.BufferAttribute, data, object, [fill, lines], { wire, cornerNormals, normals });

  function setWireframe(enabled: boolean, keepSurface = false) {
    live();
    wire.visible = enabled;
    fill.visible = !enabled || keepSurface;
    fill.polygonOffset = enabled && keepSurface;
    fill.polygonOffsetUnits = 1;
  }
  return { ...api, setWireframe };
}

/** Classic anatomical presets for a whole mesh or two explicitly identified hemispheres. */
export function createSurfaceModel<
  A extends Attribute,
  M extends MeshMaterial,
  O extends Renderable<A> & { geometry: { boundingBox: Box | null; boundingSphere: Sphere | null } },
  G extends Group
>(
  three: MeshEngine<A, M, O> & { Group: new () => G; Box3: new () => Box; Sphere: new () => Sphere },
  input: SurfaceModelInput
): SurfaceModel<G, O> {
  const object = new three.Group();
  const bounds = new three.Box3();
  const parts = new Map<
    SurfacePart,
    {
      shape: Omit<SurfaceHandle<O>, "dispose">;
      dispose(): void;
      group: G;
      center: Vector;
      referenced: Uint8Array;
    }
  >();
  const split = input.whole === undefined;
  let disposed = false;
  function live() {
    if (disposed) throw new Error("Surface model disposed");
  }
  function add(part: SurfacePart, data: IndexedSurface) {
    const group = new three.Group();
    const { dispose, ...shape } = createSurface(three, data);
    const box = shape.object.geometry.boundingBox!;
    const { center } = shape.object.geometry.boundingSphere!;
    // A valid file ID may belong only to the other hemisphere. Keep one
    // bit per vertex for constant-time lookups without renumbering IDs.
    const count = data.vertices.length / 3;
    const referenced = new Uint8Array(Math.ceil(count / 8));
    parts.set(part, { shape, dispose, group, center, referenced });
    for (const id of data.indices) referenced[id >>> 3] |= 1 << (id & 7);
    const { vertex, annotate } = shape;
    function includes(id: number) {
      live();
      const { referenced } = parts.get(part)!;
      return Number.isSafeInteger(id) && id >= 0 && id < count && (referenced[id >>> 3] & (1 << (id & 7))) !== 0;
    }
    shape.vertex = id => (includes(id) ? vertex(id) : null);
    shape.annotate = (id, marker) => {
      if (!includes(id)) throw new RangeError("Vertex outside this surface part");
      return annotate(id, marker);
    };
    bounds.expandByPoint(box.min);
    bounds.expandByPoint(box.max);
    const { x, y, z } = center;
    shape.object.position.set(-x, -y, -z);
    group.add(shape.object);
    object.add(group);
  }
  function shape(part: SurfacePart) {
    live();
    return parts.get(part)?.shape ?? null;
  }
  function setView(view: SurfaceView, pivot: Point = [0, 0, 0]) {
    live();
    if (pivot.length !== 3 || ![pivot[0], pivot[1], pivot[2]].every(Number.isFinite)) {
      throw new RangeError("Invalid rotation pivot");
    }
    const q = Math.PI / 2;
    let rotation: Point;
    switch (view) {
      case "superior":
        rotation = [0, 0, 0];
        break;
      case "inferior":
        rotation = [0, Math.PI, 0];
        break;
      case "anterior":
        rotation = [-q, 0, Math.PI];
        break;
      case "posterior":
        rotation = [-q, 0, 0];
        break;
      case "medial":
        rotation = split ? [-q, 0, 0] : [q, Math.PI, q];
        break;
      case "lateral":
        rotation = [q, Math.PI, split ? 0 : -q];
        break;
      default:
        throw new RangeError("Unknown surface view");
    }
    object.position.set(...pivot);
    object.rotation.set(...rotation);
    for (const [part, { group, center, shape }] of parts) {
      const { x, y, z } = center;
      const sign = split && (view === "medial" || view === "lateral") ? (part === "left" ? -1 : 1) : 0;
      group.position.set(x - pivot[0] + sign * 100, y - pivot[1], z - pivot[2]);
      group.rotation.set(0, 0, sign * q);
      shape.setOpacity(1);
    }
  }
  function separateHalves(increment = 1) {
    live();
    const left = parts.get("left")?.group,
      right = parts.get("right")?.group;
    if (
      !left ||
      !right ||
      !Number.isFinite(increment) ||
      !Number.isFinite(left.position.x - increment) ||
      !Number.isFinite(right.position.x + increment)
    ) {
      throw new RangeError("Invalid hemisphere separation");
    }
    left.position.x -= increment;
    right.position.x += increment;
  }
  function pick(hits: readonly Intersection[], minimumOpacity = 0.25) {
    live();
    checkOpacityThreshold(minimumOpacity);
    // Preserve Raycaster depth order across shapes, including annotations.
    for (const hit of hits) {
      for (const [part, { shape }] of parts) {
        const selected = shape.pick([hit], minimumOpacity);
        if (selected) return { ...selected, part };
      }
    }
    return null;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    releaseAll(run => {
      for (const part of parts.values()) {
        run(part.dispose);
        run(() => part.group.removeFromParent());
      }
      parts.clear();
      run(() => object.removeFromParent());
    });
  }
  try {
    if (split) {
      if (!input.left || !input.right) throw new RangeError("Expected both hemispheres");
      add("left", input.left);
      add("right", input.right);
    } else {
      if (input.left !== undefined || input.right !== undefined) throw new RangeError("Expected whole or split model");
      add("whole", input.whole);
    }
    setView("superior");
    const sphere = new three.Sphere();
    bounds.getBoundingSphere(sphere);
    const { x, y, z } = sphere.center;
    return { object, shape, center: [x, y, z], setView, separateHalves, pick, dispose };
  } catch (error) {
    rollback(error, dispose);
  }
}

function checkOpacityThreshold(minimumOpacity: number) {
  if (!Number.isFinite(minimumOpacity) || minimumOpacity < 0 || minimumOpacity > 1) {
    throw new RangeError("Invalid minimum opacity");
  }
}

// Three raycasts hidden materials. Only check the marker face it hit.
// Wireframe picks intentionally use the shape's hidden fill geometry.
function hiddenMarkerMaterial({ object, face }: Intersection) {
  if (!("material" in object)) return false;
  let material = object.material;
  if (Array.isArray(material)) {
    const index = face && "materialIndex" in face ? face.materialIndex : undefined;
    if (typeof index !== "number") return false;
    material = material[index];
  }
  return typeof material === "object" && material !== null && "visible" in material && material.visible === false;
}

// Return original file IDs in hit order, even for expanded hard-edge meshes.
function hitVertices(
  hit: Intersection,
  indices: Uint16Array | Uint32Array,
  size: 2 | 3,
  expanded: boolean,
  count: number
): [number, number] | [number, number, number] | undefined {
  if (size === 2) {
    // Three reports an offset into the segment list.
    const offset = hit.index;
    if (
      offset === undefined ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset % 2 ||
      offset + 1 >= indices.length
    )
      return;
    return [indices[offset], indices[offset + 1]];
  }
  if (!hit.face) return;
  const { a, b, c } = hit.face;
  const limit = expanded ? indices.length : count;
  if (![a, b, c].every(id => Number.isSafeInteger(id) && id >= 0 && id < limit)) return;
  return expanded ? [indices[a], indices[b], indices[c]] : [a, b, c];
}

/** Each consecutive pair of indices defines one segment, including inside polylines. */
export function createLineSegments<A extends Attribute, M extends Material, O extends Renderable<A>>(
  three: {
    BufferAttribute: AttributeConstructor<A>;
    LineBasicMaterial: new () => M;
    LineSegments: new (geometry: O["geometry"] | undefined, material: M) => O;
  },
  input: IndexedShape & {
    /** Linear RGBA per segment endpoint in index order. Overrides vertex colours. */
    readonly cornerColors?: Float32Array;
  }
): ShapeHandle<O> {
  const data = buffers(input, 2);
  const { cornerColors } = input;
  if (
    cornerColors !== undefined &&
    (!(cornerColors instanceof Float32Array) ||
      cornerColors.length !== data.indices.length * 4 ||
      !cornerColors.every(c => c >= 0 && c <= 1))
  ) {
    throw new RangeError("Expected RGBA colours per segment endpoint in [0, 1]");
  }
  const material = new three.LineBasicMaterial();
  const object = new three.LineSegments(undefined, material);
  const { api } = bindShape(three.BufferAttribute, data, object, [material], { cornerColors });
  return api;
}

// A host can retain an annotation's detach function after replacing the
// scan. Clear the captured marker and shape even when called via dispose().
function once(action: (() => void) | undefined) {
  return () => {
    const run = action;
    action = undefined;
    run?.();
  };
}

// A failed attachment returns no cleanup handle. Roll back even if a host
// listener throws during teardown, and preserve the original setup error.
function rollback(error: unknown, release: () => void): never {
  try {
    release();
  } catch {
    /* Keep the setup error. */
  }
  throw error;
}

// Three dispatches synchronous removed and dispose events. Finish releasing
// the remaining resources before propagating a host listener's first error.
function releaseAll(cleanup: (run: (action: () => void) => void) => void) {
  let failure: { cause: unknown } | undefined;
  cleanup(action => {
    try {
      action();
    } catch (cause) {
      failure ??= { cause };
    }
  });
  if (failure) throw failure.cause;
}

// When one vertex has multiple normals, expand only the render attributes.
// All host-facing measurements, scalars and annotations retain the file IDs.
function copyCorners(
  source: Float32Array,
  indices: Uint16Array | Uint32Array,
  width: number,
  target: Float32Array,
  channels = width
) {
  for (let i = 0; i < indices.length; i++) {
    for (let c = 0; c < channels; c++) target[i * width + c] = source[indices[i] * width + c];
  }
}

function attachBuffers<A extends Attribute>(
  BufferAttribute: AttributeConstructor<A>,
  geometry: Geometry<A>,
  { vertices, indices, colors, count }: ReturnType<typeof buffers>,
  expanded: boolean,
  cornerColors?: Float32Array
) {
  // Allocate Three's empty bounds before attaching the file-wide position
  // attribute. Its default bounds scan every vertex, including other shapes,
  // shifting the pivot and the depth used for transparent draw ordering.
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const { boundingBox, boundingSphere } = geometry;
  const point = { x: 0, y: 0, z: 0 };
  let translucent = false;
  for (const id of indices) {
    point.x = vertices[3 * id];
    point.y = vertices[3 * id + 1];
    point.z = vertices[3 * id + 2];
    boundingBox?.expandByPoint(point);
    if (!cornerColors && colors && colors[colors.length === 4 ? 3 : 4 * id + 3] < 1) translucent = true;
  }
  if (boundingSphere) boundingBox?.getBoundingSphere(boundingSphere);
  const positions = expanded ? new Float32Array(indices.length * 3) : vertices;
  if (expanded) copyCorners(vertices, indices, 3, positions);
  else geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const channels = colors || cornerColors ? 4 : 3;
  const rgb = new Float32Array((expanded ? indices.length : count) * channels);
  if (cornerColors) {
    rgb.set(cornerColors);
    translucent = cornerColors.some((c, i) => i % 4 === 3 && c < 1);
  } else if (expanded && colors && colors.length > 4) copyCorners(colors, indices, channels, rgb);
  else if (colors) {
    for (let offset = 0; offset < rgb.length; offset += colors.length) rgb.set(colors, offset);
  } else rgb.fill(1);
  const color = new BufferAttribute(rgb, channels);
  geometry.setAttribute("color", color);
  return { channels, translucent, arrays: { vertices, indices, rgb, color } };
}

function bindShape<A extends Attribute, O extends Renderable<A>>(
  BufferAttribute: AttributeConstructor<A>,
  data: ReturnType<typeof buffers>,
  object: O,
  materials: Material[],
  {
    wire,
    normals,
    cornerNormals,
    cornerColors
  }: Pick<IndexedSurface, "normals" | "cornerNormals"> & {
    wire?: Node;
    cornerColors?: Float32Array;
  } = {}
) {
  const { size, count } = data;
  const expanded = !!(cornerNormals || cornerColors);
  const geometry = object.geometry;
  const markers = new Map<Node, { index: number; detach(): void }>();
  let attached;
  try {
    if (wire) object.add(wire);
    attached = attachBuffers(BufferAttribute, geometry, data, expanded, cornerColors);
    for (const material of materials) {
      material.vertexColors = true;
      material.transparent = attached.translucent;
      material.depthWrite = !attached.translucent;
    }
    const normal = cornerNormals ?? normals;
    if (normal) geometry.setAttribute("normal", new BufferAttribute(normal, 3));
    else if (size === 3) geometry.computeVertexNormals();
  } catch (error) {
    rollback(error, release);
  }
  const { channels, translucent, arrays } = attached;
  let storage: (typeof arrays & { values?: Float64Array }) | undefined = arrays;
  function live() {
    if (!storage) throw new Error("Surface disposed");
    return storage;
  }

  /** Stage all linear RGB triples before committing a scalar update. */
  function setScalars(input: ArrayLike<number>, map: (value: number, index: number) => Point) {
    const { rgb, color, indices } = live();
    if (input.length !== count) throw new RangeError("Expected one scalar per vertex");
    const scalars = new Float64Array(count);
    const staged = expanded ? new Float32Array(count * channels) : rgb.slice();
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
    live().values = scalars;
    // Preserve authored alpha while updating every occurrence of a vertex.
    if (expanded) copyCorners(staged, indices, channels, rgb, 3);
    else rgb.set(staged);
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
    const { vertices, values } = live();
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
    markers.get(marker)?.detach();
    const detach = once(() => {
      markers.delete(marker);
      if (marker.parent === object) marker.removeFromParent();
    });
    marker.position.set(...anchor.point);
    // Three dispatches synchronous 'added' events. A listener may dispose
    // the surface before add() returns, so register the cleanup first.
    markers.set(marker, { index, detach });
    try {
      object.add(marker);
    } catch (error) {
      rollback(error, detach);
    }
    return detach;
  }

  /** Resolve sorted Raycaster intersections to the closest original vertex. */
  function pick(hits: readonly Intersection[], minimumOpacity = 0.25) {
    const { vertices, indices } = live();
    checkOpacityThreshold(minimumOpacity);
    for (let ancestor: Node | null = object; ancestor; ancestor = ancestor.parent) {
      if (!ancestor.visible) return null;
    }
    for (const hit of hits) {
      if (hit.object !== object) {
        // Raycaster reports the mesh hit inside a host's marker group.
        for (let node: Node | null = hit.object; node?.visible; node = node.parent) {
          if (node.parent !== object) continue;
          const anchor = markers.get(node);
          if (anchor && !hiddenMarkerMaterial(hit)) return { ...vertex(anchor.index)!, annotation: true };
          break;
        }
        continue;
      }
      if (materials[0].opacity < minimumOpacity) continue;
      const candidates = hitVertices(hit, indices, size, expanded, count);
      if (!candidates) continue;
      const local = object.worldToLocal(hit.point.clone());
      let closest = candidates[0],
        best = Infinity;
      for (const index of candidates) {
        const distance =
          (local.x - vertices[3 * index]) ** 2 +
          (local.y - vertices[3 * index + 1]) ** 2 +
          (local.z - vertices[3 * index + 2]) ** 2;
        if (distance < best) {
          best = distance;
          closest = index;
        }
      }
      return { ...vertex(closest)!, annotation: false, ...(candidates.length === 2 && { segment: candidates }) };
    }
    return null;
  }

  function dispose() {
    if (!storage) return;
    storage = undefined;
    release();
  }
  function release() {
    releaseAll(run => {
      for (const marker of markers.values()) run(marker.detach);
      if (wire) run(() => wire.removeFromParent());
      run(() => object.removeFromParent());
      // Three needs the attributes during its dispose event to delete GL
      // buffers. Then drop our references without mutating shared arrays.
      run(() => geometry.dispose());
      run(() => geometry.setIndex(null));
      run(() => geometry.deleteAttribute("position"));
      run(() => geometry.deleteAttribute("color"));
      if (size === 3) run(() => geometry.deleteAttribute("normal"));
      for (const material of materials) run(() => material.dispose());
    });
  }
  return { api: { object, vertex, pick, annotate, setScalars, setOpacity, dispose }, live };
}
