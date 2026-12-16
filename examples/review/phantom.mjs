// SPDX-License-Identifier: AGPL-3.0-or-later
import { createNiftiGeometry } from "./geometry/index.mjs";

// All scans share a physical frame. File axes and sampling differ.
export const size = 193;
const center = (size - 1) / 2;
const slices = 9;
const frames = 5;

function section(x, y, z) {
  const scale = 1 - 0.025 * z ** 2;
  x /= scale;
  y /= scale;
  const edge = (x / 70) ** 2 + (y / 91) ** 2;
  if (edge > 1) return 0;
  if (edge > 0.89) return 835;
  if ((x / 30) ** 2 + ((y - 49) / 26) ** 2 < 1) return 615;
  if ((x / 23) ** 2 + ((y + 65) / 11) ** 2 < 1) return 585;
  if (x ** 2 + (y + 37) ** 2 < 100 || x ** 2 + (y - 6) ** 2 < 25) return 620;
  const u = Math.abs(x);
  if (((u - 51) / 7) ** 2 + (y / 12) ** 2 < 1) return 652;
  if (((u - 35 + (y + 46) * 0.7) / 10) ** 2 + ((y + 46) / 8) ** 2 < 1) return 610;
  if (((u - 26 - y * 0.39) / 13) ** 2 + ((y - 5) / 32) ** 2 < 1) return 150;
  return 380 + Math.round(12 * Math.sin(x / 19) * Math.cos(y / 23));
}

// Integrate subpixel samples at the ellipse edges once for all frames.
const base = new Int16Array(size * size * slices);
for (let z = 0; z < slices; z++) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) sum += section(x - center + i/3, y - center + j/3, z - 4);
      }
      base[x + size * (y + size * z)] = Math.round(sum / 9);
    }
  }
}

async function load(bytes, id) {
  const volume = await new Promise(resolve =>
    BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, resolve));
  return { image: createNiftiGeometry(volume), source: { id, revision: "1" } };
}

export async function scan(id) {
  const candidate = id !== "phantom-a";
  const shifted = id === "shifted";
  const sign = candidate ? -1 : 1;
  const rows = [[sign, 0, 0, -sign * center], [0, 1, 0, -center], [0, 0, 1, -4]];
  // The second case stores Y first and samples X every half millimetre.
  const sample = (i, j, k, t) => {
    const x = shifted ? center - j / 2 : sign * (i - center);
    const y = (shifted ? i : j) - center, z = k - 4;
    if ((x - (shifted ? 40 : 34)) ** 2 + y ** 2 + 9 * z ** 2 <= 64) {
      return 600 + (candidate ? 80 + 20 * t : 0);
    }
    if ((x + 36) ** 2 + (y + 46) ** 2 + 9 * z ** 2 <= 36 && candidate) return 510;
    const index = Math.floor(x) + center + size * (y + center + size * k);
    return Number.isInteger(x) ? base[index] : Math.round((base[index] + base[index + 1]) / 2);
  };
  return load(shifted
    ? window.niftiFixture([size, 2 * size - 1, slices], [1, .5, 1], frames,
      [[0, -.5, 0, center], [1, 0, 0, -center], [0, 0, 1, -4]], sample)
    : window.niftiFixture([size, size, slices], [1, 1, 1], frames, rows, sample), id);
}

export function segmentation() {
  // Labels follow the reference on a permuted, coarser grid.
  return load(window.niftiFixture([97, 97, slices], [2, 2, 1], 1,
    [[0, -2, 0, center], [2, 0, 0, -center], [0, 0, 1, -4]], (i, j, k) => {
      const x = center - 2 * j, y = 2 * i - center, z = k - 4;
      if ((x - 34) ** 2 + y ** 2 + 9 * z ** 2 <= 64) return 1;
      if ((x + 36) ** 2 + (y + 46) ** 2 + 9 * z ** 2 <= 36) return 2;
      return 0;
    }), "reference-labels");
}
