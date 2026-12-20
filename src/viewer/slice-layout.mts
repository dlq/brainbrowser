// SPDX-License-Identifier: AGPL-3.0-or-later
// Keep the standalone slice entry independent of volume and stream helpers.
import { copyPoint } from "../geometry/sampling.mjs";
import type { DisplayState, Point, Position, ScalarImage } from "../geometry/index.mjs";
import { palettes, type ColorMap } from "./palette.mjs";

export type SlicePlane = Exclude<DisplayState["layout"], "three">;
export interface SliceDisplay extends Omit<DisplayState, "layout"> {
  readonly layout: DisplayState["layout"] | "lightbox";
  readonly colorMap: ColorMap;
  readonly cursor: boolean;
  /** Zero-based slices in display order, capped at the last available slice. */
  readonly lightbox: {
    readonly plane: SlicePlane;
    readonly first: number;
    readonly count: number;
    readonly step: number;
  };
}

export const defaultSliceDisplay: SliceDisplay = Object.freeze({
  layout: "three",
  convention: "neurological",
  window: null,
  zoom: 1,
  cursor: true,
  colorMap: "gray",
  lightbox: Object.freeze({ plane: "axial", first: 0, count: 12, step: 1 })
});

const planes: SlicePlane[] = ["axial", "coronal", "sagittal"];
const axes = { axial: [0, 1, 2], coronal: [0, 2, 1], sagittal: [1, 2, 0] };

// A previous scan or the mount defaults can start beyond a shorter stack.
// Explicit display edits and restored sessions are validated separately.
export function fitDisplay(image: ScalarImage, settings: SliceDisplay) {
  const { lightbox } = settings;
  const depth = (image.rasDimensions ?? image.dimensions)[axes[lightbox.plane][2]];
  return lightbox.first < depth
    ? settings
    : normalizeSliceDisplay({ ...settings, lightbox: { ...lightbox, first: 0 } });
}

// A single plane steps through slice indices. A lightbox steps through the
// displayed tiles, whose indices can be noncontiguous.
export function pageIndex(current: number, count: number, key: string) {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = Number(key === "PageDown") - Number(key === "PageUp");
  return Math.max(0, Math.min(count - 1, current + step));
}

export function normalizeSliceDisplay(overrides: Partial<SliceDisplay> = {}): SliceDisplay {
  const { layout, convention, window, zoom, colorMap, cursor, lightbox } = { ...defaultSliceDisplay, ...overrides };
  if (
    !["three", "lightbox", ...planes].includes(layout) ||
    !["neurological", "radiological"].includes(convention) ||
    typeof colorMap !== "string" ||
    !Object.hasOwn(palettes, colorMap) ||
    typeof cursor !== "boolean" ||
    !Number.isFinite(zoom) ||
    zoom <= 0
  )
    throw new RangeError("Invalid slice display");
  if (
    window !== null &&
    (!Array.isArray(window) ||
      window.length !== 2 ||
      !Number.isFinite(window[0]) ||
      !Number.isFinite(window[1]) ||
      window[0] >= window[1])
  ) {
    throw new RangeError("Expected a finite increasing intensity window");
  }
  if (
    !lightbox ||
    !planes.includes(lightbox.plane) ||
    !Number.isSafeInteger(lightbox.first) ||
    lightbox.first < 0 ||
    !Number.isSafeInteger(lightbox.step) ||
    lightbox.step < 1 ||
    !Number.isSafeInteger(lightbox.count) ||
    lightbox.count < 1 ||
    lightbox.count > 24
  ) {
    throw new RangeError("Expected a plane, nonnegative first slice, positive step and 1–24 tiles");
  }
  return Object.freeze({
    layout,
    convention,
    zoom,
    colorMap,
    cursor,
    window: window && Object.freeze([window[0], window[1]] as const),
    // Session exports must never inherit unrelated host fields.
    lightbox: Object.freeze({
      plane: lightbox.plane,
      first: lightbox.first,
      count: lightbox.count,
      step: lightbox.step
    })
  });
}

