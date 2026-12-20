// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Position, ScalarImage } from "../geometry/index.mjs";
import { activeCanvas, createStatus, describeVoxel, readVoxelMeasurement, type Measurement } from "./readout.mjs";
import { createViewerLanguage, type ViewerLanguage } from "./language.mjs";
import { composePNG, context2D, PendingSliceContext } from "./png.mjs";
import { colorIndex, lookup } from "./palette.mjs";
import type { OverlayFrame } from "./overlay.mjs";
import {
  layoutSlices,
  sampleTile,
  normalizeSliceDisplay,
  pageIndex,
  type SliceDisplay,
  type SliceTile
} from "./slice-layout.mjs";
export { defaultSliceDisplay, normalizeSliceDisplay, type SliceDisplay, type SlicePlane } from "./slice-layout.mjs";

export interface SliceView {
  draw(image: ScalarImage, position: Position, frame: number, display: SliceDisplay, layer?: OverlayFrame): void;
  setLanguage(next: ViewerLanguage): void;
  exportPNG(maxSize?: number, caption?: readonly string[], extraPanel?: HTMLCanvasElement): Promise<Blob>;
  dispose(): void;
}

function sample(image: ScalarImage, frame: number, tile: SliceTile, range: number[]) {
  return sampleTile(tile, point => {
    const value = image.sample(point, frame);
    if (value === null || !Number.isFinite(value)) {
      // Keep explicit padding separate from the missing-data swatch.
      return image.presentation?.isPadding?.(point, frame) ? -Infinity : Infinity;
    }
    range[0] = Math.min(range[0], value);
    range[1] = Math.max(range[1], value);
    return value;
  });
}

function paint(
  canvas: HTMLCanvasElement,
  tile: SliceTile,
  values: Float64Array,
  [low, high]: readonly number[],
  colors: number[][],
  inverted: boolean | undefined,
  lang: ViewerLanguage,
  layer?: OverlayFrame["tiles"][number]
) {
  const { size, inset, labels, cursor, rows } = tile;
  const span = size - 2 * inset;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  canvas.dataset.plane = tile.name;
  canvas.dataset.slice = String(tile.slice);
  const ctx = context2D(canvas);
  const pixels = ctx.createImageData(span, span);
  const data = pixels.data;
  const background = [6, 12, 21],
    missing = [54, 43, 70];
  const overlay = layer && new Float64Array(span * span).fill(NaN);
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
        rgb = colors[colorIndex(v, low, high, inverted)];
        if (overlay && layer) overlay[offset / 4] = layer.values[index - 1];
      }
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }
    for (let y = rows[row] + 1; y < rows[row + 1]; y++) {
      data.copyWithin(y * stride, start, start + stride);
      overlay?.copyWithin(y * span, start / 4, start / 4 + span);
    }
  }
  if (layer && overlay) layer.blend(data, overlay, span);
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
  ctx.direction = "ltr";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = "600 " + Math.round(inset * 0.6) + "px system-ui";
  ctx.fillStyle = "#9de5e3";
  ctx.fillText(labels[0], half, size / 2, inset);
  ctx.fillText(labels[1], size - half, size / 2, inset);
  ctx.fillText(labels[2], size / 2, half);
  ctx.fillText(labels[3], size / 2, size - half);
  caption(ctx, tile, lang);
}

