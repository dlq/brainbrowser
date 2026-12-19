// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Position, ScalarImage } from "../geometry/index.mjs";
import { nativeFrame } from "../geometry/viewer.mjs";
import type { VolumeTint } from "./overlay.mjs";
import { palettes, type ColorMap } from "./palette.mjs";
import type { VolumeDisplay } from "./state.mjs";
import { compileProgram, project } from "./volume-ray.mjs";

type GL = WebGL2RenderingContext;

export interface VolumeFrame {
  image: ScalarImage;
  position: Position;
  frame: number;
  display: VolumeDisplay;
  colorMap: ColorMap;
  tint?: VolumeTint;
}

// WebGL copies the client data before returning. Reuse one bounded staging
// buffer across the base volume, registered layer and subsequent frames.
// Prefer whole planes, splitting rows only if a plane exceeds the budget.
function textureUploader(gl: GL) {
  const limit = 4 * 1024 * 1024;
  let buffer: ArrayBuffer;
  return function transfer(
    dimensions: ScalarImage["dimensions"],
    internal: number,
    fill: (buffer: ArrayBuffer, start: number, count: number) => void
  ) {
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
  if (
    ![nx, ny, nz].every(n => Number.isSafeInteger(n) && n > 0 && n <= limit) ||
    count > (128 * 1024 * 1024) / Float32Array.BYTES_PER_ELEMENT
  ) {
    throw new RangeError("Frame exceeds the 3D texture dimension or 128 MiB frame limit. Use slices.");
  }
  // R32F with nearest sampling is core WebGL2. No float filtering or float
  // framebuffer extensions are required. Measurement APIs retain source precision.
  const xyz = coordinates(image);
  const direct = nativeFrame(image, frame);
  let min = Infinity,
    max = -Infinity;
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

function bindTexture(gl: GL, texture: WebGLTexture) {
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
}

// A label's opacity, colour and slice outlines do not change its R8 mask.
function sameMask(active: VolumeTint | undefined, tint: VolumeTint) {
  if (!tint.label || !active?.label || active.index !== tint.index) return false;
  const prior = active.binding,
    next = tint.binding;
  return (
    prior.image === next.image &&
    prior.registration === next.registration &&
    prior.source.id === next.source.id &&
    prior.source.revision === next.source.revision
  );
}

export function createVolumeRenderer(gl: GL) {
  const program = compileProgram(gl);
  const transfer = textureUploader(gl);
  const texture = gl.createTexture();
  if (!texture) {
    gl.deleteProgram(program);
    throw new Error("Cannot allocate a WebGL2 volume texture");
  }
  gl.useProgram(program);
  gl.disable(gl.DITHER);
  bindTexture(gl, texture);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  let cached: { image: ScalarImage; frame: number; range: readonly [number, number] } | undefined;

  let tintTexture: WebGLTexture | null = null;
  let activeTint: VolumeTint | undefined;
  function releaseTint() {
    gl.deleteTexture(tintTexture);
    tintTexture = null;
    activeTint = undefined;
  }

  function replaceTint(image: ScalarImage, tint: VolumeTint) {
    // A failed transfer can already have replaced part of the texture.
    // Never reuse a previous mask after a host reader throws mid-frame.
    activeTint = undefined;
    tintTexture ??= gl.createTexture();
    if (!tintTexture) throw new Error("Cannot allocate the registered 3D texture");
    gl.activeTexture(gl.TEXTURE1);
    try {
      bindTexture(gl, tintTexture);
      uploadTint(gl, transfer, image, tint);
    } catch (error) {
      releaseTint();
      gl.uniform1i(uniform("tintMap"), 0);
      gl.uniform1f(uniform("tintOpacity"), 0);
      throw error;
    } finally {
      gl.activeTexture(gl.TEXTURE0);
    }
  }

  function updateTint(image: ScalarImage, tint?: VolumeTint) {
    if (tint === activeTint) return;
    if (tint) {
      if (!sameMask(activeTint, tint)) replaceTint(image, tint);
      gl.uniform1i(uniform("isLabel"), Number(!!tint.label));
      if (tint.label)
        gl.uniform3fv(
          uniform("labelColor"),
          tint.label.map(v => v / 255)
        );
    } else releaseTint();
    gl.uniform1i(uniform("tintMap"), tint ? 1 : 0);
    gl.uniform1f(uniform("tintOpacity"), tint?.opacity ?? 0);
    activeTint = tint;
  }

  let activeMap: ColorMap | undefined;
  function draw({ image, position, frame, display, colorMap, tint }: VolumeFrame) {
    if (activeMap !== colorMap) {
      if (typeof colorMap !== "string" || !Object.hasOwn(palettes, colorMap))
        throw new RangeError("Unknown colour map");
      const stops = palettes[colorMap];
      gl.uniform1i(uniform("segments"), colorMap === "gray" ? 0 : stops.length - 1);
      if (colorMap !== "gray")
        gl.uniform3fv(
          uniform("stops[0]"),
          stops.flat().map(v => v / 255)
        );
      activeMap = colorMap;
    }
    const { width, height, centre, nativeCuts, signs, across, up, direction, storedBasis, faces } = project(
      gl,
      image,
      position,
      display
    );
    if (cached?.image !== image || cached.frame !== frame) {
      cached = undefined;
      cached = { image, frame, range: upload(gl, transfer, image, frame) };
    }
    updateTint(image, tint);
    const [lo, hi] = display.window ?? image.presentation?.window ?? cached.range;
    const threshold = display.window === null && image.presentation && lo === hi;
    if (
      !Number.isFinite(lo) ||
      !Number.isFinite(hi) ||
      !Number.isFinite(Math.fround(lo)) ||
      !Number.isFinite(Math.fround(hi - lo)) ||
      (!threshold && Math.fround(hi) <= Math.fround(lo))
    ) {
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
    draw,
    pick,
    dispose() {
      cached = undefined;
      releaseTint();
      gl.deleteTexture(texture);
      gl.useProgram(null);
      gl.deleteProgram(program);
    }
  };
}
