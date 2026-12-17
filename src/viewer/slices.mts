// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ScalarImage } from "../geometry/scalar-image.mjs";
import type { Position } from "../geometry/voxel-geometry.mjs";
import { createStatus, describeVoxel } from "./readout.mjs";
import { layoutSlices, normalizeSliceDisplay, pageIndex, type SliceDisplay, type SliceTile } from "./slice-layout.mjs";
export { defaultSliceDisplay, normalizeSliceDisplay, type SliceDisplay, type SlicePlane } from "./slice-layout.mjs";

export interface SliceView {
  draw(image: ScalarImage, position: Position, frame: number, display: SliceDisplay): void;
  exportPNG(maxSize?: number): Promise<Blob>;
  dispose(): void;
}

// Piecewise linear palettes. Use the same lookup table and intensity range
// for every plane, including all tiles of a lightbox.
const palettes = {
  gray: [[0, 0, 0], [255, 255, 255]],
  hot: [[0, 0, 0], [255, 0, 0], [255, 255, 0], [255, 255, 255]],
  viridis: [[68, 1, 84], [71, 45, 123], [59, 82, 139], [44, 114, 142], [33, 145, 140],
    [40, 174, 128], [94, 201, 98], [173, 220, 48], [253, 231, 37]]
};
function lookup(map: SliceDisplay["colorMap"]) {
  const stops = palettes[map];
  return Array.from({ length: 256 }, (_, index) => {
    const t = index * (stops.length - 1) / 255;
    const i = Math.min(stops.length - 2, Math.floor(t));
    return stops[i].map((value, c) => value + (stops[i + 1][c] - value) * (t - i));
  });
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  return ctx;
}

// Cap work by the screen raster even on large or remote images. Sampling
// goes through the exact same inverse mapping as click selection.
function sample(image: ScalarImage, frame: number, tile: SliceTile, range: number[]) {
  const span = tile.size - 2 * tile.inset;
  const values = new Float64Array(span * (tile.rows.length - 1));
  let previous = -1;
  for (let row = 0, index = 0; row < tile.rows.length - 1; row++) {
    const y = tile.rows[row];
    for (let x = 0; x < span; x++, index++) {
      const cell = tile.indexAt(x + tile.inset + 0.5, y + tile.inset + 0.5);
      if (cell < 0 || cell === previous) {
        values[index] = cell < 0 ? NaN : values[index - 1];
        previous = cell;
        continue;
      }
      previous = cell;
      const point = tile.position(cell);
      const value = image.sample(point, frame);
      if (value === null || !Number.isFinite(value)) {
        // Keep explicit padding separate from the missing-data swatch.
        values[index] = image.presentation?.isPadding?.(point, frame) ? -Infinity : Infinity;
        continue;
      }
      values[index] = value;
      range[0] = Math.min(range[0], value);
      range[1] = Math.max(range[1], value);
    }
  }
  return values;
}

function paint(canvas: HTMLCanvasElement, tile: SliceTile, values: Float64Array,
               [low, high]: readonly number[], colors: number[][], presentation: ScalarImage["presentation"]) {
  const { size, inset, labels, cursor, rows } = tile;
  const span = size - 2 * inset;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  canvas.dataset.plane = tile.name;
  canvas.dataset.slice = String(tile.slice);
  const caption = tile.name + " " + tile.slice;
  const ctx = context(canvas);
  const pixels = ctx.createImageData(span, span);
  const data = pixels.data;
  const background = [6, 12, 21], missing = [54, 43, 70];
  const width = high - low;
  const stride = span * 4;
  for (let row = 0, index = 0; row < rows.length - 1; row++) {
    const start = rows[row] * stride;
    for (let offset = start; offset < start + stride; offset += 4) {
      const v = values[index++];
      if (v === -Infinity) continue; // Transparent padding in a new ImageData.
      let rgb;
      if (Number.isNaN(v)) rgb = background;
      else if (!Number.isFinite(v)) rgb = missing;
      else {
        const f = high === low ? (presentation ? Number(v > low) : 0.5) : Number.isFinite(width) ? (v - low) / width :
          (v / 2 - low / 2) / (high / 2 - low / 2);
        rgb = colors[Math.round(255 * Math.max(0, Math.min(1, presentation?.inverted ? 1 - f : f)))];
      }
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }
    for (let y = rows[row] + 1; y < rows[row + 1]; y++) {
      data.copyWithin(y * stride, start, start + stride);
    }
  }
  ctx.fillStyle = "#060c15";
  ctx.fillRect(0, 0, size, size);
  ctx.putImageData(pixels, inset, inset);
  if (cursor) {
    const [x, y] = cursor;
    ctx.strokeStyle = "#60e9db";
    ctx.lineWidth = size / 256;
    ctx.beginPath();
    ctx.moveTo(inset, y);
    ctx.lineTo(size - inset, y);
    ctx.moveTo(x, inset);
    ctx.lineTo(x, size - inset);
    ctx.stroke();
  }
  const half = inset / 2;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = "600 " + Math.round(inset * 0.6) + "px system-ui";
  ctx.fillStyle = "#9de5e3";
  ctx.fillText(labels[0], half, size / 2, inset);
  ctx.fillText(labels[1], size - half, size / 2, inset);
  ctx.fillText(labels[2], size / 2, half);
  ctx.fillText(labels[3], size / 2, size - half);
  ctx.textAlign = "left";
  ctx.fillStyle = "#e1e8f3";
  ctx.fillText(caption, half, half);
}

