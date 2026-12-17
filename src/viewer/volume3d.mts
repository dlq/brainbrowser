// SPDX-License-Identifier: AGPL-3.0-or-later
import type { NiftiGeometry } from "../geometry/nifti-volume.mjs";
import type { Position } from "../geometry/voxel-geometry.mjs";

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
  /** Signs in world RAS, independent of the camera and stored axis order. */
  readonly cutaway: Octant | null;
}
export const defaultVolumeDisplay: VolumeDisplay = Object.freeze({
  camera: Object.freeze({ yaw: 35, pitch: 25, zoom: 1 }), window: null, cutaway: null
});

const degrees = 180 / Math.PI;

/** Orient the camera towards the centre from one anatomical octant. */
export function faceOctant([x, y, z]: Octant, zoom = 1): VolumeCamera {
  return { yaw: degrees * Math.atan2(x, -y), pitch: degrees * Math.asin(z / Math.sqrt(3)), zoom };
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
uniform mat3 toStored;
uniform vec3 across, up, direction, crosshair, corner;
uniform vec2 viewport, range;
uniform bool picking;
out vec4 result;
void main() {
  result = vec4(0.0, 0.0, 0.0, picking ? 0.0 : 1.0);
  ivec3 size = textureSize(volume, 0);
  vec2 pixel = gl_FragCoord.xy - 0.5 * viewport;
  // Coordinates are relative to the physical image centre. The stored box
  // runs from 0 to size, with voxel centres at half-integers.
  vec3 plane = across * pixel.x + up * pixel.y;
  vec3 origin = toStored * plane + 0.5 * vec3(size);
  vec3 stepDir = toStored * direction;
  float near = -1e30, far = 1e30;
  for (int axis = 0; axis < 3; ++axis) {
    float v = stepDir[axis];
    float o = origin[axis];
    if (abs(v) < 1e-12) {
      if (o < 0.0 || o >= float(size[axis])) return;
    } else {
      float a = -o / v, b = (float(size[axis]) - o) / v;
      near = max(near, min(a, b));
      far = min(far, max(a, b));
    }
  }
  if (near >= far) return;
  // At most half a stored voxel per step. Integrate in physical mm, not
  // texture units, to keep opacity stable through changes in orientation.
  vec3 speed = abs(stepDir);
  float steps = (far - near) * 2.0 * max(speed.x, max(speed.y, speed.z));
  // A complete n-voxel chord takes 2n samples. Float32 division and
  // multiplication can round it just above 2n. An extra midpoint would
  // overweight the centre voxel and move every sample on the ray.
  const float epsilon = 1.1920929e-7;
  float count = clamp(ceil(steps - 4.0 * epsilon * steps), 1.0, 4096.0);
  float dt = (far - near) / count;
  float remaining = 1.0, brightness = 0.0, strongest = 0.0;
  uint hit = 0u;
  for (int i = 0; i < int(count); ++i) {
    float t = near + (float(i) + 0.5) * dt;
    vec3 world = plane + t * direction;
    if (all(greaterThan(corner * (world - crosshair), vec3(0.0)))) continue;
    ivec3 index = clamp(ivec3(floor(origin + stepDir * t)), ivec3(0), size - 1);
    float raw = texelFetch(volume, index, 0).r;
    if (isnan(raw) || isinf(raw)) continue;
    float level = clamp((raw - range.x) / range.y, 0.0, 1.0);
    float alpha = 1.0 - exp(-level * level * dt);
    float light = remaining * alpha * level;
    brightness += light;
    if (picking && light > strongest) {
      strongest = light;
      hit = uint(1 + index.x + size.x * (index.y + size.y * index.z));
    }
    remaining *= 1.0 - alpha;
    if (remaining < 0.001) break;
  }
  // Encode a one-based stored index in RGBA8. Zero means an empty ray.
  if (picking) result = vec4(uvec4(hit, hit >> 8, hit >> 16, hit >> 24) & 255u) / 255.0;
  else result = vec4(vec3(brightness), 1.0);
}`;

type GL = WebGL2RenderingContext;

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

function upload(gl: GL, image: NiftiGeometry, frame: number): readonly [number, number] {
  const [nx, ny, nz] = image.dimensions;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
    throw new RangeError("Frame outside image");
  }
  const limit = Math.min(2048, gl.getParameter(gl.MAX_3D_TEXTURE_SIZE));
  const count = nx * ny * nz;
  if (Math.max(nx, ny, nz) > limit || count > 128 * 1024 * 1024 / Float32Array.BYTES_PER_ELEMENT) {
    throw new RangeError("Frame exceeds the 3D texture dimension or 128 MiB frame limit. Use slices.");
  }
  // R32F with nearest sampling is core WebGL2. No float filtering or float
  // framebuffer extensions are required. Measurement APIs retain source precision.
  const data = new Float32Array(count);
  const xyz: [number, number, number] = [0, 0, 0];
  const point: Position = { space: "storedVoxel", xyz };
  let min = Infinity, max = -Infinity, index = 0;
  for (xyz[2] = 0; xyz[2] < nz; xyz[2]++) {
    for (xyz[1] = 0; xyz[1] < ny; xyz[1]++) {
      for (xyz[0] = 0; xyz[0] < nx; xyz[0]++) {
        const sample = image.sample(point, frame);
        if (sample === null) throw new RangeError("Load the entire frame for 3D viewing or use slices.");
        const value = Math.fround(sample);
        if (Number.isFinite(value)) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
        data[index++] = value;
      }
    }
  }
  if (!Number.isFinite(min)) throw new RangeError("Frame has no finite float32 samples");
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R32F, nx, ny, nz, 0, gl.RED, gl.FLOAT, data);
  if (gl.getError() !== gl.NO_ERROR) throw new Error("Cannot upload WebGL2 volume texture. Use slices.");
  return min !== max ? [min, max] : [Math.min(0, min), Math.max(0, max) || 1];
}

interface Scene {
  image: NiftiGeometry;
  position: Position;
  frame: number;
  display: VolumeDisplay;
}

function renderer(gl: GL) {
  const program = compile(gl);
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
  let cached: { image: NiftiGeometry; frame: number; range: readonly [number, number] } | undefined;

  function draw({ image, position, frame, display }: Scene) {
    const { affineMM, inverseMM } = image.transform;
    if (!affineMM || !inverseMM) throw new RangeError("3D viewing requires physical world coordinates");
    const { yaw, pitch, zoom } = display.camera;
    if (![yaw, pitch, zoom].every(Number.isFinite) || Math.abs(pitch) > 90 || zoom < 0.25 || zoom > 8) {
      throw new RangeError("Use a finite camera, pitch within ±90° and zoom from 0.25 to 8");
    }
    const corner = display.cutaway;
    if (corner !== null && (corner.length !== 3 || !corner.every(v => v === -1 || v === 1))) {
      throw new RangeError("Expected three anatomical octant signs");
    }
    const [nx, ny, nz] = image.dimensions;
    const [i, j, k] = image.locate(position).storedVoxel;
    const [x, y, z] = [i - (nx - 1) / 2, j - (ny - 1) / 2, k - (nz - 1) / 2];
    const axes = affineMM.slice(0, 3);
    const size = axes.map(([a, b, c]) => Math.abs(a*nx) + Math.abs(b*ny) + Math.abs(c*nz));
    const centre = axes.map(([a, b, c], r) => {
      // An oblique inverse followed by this dot product can leave a few
      // double-precision ulps on a central RAS plane. Preserve exact zero
      // for the shader's strict sign test, relative to this axis's extent.
      const offset = a*x + b*y + c*z;
      return Math.abs(offset) <= 8 * Number.EPSILON * size[r] ? 0 : offset;
    });
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    const mm = Math.hypot(...size) / (zoom * Math.min(width, height));
    const toStored = [0, 1, 2].flatMap(c => [inverseMM[0][c], inverseMM[1][c], inverseMM[2][c]]);
    if (!(Math.fround(mm) > 0) || ![mm, ...centre, ...toStored].every(v => Number.isFinite(Math.fround(v)))) {
      throw new RangeError("Physical geometry exceeds float32 display limits");
    }
    if (cached?.image !== image || cached.frame !== frame) {
      cached = undefined;
      cached = { image, frame, range: upload(gl, image, frame) };
    }
    const [lo, hi] = display.window ?? cached.range;
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(Math.fround(lo)) ||
        !Number.isFinite(Math.fround(hi - lo)) || Math.fround(hi) <= Math.fround(lo)) {
      throw new RangeError("Expected an increasing float32 intensity window");
    }
    const a = yaw / degrees, b = pitch / degrees;
    // Keep exact axial views on their boundary planes at right angles.
    const snap = (n: number) => Math.abs(n) < 1e-14 ? 0 : n;
    const ca = snap(Math.cos(a)), sa = snap(Math.sin(a)), cb = snap(Math.cos(b)), sb = snap(Math.sin(b));
    gl.viewport(0, 0, width, height);
    gl.uniform2f(uniform("viewport"), width, height);
    gl.uniform2f(uniform("range"), lo, hi - lo);
    gl.uniform3f(uniform("across"), ca*mm, sa*mm, 0);
    gl.uniform3f(uniform("up"), -sa*sb*mm, ca*sb*mm, cb*mm);
    gl.uniform3f(uniform("direction"), -sa*cb, ca*cb, -sb);
    gl.uniform3fv(uniform("crosshair"), centre);
    gl.uniform3fv(uniform("corner"), corner ?? [0, 0, 0]);
    gl.uniformMatrix3fv(uniform("toStored"), false, toStored);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function pick(x: number, y: number): Position | null {
    if (!cached) return null;
    const pixel = new Uint8Array(4);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, 1, 1);
    gl.uniform1i(uniform("picking"), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.uniform1i(uniform("picking"), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    const index = new DataView(pixel.buffer).getUint32(0, true) - 1;
    const [nx, ny, nz] = cached.image.dimensions;
    if (index < 0 || index >= nx * ny * nz) return null;
    return { space: "storedVoxel", xyz: [index % nx, Math.floor(index / nx) % ny, Math.floor(index / (nx * ny))] };
  }
  return {
    draw, pick,
    dispose() {
      cached = undefined;
      gl.deleteTexture(texture);
      gl.useProgram(null);
      gl.deleteProgram(program);
    }
  };
}

/** Orthographic RAS volume projection. A click selects the sample with the
 * largest contribution to the displayed ray. Drag or use arrow keys to turn. */
export function createVolumeView(
  element: HTMLElement, select: (position: Position) => void,
  onCamera?: (camera: VolumeCamera) => void, onError?: (error: Error) => void
) {
  const canvas = element.ownerDocument.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "3D volume. Drag or use arrows to rotate, scroll or press + and − to zoom.");
  canvas.style.display = "block";
  canvas.style.width = canvas.style.height = "100%";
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

  function paint(next: Scene) {
    if (!gpu || disposed || gl.isContextLost()) return;
    scene = undefined;
    const width = element.clientWidth || 320, height = element.clientHeight || 320;
    const scale = Math.min(window.devicePixelRatio || 1, 1024 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    try {
      gpu.draw(next);
      scene = next;
    } catch (error) {
      // Never leave stale anatomy visible after a refused frame.
      gl.clear(gl.COLOR_BUFFER_BIT);
      throw error;
    }
  }
  function draw(image: NiftiGeometry, position: Position, frame: number, display: VolumeDisplay) {
    if (disposed) return;
    if (!gpu || gl.isContextLost()) {
      scene = { image, position, frame, display };
      throw new Error("WebGL2 context lost. Use slices until it recovers.");
    }
    paint({ image, position, frame, display });
  }

  function change(yaw: number, pitch: number, factor = 1) {
    if (!scene || !gpu) return;
    const { display } = scene;
    const camera = { yaw, pitch: Math.max(-90, Math.min(90, pitch)),
      zoom: Math.max(0.25, Math.min(8, display.camera.zoom * factor)) };
    paint({ ...scene, display: { ...display, camera } });
    onCamera?.(camera);
  }
  canvas.addEventListener("keydown", event => {
    if (!scene) return;
    const { yaw, pitch } = scene.display.camera;
    switch (event.key) {
      case "ArrowRight": change(yaw + 5, pitch); break;
      case "ArrowLeft": change(yaw - 5, pitch); break;
      case "ArrowUp": change(yaw, pitch + 5); break;
      case "ArrowDown": change(yaw, pitch - 5); break;
      case "+": case "=": change(yaw, pitch, 1.1); break;
      case "-": change(yaw, pitch, 1 / 1.1); break;
      default: return;
    }
    event.preventDefault();
  }, listener);
  canvas.addEventListener("wheel", event => {
    if (!scene) return;
    event.preventDefault();
    const { yaw, pitch } = scene.display.camera;
    change(yaw, pitch, Math.exp(-0.001 * event.deltaY));
  }, { ...listener, passive: false });
  let drag: { id: number; x: number; y: number; camera: VolumeCamera; moved: boolean } | undefined;
  canvas.addEventListener("pointerdown", event => {
    if (!scene || !event.isPrimary || event.button !== 0) return;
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
    const y = canvas.height - 1 - Math.floor((event.clientY - rect.top) / rect.height * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
    const point = gpu.pick(x, y);
    if (point) select(point);
  }, listener);
  canvas.addEventListener("lostpointercapture", () => { drag = undefined; }, listener);
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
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
  const resize = new ResizeObserver(() => { if (scene) paint(scene); });
  element.appendChild(canvas);
  resize.observe(element);
  return {
    draw,
    dispose() {
      if (disposed) return;
      disposed = true;
      lifetime.abort();
      resize.disconnect();
      scene = undefined;
      gpu?.dispose();
      gpu = undefined;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    }
  };
}
