// Synthetic scalar NIfTI-1, little-endian int16 with explicit sform.
function niftiFixture(dimensions, spacing, frames, rows, sample) {
  "use strict";
  var nx = dimensions[0], ny = dimensions[1], nz = dimensions[2];
  var bytes = new ArrayBuffer(352 + 2 * nx * ny * nz * frames);
  var header = new DataView(bytes);
  var offset = 352;
  var t, k, j, i;

  header.setInt32(0, 348, true);
  [4, nx, ny, nz, frames, 1, 1, 1].forEach(function(value, index) {
    header.setInt16(40 + 2 * index, value, true);
  });
  header.setInt16(70, 4, true);
  header.setInt16(72, 16, true);
  [1, spacing[0], spacing[1], spacing[2], 1, 1, 1, 1].forEach(function(value, index) {
    header.setFloat32(76 + 4 * index, value, true);
  });
  header.setFloat32(108, offset, true);
  header.setFloat32(112, 1, true);
  header.setUint8(123, 10); // mm and seconds
  header.setInt16(254, 1, true); // sform
  rows.slice(0, 3).forEach(function(row, r) {
    row.forEach(function(value, c) {
      header.setFloat32(280 + 16 * r + 4 * c, value, true);
    });
  });
  new Uint8Array(bytes, 344, 4).set([110, 43, 49, 0]);

  for (t = 0; t < frames; t++) {
    for (k = 0; k < nz; k++) {
      for (j = 0; j < ny; j++) {
        for (i = 0; i < nx; i++) {
          header.setInt16(offset, sample(i, j, k, t), true);
          offset += 2;
        }
      }
    }
  }
  return bytes;
}

// Same eight-frame scan for the classic loader and typed viewer checks.
niftiFixture.navigation = function([a, b, c, d]) {
  var rows = [[a, b, 0, -32], [c, d, 0, -50], [0, 0, 3, -36]];
  var bytes = niftiFixture([32, 40, 24], [2, 2.5, 3], 8, rows,
    (i, j, k, t) => 20 + i + 2 * j + 3 * k + 4 * t);
  var time = new DataView(bytes);
  time.setUint8(123, 18); // Millimetres and milliseconds.
  time.setFloat32(92, 1250, true);
  time.setFloat32(136, -250, true);
  return bytes;
};

if (typeof module !== "undefined") module.exports = niftiFixture;