const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
const paging = ["PageUp", "PageDown", "Home", "End"];
const shortcuts = [...arrows, ...paging].join(" ");

function attribute(node: HTMLElement, key: string, value: string | null) {
  if (node.getAttribute(key) === value) return;
  if (value === null) node.removeAttribute(key);
  else node.setAttribute(key, value);
}

// Keep the panel name stable as time and values change. Descriptions are
// available on focus even when the visual cursor is switched off.
function describe(canvas: HTMLCanvasElement, tile: SliceTile, image: ScalarImage, frame: number,
                  lightbox: boolean, index: number, count: number) {
  const [left, right, top, bottom] = tile.labels;
  const panel = tile.name === tile.plane ? tile.name + " slice " : tile.name + " ";
  const name = (lightbox ? "Lightbox " + (index + 1) + " of " + count + ". " : "") +
    panel + tile.slice + ". Left " + left + ", right " + right + ", top " + top + ", bottom " + bottom + ".";
  const readout = describeVoxel(image, tile.anchor, frame);
  const instructions = " Arrow keys move within the plane. Page Up and Page Down change slices. " +
    "Home and End go to the first and last." + (lightbox ? " Enter or Space selects this slice." : "");
  attribute(canvas, "aria-label", name);
  attribute(canvas, "aria-description", readout + instructions);
  attribute(canvas, "aria-keyshortcuts", shortcuts + (lightbox ? " Enter Space" : ""));
  attribute(canvas, "aria-current", lightbox && tile.selected ? "true" : null);
  return readout;
}

