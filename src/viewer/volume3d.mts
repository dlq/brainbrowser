// SPDX-License-Identifier: AGPL-3.0-or-later
import { copyPoint } from "../geometry/sampling.mjs";
import { nativeFrame, type ScalarImage } from "../geometry/scalar-image.mjs";
import type { Position } from "../geometry/voxel-geometry.mjs";
import { createStatus, describeOverlay, describeVoxel } from "./readout.mjs";
import type { VolumeTint } from "./overlay.mjs";
import { palettes, type ColorMap } from "./palette.mjs";
import { PendingSliceContext } from "./png.mjs";

export interface VolumeCamera {
  /** Degrees around superior, from posterior towards right. */
  readonly yaw: number;
  /** Degrees above the axial plane. */
  readonly pitch: number;
  readonly zoom: number;
}
export type Octant = readonly [1 | -1, 1 | -1, 1 | -1];
export interface VolumeDisplay {
  readonly camera: VolumeCamera;
  /** Scalar low and high, or the finite range of this frame. */
  readonly window: readonly [number, number] | null;
  /** Signs in RAS order, independent of the camera and stored axis order. */
  readonly cutaway: Octant | null;
  /** World axes by default. Use rasVoxel to follow the three native slice planes. */
  readonly cutawaySpace?: "worldMM" | "rasVoxel";
}
export const defaultVolumeDisplay: VolumeDisplay = Object.freeze({
  camera: Object.freeze({ yaw: 35, pitch: 25, zoom: 1 }), window: null, cutaway: null
});

const degrees = 180 / Math.PI;

/** Orient the camera towards the centre from one anatomical octant. */
export function faceOctant([x, y, z]: Octant, zoom = 1): VolumeCamera {
  return { yaw: degrees * Math.atan2(x, -y), pitch: degrees * Math.asin(z / Math.sqrt(3)), zoom };
}

// A signed permutation carries the three native cut directions back to the
// stored grid. Subtract the transformed origin to cancel flip translations.
function storedOctant(image: ScalarImage, signs: Octant) {
  const origin = copyPoint(image.locate({ space: "rasVoxel", xyz: [0, 0, 0] }).storedVoxel);
  const step = image.locate({ space: "rasVoxel", xyz: signs }).storedVoxel;
  return step.map((v, axis) => v - origin[axis]);
}

// Full-screen triangle. A single fragment program performs both compositing
// and picking so cut planes, opacity and sample locations cannot diverge.
const vertex = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;
const fragment = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler3D volume;
uniform highp sampler3D tintMap;
uniform float tintOpacity;
uniform bool isLabel;
uniform vec3 labelColor;
uniform mat3 storedBasis;
uniform mat3 faceHigh, faceLow;
uniform float rayScale;
uniform vec3 across, up, direction, crosshair, corner;
uniform vec2 viewport, range;
uniform bool picking, nativeCuts, inverted;
uniform vec3 stops[9];
uniform int segments;
out vec4 result;

// Ray parameter at a stored grid face, split into whole and residual
// parts. The pixel and face offsets are integers or half-integers.
vec2 face(int axis, vec2 pixel, float offset) {
  vec3 p = vec3(pixel, offset);
  float high = dot(faceHigh[axis], p);
  float whole = roundEven(high);
  return vec2(whole, (high - whole) + dot(faceLow[axis], p));
}