// Orient once per draw through the geometry API. Never guess the ordering
// from the diagonal or assume that a missing transform is aligned with RAS.
function sliceGrid(image: ScalarImage, position: Position) {
  const nearest = image.locate(position).nearestStoredVoxel;
  if (!nearest) throw new RangeError("Selection outside the image");
  const stored = copyPoint(nearest);
  const ras = image.locate({ space: "storedVoxel", xyz: stored }).rasVoxel;
  const oriented = ras && copyPoint(ras);
  const dimensions = image.rasDimensions ?? image.dimensions;
  const space = oriented ? "rasVoxel" : "storedVoxel";
  const at = (xyz: Point) => image.locate({ space, xyz }).storedVoxel;
  const origin = copyPoint(at([0, 0, 0]));
  const directions = (
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ] as const
  ).map(unit => {
    const adjacent = at(unit);
    const index = adjacent.findIndex((x, k) => x !== origin[k]);
    return { index, sign: adjacent[index] - origin[index] };
  });
  return { stored, cursor: oriented ?? stored, dimensions, directions, oriented: !!oriented };
}

// Orthogonal projection of the two physical voxel steps within their native
// plane. Retain both unequal spacing and shear. No data is reoriented in memory.
function tile(
  image: ScalarImage,
  grid: ReturnType<typeof sliceGrid>,
  display: SliceDisplay,
  plane: SlicePlane,
  slice: number
) {
  const [i, j, k] = axes[plane];
  const width = grid.dimensions[i],
    height = grid.dimensions[j];
  const flip = grid.oriented && (plane === "sagittal" || display.convention === "radiological");
  const left = flip ? width - 1 : 0;
  const col = grid.directions[i],
    row = grid.directions[j],
    depth = grid.directions[k];
  const start = [...grid.stored] as [number, number, number];
  start[col.index] += (left - grid.cursor[i]) * col.sign;
  start[row.index] += (height - 1 - grid.cursor[j]) * row.sign;
  start[depth.index] += (slice - grid.cursor[k]) * depth.sign;
  const dx = flip ? -col.sign : col.sign;
  const dy = -row.sign;

  function voxel(x: number, y: number, z = slice): Position {
    const xyz = [...start] as [number, number, number];
    xyz[col.index] += dx * x;
    xyz[row.index] += dy * y;
    xyz[depth.index] += depth.sign * (z - slice);
    return { space: "storedVoxel", xyz };
  }

  const affine = image.transform.affine;
  const u = affine ? [0, 1, 2].map(r => affine[r][col.index] * dx) : [1, 0, 0];
  const v = affine ? [0, 1, 2].map(r => affine[r][row.index] * dy) : [0, 1, 0];
  const length = Math.hypot(...u);
  const skew = v.reduce((sum, value, a) => sum + (u[a] / length) * value, 0);
  const rise = Math.hypot(...v.map((value, a) => value - skew * (u[a] / length)));
  const size = display.layout === "lightbox" ? 256 : 512;
  const inset = size / 16;
  const span = size - 2 * inset;
  const scale = (span / Math.max(width * length + height * Math.abs(skew), height * rise)) * display.zoom;
  const sx = scale * length,
    sy = scale * rise,
    shear = scale * skew;
  if (![sx, sy, shear].every(Number.isFinite) || sx <= 0 || sy <= 0) throw new RangeError("Invalid slice scale");

  const x = Math.abs(grid.cursor[i] - left),
    y = height - 1 - grid.cursor[j];
  // Keep the selected centre visible while zooming. Anchor the viewport at
  // the nearest edge rather than showing empty space beyond that edge.
  function offset(extent: number, center: number) {
    return extent <= span ? (size - extent) / 2 : Math.min(inset, Math.max(size - inset - extent, size / 2 - center));
  }
  const shift = Math.min(0, height * shear);
  const cx = (x + 0.5) * sx + (y + 0.5) * shear;
  const cy = (y + 0.5) * sy;
  const x0 = offset(width * sx + Math.abs(shear * height), cx - shift) - shift;
  const y0 = offset(height * sy, cy);

  // Consecutive pixel rows on a magnified orthogonal grid can share all
  // samples. With shear, even a fractional change in Y can move a column
  // boundary, so each row must be sampled independently.
  // Coordinates here run from one voxel edge to the next. At an exact
  // edge, the higher stored index is the preceding cell on a reversed
  // axis. Use the same rule for repeated rows, pixel sampling and picks.
  // Computing a physical scale and subtracting the centred offset can
  // lose a few ulps of the full extent, even near the first column.
  const tolerance = Math.min(1e-10, 8 * Number.EPSILON * Math.max(width, height));
  function cell(edge: number, step: number) {
    const boundary = Math.round(edge);
    if (Math.abs(edge - boundary) <= tolerance) edge = boundary;
    return step > 0 ? Math.floor(edge) : Math.ceil(edge) - 1;
  }
  const rowAt = (py: number) => (py - y0) / sy;
  const rows: number[] = [];
  let previous: number | undefined;
  for (let row = 0; row < span; row++) {
    const b = cell(rowAt(row + inset + 0.5), dy);
    const native = b < 0 || b >= height ? -1 : b;
    if (shear !== 0 || native !== previous) rows.push(row);
    previous = native;
  }
  rows.push(span);

  // Keep raster lookup allocation-free. Adjacent pixels often address the
  // same native sample when zoomed or displaying a low-resolution scan.
  function indexAt(px: number, py: number): number {
    if (px < inset || py < inset || px >= size - inset || py >= size - inset) return -1;
    const b = rowAt(py);
    const i = cell((px - x0 - shear * b) / sx, dx);
    const j = cell(b, dy);
    return i < 0 || i >= width || j < 0 || j >= height ? -1 : i + width * j;
  }
  const position = (index: number) => voxel(index % width, Math.floor(index / width));

  function move(key: string, pending?: Position) {
    // A paged read can leave the previous tile on screen for several keys.
    // Compose them in its native axes without sampling a partially loaded frame.
    const point = pending?.space === "storedVoxel" ? pending.xyz : grid.stored;
    const nextX =
      (point[col.index] - start[col.index]) * dx + Number(key === "ArrowRight") - Number(key === "ArrowLeft");
    const nextY = (point[row.index] - start[row.index]) * dy + Number(key === "ArrowDown") - Number(key === "ArrowUp");
    const z = slice + (point[depth.index] - start[depth.index]) * depth.sign;
    return voxel(
      Math.max(0, Math.min(width - 1, nextX)),
      Math.max(0, Math.min(height - 1, nextY)),
      display.layout === "lightbox" ? slice : pageIndex(z, grid.dimensions[k], key)
    );
  }

  const ends = grid.oriented
    ? [
        ["L", "R"],
        ["P", "A"],
        ["I", "S"]
      ]
    : [
        ["i−", "i+"],
        ["j−", "j+"],
        ["k−", "k+"]
      ];
  const labels = [ends[i][Number(flip)], ends[i][Number(!flip)], ends[j][1], ends[j][0]];
  const storedAxis = grid.oriented ? undefined : "ijk"[k];
  const name = storedAxis ? "Stored " + storedAxis : plane;
  const selected = grid.cursor[k] === slice;
  const cursor = display.cursor && selected ? [cx + x0, cy + y0] : null;
  return {
    plane,
    slice,
    name,
    storedAxis,
    size,
    inset,
    cursor,
    selected,
    anchor: voxel(x, y),
    labels,
    rows,
    indexAt,
    position,
    move
  };
}

