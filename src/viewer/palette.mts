// SPDX-License-Identifier: AGPL-3.0-or-later
// Slice tiles and the volume shader use the same piecewise linear colours.
export const palettes = {
  gray: [[0, 0, 0], [255, 255, 255]],
  hot: [[0, 0, 0], [255, 0, 0], [255, 255, 0], [255, 255, 255]],
  viridis: [[68, 1, 84], [71, 45, 123], [59, 82, 139], [44, 114, 142], [33, 145, 140],
    [40, 174, 128], [94, 201, 98], [173, 220, 48], [253, 231, 37]]
};
export type ColorMap = keyof typeof palettes;

const tables: Partial<Record<ColorMap, number[][]>> = {};
export function lookup(map: ColorMap) {
  const stops = palettes[map];
  return tables[map] ??= Array.from({ length: 256 }, (_, index) => {
    const t = index * (stops.length - 1) / 255;
    const i = Math.min(stops.length - 2, Math.floor(t));
    return stops[i].map((value, c) => value + (stops[i + 1][c] - value) * (t - i));
  });
}