void main() {
  result = vec4(0.0, 0.0, 0.0, picking ? 0.0 : 1.0);
  ivec3 size = textureSize(volume, 0);
  vec2 pixel = gl_FragCoord.xy - 0.5 * viewport;
  // Coordinates are relative to the physical image centre. The stored box
  // runs from 0 to size, with voxel centres at half-integers.
  vec3 storedPlane = storedBasis[0] * pixel.x + storedBasis[1] * pixel.y;
  vec3 origin = storedPlane + 0.5 * vec3(size);
  vec3 stepDir = storedBasis[2];
  vec3 cutX = (nativeCuts ? storedBasis[0] : across) * pixel.x;
  vec3 cutY = (nativeCuts ? storedBasis[1] : up) * pixel.y;
  vec3 cutPlane = cutX + cutY;
  vec3 cutStep = nativeCuts ? stepDir : direction;
  const float epsilon = 1.1920929e-7;
  vec2 entry = vec2(-1e30, 0.0), exitPoint = vec2(1e30, 0.0);
  vec3 halfSize = 0.5 * vec3(size);
  for (int axis = 0; axis < 3; ++axis) {
    float v = stepDir[axis];
    if (abs(v) < 1e-12) {
      // A parallel ray stays in one cell. Resolve that cell once, including
      // the two outer faces. Only the residual dot product can round here.
      float edge = roundEven(origin[axis]), offset = edge - halfSize[axis];
      vec2 gap = face(axis, pixel, offset);
      float residual = dot(abs(faceLow[axis]), abs(vec3(pixel, offset)));
      float tolerance = 4.0 * epsilon * (residual + epsilon * halfSize[axis]);
      float cell = edge - (gap.x + gap.y > tolerance ? 1.0 : 0.0);
      if (cell < 0.0 || cell >= float(size[axis])) return;
      origin[axis] = cell + 0.5;
      stepDir[axis] = 0.0;
    } else {
      float end = halfSize[axis] * sign(v);
      vec2 a = face(axis, pixel, -end), b = face(axis, pixel, end);
      if (a.x + a.y > entry.x + entry.y) entry = a;
      if (b.x + b.y < exitPoint.x + exitPoint.y) exitPoint = b;
    }
  }
  float near = (entry.x + entry.y) / rayScale;
  vec2 chord = exitPoint - entry;
  float lengthMM = (chord.x + chord.y) / rayScale;
  if (lengthMM <= 0.0) return;
  // faceProjection scales t by 1024 * max(speed) / max(size).
  // Convert the split chord directly to half-voxel steps. Going via mm
  // can round the count across an integer and move every midpoint.
  float factor = float(max(size.x, max(size.y, size.z))) / 512.0;
  float steps = (chord.x + chord.y) * factor;
  float count = clamp(ceil(steps - 2.0 * epsilon * steps), 1.0, 4096.0);
  float dt = lengthMM / count;
  vec3 speed = abs(stepDir);
  // A parallel ray can lose its entire chord to a rounded screen offset.
  // Bound only that projection's rounding error. Crossing rays stay strict.
  vec3 error = epsilon * (abs(cutX) + abs(cutY) + abs(crosshair));
  vec3 boundary = mix(vec3(0.0), error, equal(cutStep, vec3(0.0)));
  float remaining = 1.0, strongest = 0.0;
  vec3 brightness = vec3(0.0);
  uint hit = 0u;
  for (int i = 0; i < int(count); ++i) {
    float t = near + (float(i) + 0.5) * dt;
    vec3 point = cutPlane + t * cutStep;
    if (all(greaterThan(corner * (point - crosshair), boundary))) continue;
    vec3 samplePoint = origin + stepDir * t;
    vec3 cell = floor(samplePoint);
    // At a face, rounding origin + t*stepDir can change a pick by a
    // whole voxel. Compare this midpoint with the face crossing instead.
    vec3 edge = roundEven(samplePoint);
    bvec3 close = lessThanEqual(abs(samplePoint - edge), 8.0 * epsilon * (halfSize + abs(t) * speed));
    if (any(close)) {
      for (int j = 0; j < 3; ++j) {
        if (!close[j]) continue;
        vec2 crossing = face(j, pixel, edge[j] - halfSize[j]);
        float weight = 2.0 * float(i) + 1.0;
        vec2 delta = (2.0 * count - weight) * (entry - crossing) + weight * (exitPoint - crossing);
        // The two residual differences have weights adding to 2*count.
        // Resolve ties within their float32 error toward the higher cell.
        // Keep the exact integer sum separate through shader optimisation.
        float distance = (roundEven(delta.x) + delta.y) * sign(stepDir[j]);
        cell[j] = edge[j] - (distance < -4.0 * epsilon * (2.0 * count) ? 1.0 : 0.0);
      }
    }
    ivec3 index = clamp(ivec3(cell), ivec3(0), size - 1);
    float raw = texelFetch(volume, index, 0).r;
    if (isnan(raw) || isinf(raw)) continue;
    float level = range.y == 0.0 ? (raw > range.x ? 1.0 : 0.0) : clamp((raw - range.x) / range.y, 0.0, 1.0);
    if (inverted) level = 1.0 - level;
    float alpha = 1.0 - exp(-level * level * dt);
    // Opacity and picking depend on scalar intensity, independent of hue.
    float weight = remaining * alpha;
    float light = weight * level;
    vec3 color = vec3(level);
    if (segments != 0) {
      float t = floor(level * 255.0 + 0.5) * float(segments) / 255.0;
      int j = min(segments - 1, int(t));
      color = mix(stops[j], stops[j + 1], t - float(j));
    }
    // Only colour changes. Opacity, early termination and the selected
    // base sample stay identical even under a completely opaque tint.
    if (tintOpacity > 0.0 && weight > 0.0 && !picking) {
      vec4 tint = texelFetch(tintMap, index, 0);
      if (isLabel) tint = vec4(labelColor, tint.r);
      color = mix(color, tint.rgb, tint.a * tintOpacity);
    }
    brightness += weight * color;
    if (picking && light > strongest) {
      strongest = light;
      hit = uint(1 + index.x + size.x * (index.y + size.y * index.z));
    }
    remaining *= 1.0 - alpha;
    if (remaining < 0.001) break;
  }
  // Encode a one-based stored index in RGBA8. Zero means an empty ray.
  if (picking) result = vec4(uvec4(hit, hit >> 8, hit >> 16, hit >> 24) & 255u) / 255.0;
  else result = vec4(brightness, 1.0);
}`;

type GL = WebGL2RenderingContext;

// Solve t = (face - across*x - up*y) / direction for each stored axis.
// Scale the full chord to roughly 1024 units so whole parts multiplied
// by the midpoint weights fit the float32 significand. For a parallel
// ray use signed separation instead. Split at a power of two so the
// coarse dot product of the half-integer inputs is exact on the GPU.
function faceProjection(basis: number[], size: readonly number[], width: number, height: number) {
  const speed = Math.max(...basis.slice(6).map(Math.abs));
  const scale = 1024 * speed / Math.max(...size);
  const parallel = (v: number) => Math.abs(Math.fround(v)) < Math.fround(1e-12);
  if (parallel(speed) || !Number.isFinite(Math.fround(scale))) {
    throw new RangeError("Physical geometry exceeds float32 display limits");
  }
  const high: number[] = [], low: number[] = [];
  for (let i = 0; i < 3; i++) {
    const v = basis[i + 6];
    const factor = parallel(v) ? 1 : scale / v;
    const row = [-basis[i] * factor, -basis[i + 3] * factor, factor];
    const bound = Math.abs(row[0]) * width + Math.abs(row[1]) * height + Math.abs(row[2]) * size[i];
    if (!Number.isFinite(Math.fround(bound))) {
      throw new RangeError("Physical geometry exceeds float32 display limits");
    }
    const units = 2 ** (22 - Math.ceil(Math.log2(bound)));
    for (const value of row) {
      const part = Math.round(value * units) / units;
      high.push(part);
      low.push(value - part);
    }
  }
  return { scale, high, low };
}

function compile(gl: GL) {
  const program = gl.createProgram();
  if (!program) throw new Error("Cannot allocate a WebGL2 volume program");
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Cannot allocate a WebGL2 volume shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error("Cannot compile volume shader. " + gl.getShaderInfoLog(shader));
      }
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error("Cannot link volume shaders. " + gl.getProgramInfoLog(program));
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  }
}

// WebGL copies the client data before returning. Reuse one bounded staging
// buffer across the base volume, registered layer and subsequent frames.
// Prefer whole planes, splitting rows only if a plane exceeds the budget.
function textureUploader(gl: GL) {
  const limit = 4 * 1024 * 1024;
  let buffer: ArrayBuffer;
  return function transfer(dimensions: ScalarImage["dimensions"], internal: number,
    fill: (buffer: ArrayBuffer, start: number, count: number) => void) {
    const [nx, ny, nz] = dimensions;
    const format = internal === gl.RGBA8 ? gl.RGBA : gl.RED;
    const floating = internal === gl.R32F;
    const type = floating ? gl.FLOAT : gl.UNSIGNED_BYTE;
    const rowBytes = nx * (internal === gl.R8 ? 1 : 4);
    const bytes = rowBytes * ny * nz;
    const size = Math.min(bytes, limit);
    if (!buffer || buffer.byteLength < size) buffer = new ArrayBuffer(size);
    const data = floating ? new Float32Array(buffer) : new Uint8Array(buffer);
    if (bytes <= limit) {
      fill(buffer, 0, nx * ny * nz);
      gl.texImage3D(gl.TEXTURE_3D, 0, internal, nx, ny, nz, 0, format, type, data);
      check();
      return;
    }
    gl.texImage3D(gl.TEXTURE_3D, 0, internal, nx, ny, nz, 0, format, type, null);
    check();
    const rows = Math.floor(limit / rowBytes);
    const depth = Math.max(1, Math.floor(rows / ny));
    for (let z = 0; z < nz; z += depth) {
      const endZ = Math.min(z + depth, nz);
      for (let y = 0; y < ny; y += rows) {
        const endY = Math.min(y + rows, ny);
        fill(buffer, nx * (y + ny * z), nx * (endY - y) * (endZ - z));
        gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, y, z, nx, endY - y, endZ - z, format, type, data);
      }
    }
    // Querying GL errors after each slab stalls the command queue.
    check();
    function check() {
      if (gl.getError() !== gl.NO_ERROR) throw new Error("Cannot upload WebGL2 volume texture. Use slices.");
    }
  };
}

type Transfer = ReturnType<typeof textureUploader>;

// Hosts and registered reslices may need coordinates rather than flat
// offsets. Reuse one triplet throughout the traversal in that case.
function coordinates(image: ScalarImage) {
  const [nx, ny] = image.dimensions;
  const xyz: [number, number, number] = [0, 0, 0];
  return (index: number) => {
    xyz[0] = index % nx;
    xyz[1] = Math.floor(index / nx) % ny;
    xyz[2] = Math.floor(index / (nx * ny));
    return xyz;
  };
}

function upload(gl: GL, transfer: Transfer, image: ScalarImage, frame: number): readonly [number, number] {
  const [nx, ny, nz] = image.dimensions;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
    throw new RangeError("Frame outside image");
  }
  const limit = Math.min(2048, gl.getParameter(gl.MAX_3D_TEXTURE_SIZE));
  const count = nx * ny * nz;
  if (![nx, ny, nz].every(n => Number.isSafeInteger(n) && n > 0 && n <= limit) ||
      count > 128 * 1024 * 1024 / Float32Array.BYTES_PER_ELEMENT) {
    throw new RangeError("Frame exceeds the 3D texture dimension or 128 MiB frame limit. Use slices.");
  }
  // R32F with nearest sampling is core WebGL2. No float filtering or float
  // framebuffer extensions are required. Measurement APIs retain source precision.
  const xyz = coordinates(image);
  const direct = nativeFrame(image, frame);
  let min = Infinity, max = -Infinity;
  transfer(image.dimensions, gl.R32F, (buffer, start, length) => {
    const data = new Float32Array(buffer);
    for (let i = 0; i < length; i++) {
      const index = start + i;
      const sample = direct ? direct(index) : image.sample({ space: "storedVoxel", xyz: xyz(index) }, frame);
      if (sample === null) {
        if (!image.presentation?.isPadding?.({ space: "storedVoxel", xyz: xyz(index) }, frame)) {
          throw new RangeError("Load the entire frame for 3D viewing or use slices.");
        }
        data[i] = NaN; // Skip explicit padding before applying polarity.
        continue;
      }
      const value = Math.fround(sample);
      if (Number.isFinite(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
      data[i] = value;
    }
  });
  if (!Number.isFinite(min)) throw new RangeError("Frame has no finite float32 samples");
  return min !== max ? [min, max] : [Math.min(0, min), Math.max(0, max) || 1];
}

interface Scene {
  image: ScalarImage;
  position: Position;
  frame: number;
  display: VolumeDisplay;
  colorMap: ColorMap;
  tint?: VolumeTint;
  // Keep the measurement with the texture when a paged seek evicts its samples.
  measurement?: string;
}

// The base upload has already checked the dimensions and 128 MiB R32F limit.
// Resolve registration in double precision at exactly the same base centres
// as the slices. Only display bytes go to the GPU, never quantitative labels.
function uploadTint(gl: GL, transfer: Transfer, image: ScalarImage, tint: VolumeTint) {
  const mask = tint.label !== null;
  const xyz = coordinates(image);
  const read = tint.contiguous ?? ((index: number) => tint.sample(xyz(index)));
  function fill(buffer: ArrayBuffer, start: number, length: number) {
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < length; i++) {
      const value = read(start + i);
      if (mask) bytes[i] = value === null || value === 0 ? 0 : 255;
      else if (value === null) bytes.fill(0, 4 * i, 4 * i + 4);
      else {
        const color = tint.color(value)!;
        for (let c = 0; c < 3; c++) bytes[4 * i + c] = Math.round(color[c]);
        bytes[4 * i + 3] = 255;
      }
    }
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  try {
    transfer(image.dimensions, mask ? gl.R8 : gl.RGBA8, fill);
  } finally {
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }
}

function renderer(gl: GL) {
  const program = compile(gl);
  const transfer = textureUploader(gl);
  const texture = gl.createTexture();
  if (!texture) {
    gl.deleteProgram(program);
    throw new Error("Cannot allocate a WebGL2 volume texture");
  }
  gl.useProgram(program);
  gl.disable(gl.DITHER);
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  let cached: { image: ScalarImage; frame: number; range: readonly [number, number] } | undefined;

  let tintTexture: WebGLTexture | null = null;
  let activeTint: VolumeTint | undefined;
  function updateTint(image: ScalarImage, tint?: VolumeTint) {
    if (tint === activeTint) return;
    if (tint) {
      // Opacity, label colour and slice outlines do not change the R8
      // occupancy mask. A new source, frame or mapping must re-sample it.
      const prior = activeTint?.binding, next = tint.binding;
      const reuse = tint.label && activeTint?.label && activeTint.index === tint.index &&
        prior?.image === next.image && prior.registration === next.registration &&
        prior.source.id === next.source.id && prior.source.revision === next.source.revision;
      if (!reuse) {
        // A failed transfer can already have replaced part of the texture.
        // Never reuse a previous mask after a host reader throws mid-frame.
        activeTint = undefined;
        tintTexture ??= gl.createTexture();
        if (!tintTexture) throw new Error("Cannot allocate the registered 3D texture");
        gl.activeTexture(gl.TEXTURE1);
        try {
          gl.bindTexture(gl.TEXTURE_3D, tintTexture);
          gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          uploadTint(gl, transfer, image, tint);
        } catch (error) {
          gl.deleteTexture(tintTexture);
          tintTexture = null;
          gl.uniform1i(uniform("tintMap"), 0);
          gl.uniform1f(uniform("tintOpacity"), 0);
          throw error;
        } finally {
          gl.activeTexture(gl.TEXTURE0);
        }
      }
      gl.uniform1i(uniform("isLabel"), Number(!!tint.label));
      if (tint.label) gl.uniform3fv(uniform("labelColor"), tint.label.map(v => v / 255));
    } else {
      gl.deleteTexture(tintTexture);
      tintTexture = null;
    }
    gl.uniform1i(uniform("tintMap"), tint ? 1 : 0);
    gl.uniform1f(uniform("tintOpacity"), tint?.opacity ?? 0);
    activeTint = tint;
  }

  let activeMap: ColorMap | undefined;
  function draw({ image, position, frame, display, colorMap, tint }: Scene) {
    if (activeMap !== colorMap) {
      if (typeof colorMap !== "string" || !Object.hasOwn(palettes, colorMap)) throw new RangeError("Unknown colour map");
      const stops = palettes[colorMap];
      gl.uniform1i(uniform("segments"), colorMap === "gray" ? 0 : stops.length - 1);
      if (colorMap !== "gray") gl.uniform3fv(uniform("stops[0]"), stops.flat().map(v => v / 255));
      activeMap = colorMap;
    }
    const { affineMM, inverseMM } = image.transform;
    if (!affineMM || !inverseMM) throw new RangeError("3D viewing requires physical world coordinates");
    const { yaw, pitch, zoom } = display.camera;
    if (![yaw, pitch, zoom].every(Number.isFinite) || Math.abs(pitch) > 90 || zoom < 0.25 || zoom > 8) {
      throw new RangeError("Use a finite camera, pitch within ±90° and zoom from 0.25 to 8");
    }
    const { cutaway: corner, cutawaySpace = "worldMM" } = display;
    if (corner !== null && (!Array.isArray(corner) || corner.length !== 3 ||
        !Array.from(corner).every(v => v === -1 || v === 1))) {
      throw new RangeError("Expected three anatomical octant signs");
    }
    if (cutawaySpace !== "worldMM" && cutawaySpace !== "rasVoxel") throw new RangeError("Unknown cutaway space");
    const nativeCuts = corner !== null && cutawaySpace === "rasVoxel";
    const signs = nativeCuts ? storedOctant(image, corner) : corner;
    const [nx, ny, nz] = image.dimensions;
    const [i, j, k] = image.locate(position).storedVoxel;
    const offsets = [i - (nx - 1) / 2, j - (ny - 1) / 2, k - (nz - 1) / 2];
    const [x, y, z] = offsets;
    const axes = affineMM.slice(0, 3);
    const size = axes.map(([a, b, c]) => Math.abs(a*nx) + Math.abs(b*ny) + Math.abs(c*nz));
    const centre = axes.map(([a, b, c], r) => {
      // An oblique inverse followed by this dot product can leave a few
      // double-precision ulps on a central plane. Preserve exact zero
      // for the shader's strict sign test, relative to this axis's extent.
      const offset = nativeCuts ? offsets[r] : a*x + b*y + c*z;
      const extent = nativeCuts ? image.dimensions[r] : size[r];
      return Math.abs(offset) <= 8 * Number.EPSILON * extent ? 0 : offset;
    });
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    const mm = Math.hypot(...size) / (zoom * Math.min(width, height));
    const a = yaw / degrees, b = pitch / degrees;
    // Keep exact axial views on their boundary planes at right angles.
    const snap = (n: number) => Math.abs(n) < 1e-14 ? 0 : n;
    const ca = snap(Math.cos(a)), sa = snap(Math.sin(a)), cb = snap(Math.cos(b)), sb = snap(Math.sin(b));
    const across = [ca*mm, sa*mm, 0], up = [-sa*sb*mm, ca*sb*mm, cb*mm], direction = [-sa*cb, ca*cb, -sb];
    // Project once in double precision. Rounding the inverse and camera
    // separately to float32 can tilt a ray out of a native cut plane.
    const inverse = inverseMM.slice(0, 3);
    const storedBasis = [across, up, direction].flatMap(([u, v, w]) => inverse.map(([r, s, t]) => {
      const dot = r*u + s*v + t*w;
      const scale = Math.abs(r*u) + Math.abs(s*v) + Math.abs(t*w);
      return Math.abs(dot) <= 8 * Number.EPSILON * scale ? 0 : dot;
    }));
    if (!(Math.fround(mm) > 0) || ![mm, ...centre, ...storedBasis].every(v => Number.isFinite(Math.fround(v)))) {
      throw new RangeError("Physical geometry exceeds float32 display limits");
    }
    const faces = faceProjection(storedBasis, image.dimensions, width, height);
    if (cached?.image !== image || cached.frame !== frame) {
      cached = undefined;
      cached = { image, frame, range: upload(gl, transfer, image, frame) };
    }
    updateTint(image, tint);
    const [lo, hi] = display.window ?? image.presentation?.window ?? cached.range;
    const threshold = display.window === null && image.presentation && lo === hi;
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(Math.fround(lo)) ||
        !Number.isFinite(Math.fround(hi - lo)) || (!threshold && Math.fround(hi) <= Math.fround(lo))) {
      throw new RangeError("Expected an increasing float32 intensity window");
    }
    gl.viewport(0, 0, width, height);
    gl.uniform2f(uniform("viewport"), width, height);
    gl.uniform2f(uniform("range"), lo, hi - lo);
    gl.uniform1i(uniform("inverted"), Number(image.presentation?.inverted === true));
    gl.uniform3fv(uniform("across"), across);
    gl.uniform3fv(uniform("up"), up);
    gl.uniform3fv(uniform("direction"), direction);
    gl.uniform3fv(uniform("crosshair"), centre);
    gl.uniform1i(uniform("nativeCuts"), Number(nativeCuts));
    gl.uniform3fv(uniform("corner"), signs ?? [0, 0, 0]);
    gl.uniformMatrix3fv(uniform("storedBasis"), false, storedBasis);
    gl.uniform1f(uniform("rayScale"), faces.scale);
    gl.uniformMatrix3fv(uniform("faceHigh"), false, faces.high);
    gl.uniformMatrix3fv(uniform("faceLow"), false, faces.low);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // A rejected command leaves the previous frame in the preserved buffer.
    // Check before publishing its replacement's measurement or PNG.
    if (gl.getError() !== gl.NO_ERROR) throw new Error("Cannot draw WebGL2 volume. Use slices.");
  }

  function pick(x: number, y: number): Position | null {
    if (!cached) return null;
    const pixel = new Uint8Array(4);
    gl.enable(gl.SCISSOR_TEST);
    try {
      gl.scissor(x, y, 1, 1);
      const picking = uniform("picking");
      gl.uniform1i(picking, 1);
      try {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      } finally {
        gl.uniform1i(picking, 0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } finally {
      gl.disable(gl.SCISSOR_TEST);
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error("Cannot pick a WebGL2 volume sample. Use slices.");
    const index = new DataView(pixel.buffer).getUint32(0, true) - 1;
    const [nx, ny, nz] = cached.image.dimensions;
    if (index < 0 || index >= nx * ny * nz) return null;
    return { space: "storedVoxel", xyz: [index % nx, Math.floor(index / nx) % ny, Math.floor(index / (nx * ny))] };
  }
  return {
    draw, pick,
    dispose() {
      cached = undefined;
      activeTint = undefined;
      gl.deleteTexture(tintTexture);
      gl.deleteTexture(texture);
      gl.useProgram(null);
      gl.deleteProgram(program);
    }
  };
}

/** Orthographic RAS volume projection. Pointer and keyboard picks select the
 * sample contributing most to a ray. Press Enter to aim or select.
 * A paged host can defer pick announcements while the displayed frame is evicted. */
export function createVolumeView(
  element: HTMLElement, select: (position: Position) => void,
  onCamera?: (camera: VolumeCamera) => void, onError?: (error: Error) => void,
  frameResident: () => boolean = () => true
) {
  const doc = element.ownerDocument;
  const panel = doc.createElement("div");
  Object.assign(panel.style, { position: "relative", width: "100%", height: "100%", overflow: "clip" });
  const canvas = panel.appendChild(doc.createElement("canvas"));
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-label", "3D volume");
  canvas.style.display = "block";
  canvas.style.outlineOffset = "-3px";
  canvas.style.width = canvas.style.height = "100%";
  // Size from the panel even when the host caps other canvases. Keep
  // the default 300:150 ratio for an auto height so changing the WebGL
  // buffer cannot feed a new intrinsic height back into ResizeObserver.
  canvas.style.maxWidth = canvas.style.maxHeight = "100%";
  canvas.style.aspectRatio = "2 / 1";
  canvas.style.touchAction = "none";
  const context = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: false,
    antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!context) throw new Error("WebGL2 is unavailable. Use the slice viewer.");
  const gl = context;
  let gpu: ReturnType<typeof renderer> | undefined;
  try {
    gpu = renderer(gl);
  } catch (error) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  let scene: Scene | undefined;
  let disposed = false;
  const lifetime = new AbortController();
  const listener = { signal: lifetime.signal };
  const status = createStatus(panel);
  const marker = panel.appendChild(doc.createElement("span"));
  marker.setAttribute("aria-hidden", "true");
  Object.assign(marker.style, { position: "absolute", pointerEvents: "none", width: "9px", height: "9px",
    border: "2px solid #60e9db", boxShadow: "0 0 0 1px black, inset 0 0 0 1px black",
    borderRadius: "50%", transform: "translate(-50%, -50%)" });

  // Keep the keyboard target in raster coordinates, independent of CSS size
  // and device scale. Its ring never changes the sampled WebGL image.
  let aim: { x: number; y: number } | undefined;
  const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
  const baseKeys = arrows.join(" ") + " Enter Space ";
  const aimKeys = "Home Escape " + arrows.map(key => "Shift+" + key).join(" ");
  const controls = "Arrow keys rotate. Plus and minus zoom. Enter or Space starts aiming.";
  const aiming = "Arrow keys move one pixel. Hold Shift for larger steps. Home centres the target. " +
    "Enter or Space selects. Escape cancels.";
  function readout({ image, frame, tint }: Scene, point: Position) {
    const voxel = describeVoxel(image, point, frame);
    const xyz = tint && image.locate(point).nearestStoredVoxel;
    return voxel + (tint && xyz ? describeOverlay(tint.index, tint.selected(xyz)) : "");
  }
  function cameraInfo(camera: VolumeCamera) {
    return "Yaw " + Math.round(camera.yaw) + " degrees, pitch " + Math.round(camera.pitch) +
      " degrees, zoom " + Math.round(100 * camera.zoom) + " percent.";
  }
  function describe() {
    if (!scene?.measurement) return "";
    const { measurement, display: { camera, cutaway, cutawaySpace } } = scene;
    const basis = cutawaySpace === "rasVoxel" ? "Native slice cutaway " : "Cutaway ";
    const corner = cutaway ? basis + (cutaway[0] > 0 ? "right" : "left") +
      (cutaway[1] > 0 ? " anterior" : " posterior") + (cutaway[2] > 0 ? " superior." : " inferior.") : "No cutaway.";
    const location = aim ? "Column " + (aim.x + 1) + " of " + canvas.width +
      ", row " + (aim.y + 1) + " of " + canvas.height + "." : cameraInfo(camera);
    const info = [measurement, corner, location, aim ? aiming : controls].join(" ");
    if (canvas.getAttribute("aria-description") !== info) canvas.setAttribute("aria-description", info);
    return location;
  }
  function setTarget(next?: typeof aim) {
    if (!next || !aim) {
      marker.hidden = !next;
      canvas.setAttribute("aria-keyshortcuts", baseKeys + (next ? aimKeys : "= -"));
    }
    aim = next;
    if (aim) {
      marker.style.left = (aim.x + 0.5) * 100 / canvas.width + "%";
      marker.style.top = (aim.y + 0.5) * 100 / canvas.height + "%";
    }
    return describe();
  }
  setTarget();

  function discard() {
    scene = undefined;
    drag = undefined;
    stopAiming();
    canvas.removeAttribute("aria-description");
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  let requested: Scene | undefined;
  function paint(next: Scene) {
    if (!gpu || disposed || gl.isContextLost()) return;
    // A borrowed decoder may synchronously move the cursor while filling
    // a texture or reading a label. Finish using the shared upload buffer
    // before drawing the most recent request.
    if (requested) {
      requested = next;
      return;
    }
    scene = undefined;
    const width = element.clientWidth || 320, height = element.clientHeight || 320;
    const scale = Math.min(window.devicePixelRatio || 1, 1024 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    if (aim && (canvas.width !== w || canvas.height !== h)) stopAiming();
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    try {
      requested = next;
      while (!disposed && gpu) {
        next = requested;
        gpu.draw(next);
        if (disposed || next !== requested) continue;
        next.measurement ??= readout(next, next.position);
        if (disposed || next !== requested) continue;
        scene = next;
        describe();
        break;
      }
    } catch (error) {
      // Never leave stale anatomy visible after a refused frame.
      discard();
      throw error;
    } finally {
      requested = undefined;
    }
  }
  function draw(image: ScalarImage, position: Position, frame: number, display: VolumeDisplay,
                colorMap: ColorMap = "gray", tint?: VolumeTint) {
    if (disposed) return;
    if (status.textContent) status.textContent = "";
    if (!gpu || gl.isContextLost()) {
      scene = { image, position, frame, display, colorMap, tint };
      throw new Error("WebGL2 context lost. Use slices until it recovers.");
    }
    paint({ image, position, frame, display, colorMap, tint });
  }

  // Event-driven redraws have no caller waiting for a thrown error.
  function redraw(next: Scene) {
    try {
      paint(next);
      return scene === next;
    } catch (error) {
      onError?.(error as Error);
      return false;
    }
  }
  function change(yaw: number, pitch: number, factor = 1) {
    if (!scene || !gpu) return;
    const { display } = scene;
    const camera = { yaw, pitch: Math.max(-90, Math.min(90, pitch)),
      zoom: Math.max(0.25, Math.min(8, display.camera.zoom * factor)) };
    if (redraw({ ...scene, display: { ...display, camera } })) onCamera?.(camera);
  }
  function pick(x: number, y: number, keyboard: boolean) {
    if (!scene || !gpu || gl.isContextLost() || !Number.isFinite(x) || !Number.isFinite(y) ||
        x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    let point;
    try {
      point = gpu.pick(x, canvas.height - 1 - y);
    } catch (error) {
      discard();
      onError?.(error as Error);
      return;
    }
    const picked = scene;
    if (point) {
      try {
        select(point);
      } catch (error) {
        // A linked slice can reject an otherwise valid GPU pick before
        // changing the selection. Keep the scene and let the user retry.
        if (!(error instanceof PendingSliceContext)) throw error;
        status.textContent = "Selection unchanged. Retry after the slices return.";
        return;
      }
    }
    if (keyboard && scene?.image === picked.image && scene.frame === picked.frame) {
      // Standalone callers can handle the pick without redrawing. The
      // embedded viewer redraws synchronously or queues it for a later frame.
      if (!point) status.textContent = "No visible sample.";
      else if (!frameResident()) status.textContent = "Waiting for the image frame";
      else status.textContent = scene === picked ? readout(scene, point) : scene.measurement ?? "";
    }
  }
  function stopAiming() {
    if (aim) setTarget();
    if (status.textContent) status.textContent = "";
  }
  canvas.addEventListener("blur", stopAiming, listener);
  canvas.addEventListener("keydown", event => {
    const key = event.key;
    if (!scene || !gpu || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey ||
        event.altKey || (event.shiftKey && key !== "+" && !(aim && arrows.includes(key)))) return;
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      if (aim) {
        const { x, y } = aim;
        setTarget();
        pick(x, y, true);
      } else {
        status.textContent = setTarget({ x: Math.floor(canvas.width / 2), y: Math.floor(canvas.height / 2) }) + " " + aiming;
      }
      return;
    }
    if (aim) {
      if (key === "Escape") {
        setTarget();
        status.textContent = controls;
      } else if (key === "Home" || arrows.includes(key)) {
        const move = (n: number, size: number, delta: number) => {
          if (key === "Home") return Math.floor(size / 2);
          const step = event.shiftKey ? Math.max(1, Math.round(size / 10)) : 1;
          return Math.max(0, Math.min(size - 1, n + delta * step));
        };
        status.textContent = setTarget({
          x: move(aim.x, canvas.width, Number(key === "ArrowRight") - Number(key === "ArrowLeft")),
          y: move(aim.y, canvas.height, Number(key === "ArrowDown") - Number(key === "ArrowUp"))
        });
      } else return;
      event.preventDefault();
      return;
    }
    const { yaw, pitch } = scene.display.camera;
    switch (key) {
      case "ArrowRight": change(yaw + 5, pitch); break;
      case "ArrowLeft": change(yaw - 5, pitch); break;
      case "ArrowUp": change(yaw, pitch + 5); break;
      case "ArrowDown": change(yaw, pitch - 5); break;
      case "+": case "=": change(yaw, pitch, 1.1); break;
      case "-": change(yaw, pitch, 1 / 1.1); break;
      default: return;
    }
    if (scene) status.textContent = cameraInfo(scene.display.camera);
    event.preventDefault();
  }, listener);
  canvas.addEventListener("wheel", event => {
    if (!scene || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    stopAiming();
    const { yaw, pitch } = scene.display.camera;
    change(yaw, pitch, Math.exp(-0.001 * event.deltaY));
  }, { ...listener, passive: false });
  let drag: { id: number; x: number; y: number; camera: VolumeCamera; moved: boolean } | undefined;
  canvas.addEventListener("pointerdown", event => {
    if (!scene || !event.isPrimary || event.button !== 0) return;
    stopAiming();
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, camera: scene.display.camera, moved: false };
  }, listener);
  canvas.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) > 3) drag.moved = true;
    if (drag.moved) change(drag.camera.yaw - dx * 0.5, drag.camera.pitch + dy * 0.5);
  }, listener);
  canvas.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const { moved } = drag;
    drag = undefined;
    if (!gpu || !scene || moved) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * canvas.width);
    const y = Math.floor((event.clientY - rect.top) / rect.height * canvas.height);
    pick(x, y, false);
  }, listener);
  canvas.addEventListener("lostpointercapture", () => { drag = undefined; }, listener);
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    stopAiming();
    canvas.removeAttribute("aria-description");
    gpu = undefined;
    onError?.(new Error("WebGL2 context lost. Slice viewing remains available."));
  }, listener);
  canvas.addEventListener("webglcontextrestored", () => {
    try {
      gpu = renderer(gl);
      if (scene) paint(scene);
    } catch (error) {
      onError?.(error as Error);
    }
  }, listener);
  const resize = new ResizeObserver(() => { if (scene) redraw(scene); });
  element.appendChild(panel);
  resize.observe(element);
  return {
    draw,
    /** Refresh at the current panel size and copy in the same task. */
    captureCanvas() {
      if (!scene || !gpu || disposed || gl.isContextLost()) throw new Error("No volume image to export");
      paint(scene);
      if (gl.isContextLost()) throw new Error("Lost volume image during export");
      return canvas;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      lifetime.abort();
      resize.disconnect();
      scene = undefined;
      gpu?.dispose();
      gpu = undefined;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      panel.remove();
    }
  };
}