export type SliceTile = ReturnType<typeof tile>;

// Keep work proportional to the displayed raster. The base and the overlay
// use the same inverse mapping as a pointer pick, including on sheared planes.
export function sampleTile(tile: SliceTile, read: (point: Position) => number) {
  const span = tile.size - 2 * tile.inset;
  const values = new Float64Array(span * (tile.rows.length - 1));
  let previous = -1;
  for (let row = 0, index = 0; row < tile.rows.length - 1; row++) {
    const y = tile.rows[row] + tile.inset + 0.5;
    for (let x = 0; x < span; x++, index++) {
      const cell = tile.indexAt(x + tile.inset + 0.5, y);
      values[index] = cell < 0 ? NaN : cell === previous ? values[index - 1] : read(tile.position(cell));
      previous = cell;
    }
  }
  return values;
}

export function layoutSlices(image: ScalarImage, position: Position, display: SliceDisplay) {
  const mapping = sliceGrid(image, position);
  if (display.layout === "lightbox") {
    const { plane, first, count, step } = display.lightbox;
    const depth = mapping.dimensions[axes[plane][2]];
    if (first >= depth) throw new RangeError("First lightbox slice outside the image");
    const available = 1 + Math.floor((depth - first - 1) / step);
    return Array.from({ length: Math.min(available, count) }, (_, n) =>
      tile(image, mapping, display, plane, first + n * step)
    );
  }
  const list = display.layout === "three" ? planes : [display.layout];
  return list.map(plane => tile(image, mapping, display, plane, mapping.cursor[axes[plane][2]]));
}
