// SPDX-License-Identifier: AGPL-3.0-or-later

// Validate borrowed file arrays before creating any host-renderer objects.
// Signed indices retain their original byte range; validation never mutates
// the inputs or changes the file's vertex IDs.
export function validateShapeBuffers(
  vertices: Float32Array,
  indices: Uint16Array | Uint32Array | Int32Array,
  colors: Float32Array | undefined,
  size: 2 | 3
) {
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

export function validateSurfaceNormals(
  normals: Float32Array | undefined,
  cornerNormals: Float32Array | undefined,
  vertexLength: number,
  indexLength: number
) {
  if (
    normals !== undefined &&
    (!(normals instanceof Float32Array) || normals.length !== vertexLength || !normals.every(Number.isFinite))
  ) {
    throw new RangeError("Expected one finite normal per vertex");
  }
  if (
    cornerNormals !== undefined &&
    (!(cornerNormals instanceof Float32Array) ||
      cornerNormals.length !== indexLength * 3 ||
      !cornerNormals.every(Number.isFinite))
  ) {
    throw new RangeError("Expected one finite normal per triangle corner");
  }
}

export function validateSegmentColors(cornerColors: Float32Array | undefined, indexLength: number) {
  if (
    cornerColors !== undefined &&
    (!(cornerColors instanceof Float32Array) ||
      cornerColors.length !== indexLength * 4 ||
      !cornerColors.every(c => c >= 0 && c <= 1))
  ) {
    throw new RangeError("Expected RGBA colours per segment endpoint in [0, 1]");
  }
}