// Repaint only the caption margin when the language changes. Keep the
// anatomical letters in their original positions and reading direction.
function caption(
  ctx: CanvasRenderingContext2D,
  { plane, storedAxis, slice, inset, size }: SliceTile,
  lang: ViewerLanguage
) {
  const text = storedAxis
    ? lang.text("storedCaption", { axis: storedAxis, slice })
    : lang.text(`${plane}Caption`, { slice });
  ctx.fillStyle = "#060c15";
  ctx.fillRect(0, 0, size / 2 - inset / 2, inset);
  ctx.direction = lang.direction;
  ctx.textAlign = "left";
  ctx.fillStyle = "#e1e8f3";
  ctx.fillText(text, inset / 2, inset / 2, size / 2 - inset);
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
function describe(
  canvas: HTMLCanvasElement,
  tile: SliceTile,
  readout: string,
  lightbox: boolean,
  index: number,
  count: number,
  lang: ViewerLanguage
) {
  const [left, right, top, bottom] = tile.labels;
  const { storedAxis, plane, slice } = tile;
  const panel = storedAxis
    ? lang.text("storedSlice", { axis: storedAxis, slice })
    : lang.text(`${plane}Slice`, { slice });
  const name =
    (lightbox ? lang.text("lightboxTile", { index: index + 1, count }) + " " : "") +
    panel +
    " " +
    lang.text("orientation", { left, right, top, bottom });
  const instructions = lang.text("sliceInstructions") + (lightbox ? " " + lang.text("lightboxInstructions") : "");
  attribute(canvas, "dir", lang.direction);
  attribute(canvas, "aria-label", name);
  attribute(canvas, "aria-description", readout + " " + instructions);
  attribute(canvas, "aria-keyshortcuts", shortcuts + (lightbox ? " Enter Space" : ""));
  attribute(canvas, "aria-current", lightbox && tile.selected ? "true" : null);
}

/** After canvas restoration, redraw requests a fresh draw from the owner.
 * PNG export stays unavailable until the owner successfully repaints the grid. */
export function createSliceView(
  element: HTMLElement,
  select: (position: Position) => void,
  pendingPosition?: () => Position | undefined,
  redraw?: () => void,
  lang: ViewerLanguage = createViewerLanguage()
): SliceView {
  const doc = element.ownerDocument;
  const grid = doc.createElement("div");
  grid.className = "brainbrowser-slices";
  grid.setAttribute("role", "group");
  // The sequence of planes and lightbox tiles must never be mirrored.
  grid.style.direction = "ltr";
  grid.style.display = "grid";
  grid.style.gap = "2px";
  const status = createStatus(grid);
  element.appendChild(grid);
  const canvases: HTMLCanvasElement[] = [];
  const lost = new Set<HTMLCanvasElement>();
  let painted = false;
  let tiles: SliceTile[] = [];
  let measurements: Measurement[] = [];
  let columns = 1;
  let disposed = false;
  let lightbox = false;
  let announce = false;
  let deferred: Position | undefined;

  let mouseClick: HTMLCanvasElement | undefined;
  let drag: { id: number; canvas: HTMLCanvasElement; last: number; pending?: number; frame?: number } | undefined;

  function updateText(report: boolean) {
    attribute(grid, "aria-label", lang.text(lightbox ? "lightbox" : "volumeSlices"));
    let message = "";
    canvases.forEach((canvas, index) => {
      const tile = tiles[index];
      const text = describeVoxel(measurements[index], lang);
      describe(canvas, tile, text, lightbox, index, tiles.length, lang);
      if (report && tile.selected) message = text;
    });
    if (status.textContent !== message) status.textContent = message;
  }

  function setLanguage(next: ViewerLanguage) {
    if (disposed) return;
    lang = next;
    grid.lang = lang.locale;
    status.dir = lang.direction;
    updateText(!!status.textContent);
    if (!painted) return;
    tiles.forEach((tile, index) => {
      const ctx = canvases[index].getContext("2d");
      if (ctx && !ctx.isContextLost?.()) caption(ctx, tile, lang);
    });
  }
  setLanguage(lang);

  function hit(canvas: HTMLCanvasElement, event: MouseEvent) {
    const tile = tiles[canvases.indexOf(canvas)];
    if (!painted || !tile) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = Math.floor(((event.clientX - box.left) * tile.size) / box.width);
    const y = Math.floor(((event.clientY - box.top) * tile.size) / box.height);
    const index = tile.indexAt(x + 0.5, y + 0.5);
    if (index >= 0) return { tile, index };
  }

  function click(event: MouseEvent) {
    // Keep touch taps, assistive activation and standalone clicks. A mouse
    // gesture has already picked on press, even if it was later cancelled.
    const handled = event.detail > 0 && event.target === mouseClick;
    mouseClick = undefined;
    if (handled) return;
    const pick = hit(event.target as HTMLCanvasElement, event);
    if (pick) select(pick.tile.position(pick.index));
  }

  function press(event: PointerEvent) {
    mouseClick = undefined;
    if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey || event.defaultPrevented) return;
    const canvas = event.target as HTMLCanvasElement;
    const pick = hit(canvas, event);
    if (!pick) return;
    stopDrag();
    canvas.setPointerCapture(event.pointerId);
    mouseClick = canvas;
    drag = { id: event.pointerId, canvas, last: pick.index };
    select(pick.tile.position(pick.index));
  }

  function move(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const pick = hit(drag.canvas, event);
    if (!pick) return;
    // A fast mouse can report several positions between paints. Keep only
    // the last in-bounds voxel, including when the pointer exits the tile.
    drag.pending = pick.index;
    drag.frame ??= requestAnimationFrame(flushDrag);
  }

  function flushDrag() {
    if (!drag) return;
    drag.frame = undefined;
    const index = drag.pending;
    drag.pending = undefined;
    const tile = tiles[canvases.indexOf(drag.canvas)];
    if (painted && tile && index !== undefined && index !== drag.last) {
      drag.last = index;
      select(tile.position(index));
    }
  }

  function stopDrag(event?: PointerEvent) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame);
    try {
      if (event?.type === "pointerup") flushDrag();
    } finally {
      drag = undefined;
    }
  }

  // One Tab stop for the whole lightbox. Pointer focus also changes its entry point.
  function focus(event: FocusEvent) {
    if (lightbox) for (const canvas of canvases) canvas.tabIndex = canvas === event.target ? 0 : -1;
  }

  function keydown(event: KeyboardEvent) {
    if (!painted) return;
    const index = canvases.indexOf(event.target as HTMLCanvasElement);
    const key = event.key;
    if (
      index < 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.isComposing ||
      event.defaultPrevented
    )
      return;
    const arrow = arrows.includes(key);
    if (!arrow && !paging.includes(key) && !(lightbox && (key === "Enter" || key === " "))) return;
    event.preventDefault();
    stopDrag();
    const target = lightbox ? pageIndex(index, tiles.length, key) : index;
    // A focus change already reads the destination panel. Otherwise publish
    // just the accepted keyboard selection, never a stream of playback frames.
    announce = target === index;
    try {
      select(tiles[target].move(key, pendingPosition?.()));
      // During page eviction focus moves before the new voxel is readable.
      // Remember only this request so a later pointer or host edit wins.
      deferred = pendingPosition?.();
    } finally {
      announce = false;
    }
    if (target !== index && canvases[index] === activeCanvas(grid)) canvases[target]?.focus();
  }
  // These events don't bubble. A restored canvas starts blank, so wait
  // for the whole grid before asking the viewer for the current frame.
  function contextLost(event: Event) {
    const canvas = event.target as HTMLCanvasElement;
    if (!canvases.includes(canvas)) return;
    stopDrag();
    lost.add(canvas);
    painted = false;
  }
  function contextRestored(event: Event) {
    if (lost.delete(event.target as HTMLCanvasElement) && !lost.size) redraw?.();
  }
  const lifetime = new AbortController();
  const listener = { signal: lifetime.signal };
  grid.addEventListener("contextlost", contextLost, { ...listener, capture: true });
  grid.addEventListener("contextrestored", contextRestored, { ...listener, capture: true });
  grid.addEventListener("pointerdown", press, listener);
  grid.addEventListener("pointermove", move, listener);
  grid.addEventListener("pointerup", stopDrag, listener);
  grid.addEventListener("pointercancel", stopDrag, listener);
  grid.addEventListener("lostpointercapture", stopDrag, listener);
  grid.addEventListener("click", click, listener);
  grid.addEventListener("focusin", focus, listener);
  grid.addEventListener("keydown", keydown, listener);

  function trim(count: number) {
    while (canvases.length > count) {
      const canvas = canvases.pop()!;
      lost.delete(canvas);
      canvas.width = canvas.height = 0;
      canvas.remove();
    }
  }

  function draw(image: ScalarImage, position: Position, frame: number, display: SliceDisplay, layer?: OverlayFrame) {
    if (disposed) throw new Error("Slice view disposed");
    const previous = tiles;
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= image.frames) {
      throw new RangeError("Frame outside the image");
    }
    const settings = normalizeSliceDisplay(display);
    const next = layoutSlices(image, position, settings);
    const range = [Infinity, -Infinity];
    const values = next.map(tile => sample(image, frame, tile, range));
    // Finish all decoder calls before changing the grid or any canvas.
    const readouts = next.map((tile, index) => {
      const measurement = readVoxelMeasurement(image, tile.anchor, frame);
      if (layer) measurement.overlay = { frame: layer.index, value: layer.tiles[index].anchor };
      return measurement;
    });
    const presentation = image.presentation;
    const window = settings.window ?? presentation?.window ?? range;
    const inverted = presentation?.inverted;
    // A borrowed decoder can synchronously draw a newer selection or
    // replace the image. Only the still-current draw may touch the grid.
    if (disposed || tiles !== previous) return;
    // A smaller layout can discard the lost panels. Otherwise preserve
    // the last complete layout, readouts and pixels until restoration.
    if (lost.size && canvases.some((canvas, i) => i < next.length && lost.has(canvas))) {
      throw new PendingSliceContext("Canvas 2D unavailable");
    }
    const colors = lookup(settings.colorMap);
    if (drag) {
      const index = canvases.indexOf(drag.canvas);
      if (previous.length !== next.length || previous[index].plane !== next[index].plane) stopDrag();
    }
    painted = false;
    tiles = next;
    measurements = readouts;
    const active = activeCanvas(grid);
    const focused = active ? canvases.indexOf(active) : -1;
    const report = announce || (focused >= 0 && position === deferred);
    deferred = undefined;
    const entry =
      focused >= 0 && focused < tiles.length
        ? focused
        : Math.max(
            0,
            tiles.findIndex(t => t.selected)
          );
    lightbox = settings.layout === "lightbox";
    columns = lightbox ? Math.ceil(Math.sqrt(tiles.length)) : tiles.length;
    grid.style.gridTemplateColumns = "repeat(" + columns + ", minmax(0, 1fr))";
    trim(tiles.length);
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
      paint(canvas, tile, values[index], window, colors, inverted, lang, layer?.tiles[index]);
    });
    if (lost.size) throw new Error("Canvas 2D unavailable");
    canvases.forEach(context2D);
    painted = true;
    updateText(report);
    if (focused >= tiles.length) canvases[entry].focus({ preventScroll: true });
  }

  async function exportPNG(maxSize?: number, caption?: readonly string[], extraPanel?: HTMLCanvasElement) {
    if (disposed || !painted) throw new Error("No slice image to export");
    if (!extraPanel) return composePNG(canvases, columns, maxSize, caption);
    const panels = [...canvases, extraPanel];
    return composePNG(panels, Math.ceil(Math.sqrt(panels.length)), maxSize, caption);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    lifetime.abort();
    stopDrag();
    mouseClick = undefined;
    tiles = [];
    measurements = [];
    trim(0);
    grid.remove();
  }

  return { draw, setLanguage, exportPNG, dispose };
}