export function createSliceView(element: HTMLElement, select: (position: Position) => void): SliceView {
  const doc = element.ownerDocument;
  const grid = doc.createElement("div");
  grid.className = "brainbrowser-slices";
  grid.setAttribute("role", "group");
  grid.style.display = "grid";
  grid.style.gap = "2px";
  const status = createStatus(grid);
  element.appendChild(grid);
  const canvases: HTMLCanvasElement[] = [];
  let tiles: SliceTile[] = [];
  let columns = 1;
  let disposed = false;
  let lightbox = false;
  let announce = false;

  function click(event: MouseEvent) {
    const canvas = event.target as HTMLCanvasElement;
    const tile = tiles[canvases.indexOf(canvas)];
    if (!tile) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = Math.floor((event.clientX - box.left) * tile.size / box.width);
    const y = Math.floor((event.clientY - box.top) * tile.size / box.height);
    const index = tile.indexAt(x + 0.5, y + 0.5);
    if (index >= 0) select(tile.position(index));
  }

  // One Tab stop for the whole lightbox. Pointer focus also changes its entry point.
  function focus(event: FocusEvent) {
    if (lightbox) for (const canvas of canvases) canvas.tabIndex = canvas === event.target ? 0 : -1;
  }

  function keydown(event: KeyboardEvent) {
    const index = canvases.indexOf(event.target as HTMLCanvasElement);
    const key = event.key;
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || event.defaultPrevented) return;
    const arrow = arrows.includes(key);
    if (!arrow && !paging.includes(key) && !(lightbox && (key === "Enter" || key === " "))) return;
    event.preventDefault();
    const target = lightbox ? pageIndex(index, tiles.length, key) : index;
    // A focus change already reads the destination panel. Otherwise publish
    // just the accepted keyboard selection, never a stream of playback frames.
    announce = target === index;
    try {
      select(lightbox && !arrow ? tiles[target].anchor : tiles[index].move(key));
    } finally {
      announce = false;
    }
    if (target !== index && canvases[index]?.matches(":focus")) canvases[target]?.focus();
  }
  grid.addEventListener("click", click);
  grid.addEventListener("focusin", focus);
  grid.addEventListener("keydown", keydown);

  function trim(count: number) {
    while (canvases.length > count) {
      const canvas = canvases.pop()!;
      canvas.width = canvas.height = 0;
      canvas.remove();
    }
  }

  function draw(image: ScalarImage, position: Position, frame: number, display: SliceDisplay) {
    if (disposed) throw new Error("Slice view disposed");
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
      throw new RangeError("Frame outside the image");
    }
    const settings = normalizeSliceDisplay(display);
    const next = layoutSlices(image, position, settings);
    const range = [Infinity, -Infinity];
    const values = next.map(tile => sample(image, frame, tile, range));
    const colors = lookup(settings.colorMap);
    tiles = next;
    const focused = canvases.findIndex(canvas => canvas.matches(":focus"));
    const entry = focused >= 0 && focused < tiles.length ? focused : Math.max(0, tiles.findIndex(t => t.selected));
    lightbox = settings.layout === "lightbox";
    columns = lightbox ? Math.ceil(Math.sqrt(tiles.length)) : tiles.length;
    attribute(grid, "aria-label", lightbox ? "Lightbox" : "Volume slices");
    grid.style.gridTemplateColumns = "repeat(" + columns + ", minmax(0, 1fr))";
    trim(tiles.length);
    let message = "";
    tiles.forEach((tile, index) => {
      if (!canvases[index]) {
        const canvas = doc.createElement("canvas");
        // Confine application keyboard handling to a single interactive
        // canvas. Tab stays available for leaving the panel and viewer.
        canvas.setAttribute("role", "application");
        canvas.style.width = "100%";
        canvas.style.height = "auto";
        canvas.style.cursor = "crosshair";
        grid.insertBefore(canvas, status);
        canvases.push(canvas);
      }
      const canvas = canvases[index];
      canvas.tabIndex = !lightbox || index === entry ? 0 : -1;
      const readout = describe(canvas, tile, image, frame, lightbox, index, tiles.length);
      if (announce && tile.selected) message = readout;
      paint(canvas, tile, values[index], settings.window ?? image.presentation?.window ?? range, colors, image.presentation);
    });
    if (status.textContent !== message) status.textContent = message;
    if (focused >= tiles.length) canvases[entry].focus({ preventScroll: true });
  }

  async function exportPNG(maxSize = 2048) {
    if (disposed || !canvases.length) throw new Error("No slice image to export");
    if (!Number.isSafeInteger(maxSize) || maxSize < 1 || maxSize > 2048) {
      throw new RangeError("PNG size must be between 1 and 2048");
    }
    const output = doc.createElement("canvas");
    const rows = Math.ceil(canvases.length / columns);
    const edge = Math.min(canvases[0].width, maxSize / Math.max(columns, rows));
    output.width = Math.max(1, Math.round(columns * edge));
    output.height = Math.max(1, Math.round(rows * edge));
    const ctx = context(output);
    ctx.fillStyle = "#060c15";
    ctx.fillRect(0, 0, output.width, output.height);
    canvases.forEach((canvas, index) => {
      ctx.drawImage(canvas, index % columns * edge, Math.floor(index / columns) * edge, edge, edge);
    });
    return new Promise<Blob>((resolve, reject) => {
      output.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    grid.removeEventListener("click", click);
    grid.removeEventListener("focusin", focus);
    grid.removeEventListener("keydown", keydown);
    tiles = [];
    trim(0);
    grid.remove();
  }

  return { draw, exportPNG, dispose };
}
