// SPDX-License-Identifier: AGPL-3.0-or-later
// Unequal axes, two frames, off-centre origin. Big-endian values at a
// deliberately unaligned offset. Include a 20-byte optional scan footer.
export function mghFixture(type = 4) {
  const width = type === 0 ? 1 : type === 4 ? 2 : 4;
  const data = new Uint8Array(1 + 284 + 120 * width + 20).subarray(1);
  const header = new DataView(data.buffer, data.byteOffset, data.length);
  [1, 3, 4, 5, 2, type].forEach((v, i) => header.setInt32(4 * i, v));
  header.setInt16(28, 1);
  [2, 3, 4,  0, 1, 0,  0, 0, -1,  1, 0, 0,  11, -7, 10]
    .forEach((v, i) => header.setFloat32(30 + 4 * i, v));
  for (let i = 0; i < 120; i++) {
    const at = 284 + width * i;
    if (type === 0) header.setUint8(at, i + 128);
    if (type === 1) header.setInt32(at, i - 70000);
    if (type === 3) header.setFloat32(at, i / 8 - 1);
    if (type === 4) header.setInt16(at, i - 60);
  }
  return data;
}
