// SPDX-License-Identifier: AGPL-3.0-or-later
import { copyPoint } from "../geometry/viewer.mjs";
import type { Position, ScalarImage } from "../geometry/index.mjs";
import type { Octant, VolumeDisplay } from "./state.mjs";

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
  const scale = (1024 * speed) / Math.max(...size);
  const parallel = (v: number) => Math.abs(Math.fround(v)) < Math.fround(1e-12);
  if (parallel(speed) || !Number.isFinite(Math.fround(scale))) {
    throw new RangeError("Physical geometry exceeds float32 display limits");
  }
  const high: number[] = [],
    low: number[] = [];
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

export function compileProgram(gl: GL) {
  const program = gl.createProgram();
  if (!program) throw new Error("Cannot allocate a WebGL2 volume program");
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment]
    ] as const) {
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

// Precompute the projection in double precision before any texture updates.
export function project(gl: GL, image: ScalarImage, position: Position, display: VolumeDisplay) {
  const { affineMM, inverseMM } = image.transform;
  if (!affineMM || !inverseMM) throw new RangeError("3D viewing requires physical world coordinates");
  const { yaw, pitch, zoom } = display.camera;
  if (![yaw, pitch, zoom].every(Number.isFinite) || Math.abs(pitch) > 90 || zoom < 0.25 || zoom > 8) {
    throw new RangeError("Use a finite camera, pitch within ±90° and zoom from 0.25 to 8");
  }
  const { cutaway: corner, cutawaySpace = "worldMM" } = display;
  if (
    corner !== null &&
    (!Array.isArray(corner) || corner.length !== 3 || !Array.from(corner).every(v => v === -1 || v === 1))
  ) {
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
  const size = axes.map(([a, b, c]) => Math.abs(a * nx) + Math.abs(b * ny) + Math.abs(c * nz));
  const centre = axes.map(([a, b, c], r) => {
    // An oblique inverse followed by this dot product can leave a few
    // double-precision ulps on a central plane. Preserve exact zero
    // for the shader's strict sign test, relative to this axis's extent.
    const offset = nativeCuts ? offsets[r] : a * x + b * y + c * z;
    const extent = nativeCuts ? image.dimensions[r] : size[r];
    return Math.abs(offset) <= 8 * Number.EPSILON * extent ? 0 : offset;
  });
  const width = gl.drawingBufferWidth,
    height = gl.drawingBufferHeight;
  const mm = Math.hypot(...size) / (zoom * Math.min(width, height));
  const degrees = 180 / Math.PI;
  const a = yaw / degrees,
    b = pitch / degrees;
  // Keep exact axial views on their boundary planes at right angles.
  const snap = (n: number) => (Math.abs(n) < 1e-14 ? 0 : n);
  const ca = snap(Math.cos(a)),
    sa = snap(Math.sin(a)),
    cb = snap(Math.cos(b)),
    sb = snap(Math.sin(b));
  const across = [ca * mm, sa * mm, 0],
    up = [-sa * sb * mm, ca * sb * mm, cb * mm],
    direction = [-sa * cb, ca * cb, -sb];
  // Project once in double precision. Rounding the inverse and camera
  // separately to float32 can tilt a ray out of a native cut plane.
  const inverse = inverseMM.slice(0, 3);
  const storedBasis = [across, up, direction].flatMap(([u, v, w]) =>
    inverse.map(([r, s, t]) => {
      const dot = r * u + s * v + t * w;
      const scale = Math.abs(r * u) + Math.abs(s * v) + Math.abs(t * w);
      return Math.abs(dot) <= 8 * Number.EPSILON * scale ? 0 : dot;
    })
  );
  if (!(Math.fround(mm) > 0) || ![mm, ...centre, ...storedBasis].every(v => Number.isFinite(Math.fround(v)))) {
    throw new RangeError("Physical geometry exceeds float32 display limits");
  }
  const faces = faceProjection(storedBasis, image.dimensions, width, height);
  return { width, height, centre, nativeCuts, signs, across, up, direction, storedBasis, faces };
}
