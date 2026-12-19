// SPDX-License-Identifier: AGPL-3.0-or-later
// Generate a little-endian, unsigned 8-bit NIfTI-1 file entirely in memory.
export function sample() {
  const bytes = new Uint8Array(352 + 48 ** 3 * 4);
  const header = new DataView(bytes.buffer);
  header.setInt32(0, 348, true);
  [4, 48, 48, 48, 4, 1, 1, 1].forEach((n, i) => header.setInt16(40 + 2 * i, n, true));
  header.setInt16(70, 2, true); // uint8
  header.setInt16(72, 8, true);
  for (let i = 0; i < 8; i++) header.setFloat32(76 + 4 * i, 1, true);
  header.setFloat32(108, 352, true);
  header.setFloat32(112, 1, true);
  bytes[123] = 10; // Millimetres and seconds.
  header.setInt16(254, 1, true); // sform with the origin at stored voxel (24, 24, 24).
  for (let i = 0; i < 3; i++) {
    header.setFloat32(280 + 20 * i, 1, true);
    header.setFloat32(292 + 16 * i, -24, true);
  }
  bytes.set([110, 43, 49, 0], 344); // n+1

  let offset = 352;
  for (let frame = 0; frame < 4; frame++) {
    for (let z = -24; z < 24; z++) {
      for (let y = -24; y < 24; y++) {
        for (let x = -24; x < 24; x++) bytes[offset++] = intensity(x, y, z, frame);
      }
    }
  }
  return bytes;
}

function intensity(x, y, z, frame) {
  const radius = Math.hypot(x / 20, y / 23, z / 18);
  if (radius > 1) return 0;
  if (radius > 0.91) return 175;
  if (radius > 0.85) return 24;
  if (Math.hypot(x, y, z) < 5) return 144 + 16 * frame;
  if (Math.hypot(x - 10, y, z) < 3 || Math.hypot(x, y + 10, z) < 4) return 255;
  if (Math.hypot(x + 9, y / 2, z) < 4 || Math.hypot(x, y, z + 9) < 3) return 35;
  return Math.round(120 - 58 * radius);
}
