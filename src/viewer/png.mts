// SPDX-License-Identifier: AGPL-3.0-or-later
export interface PNGOptions {
  /** Maximum edge in pixels, including the caption. Defaults to 2048. */
  readonly maxSize?: number;
  /** Use visible to include the linked volume or capture a volume-only view. */
  readonly panels?: "slices" | "visible";
  /** Up to two single lines of host-supplied text. No automatic metadata. */
  readonly caption?: readonly string[];
}

// Only a reported loss before a draw can wait for contextrestored.
// An unreported failure below still requires a real rollback.
export class PendingSliceContext extends Error {}

// During context loss, canvas writes can silently do nothing. Check again
// before publishing a frame or handing a completed copy to the encoder.
export function context2D(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx || ctx.isContextLost?.()) throw new Error("Canvas 2D unavailable");
  return ctx;
}

/** Copy all rasters in this task, before a frame change or a GPU buffer swap.
 * Only PNG encoding is asynchronous. Never read page text or host controls. */
export async function composePNG(
  panels: readonly HTMLCanvasElement[],
  columns: number,
  maxSize = 2048,
  caption: readonly string[] = []
) {
  if (!Number.isSafeInteger(maxSize) || maxSize < 1 || maxSize > 2048) {
    throw new RangeError("PNG size must be between 1 and 2048");
  }
  if (
    !Array.isArray(caption) ||
    caption.length > 2 ||
    Array.from(caption).some(line => typeof line !== "string" || line.length > 256 || /[\r\n\u2028\u2029]/.test(line))
  ) {
    throw new TypeError("Expected up to two caption lines of at most 256 characters each");
  }
  const footer = caption.length ? 12 + 22 * caption.length : 0;
  if (footer >= maxSize) throw new RangeError("PNG too small for the caption");
  if (!panels.length || panels.some(p => !p.width || !p.height)) throw new Error("No image to export");

  const first = panels[0];
  const rows = Math.ceil(panels.length / columns);
  const scale = Math.min(1, maxSize / (columns * first.width), (maxSize - footer) / (rows * first.height));
  const w = first.width * scale,
    h = first.height * scale;
  const output = first.ownerDocument.createElement("canvas");
  output.width = Math.max(1, Math.round(columns * w));
  output.height = Math.max(1, Math.round(rows * h)) + footer;
  if (footer && output.width <= 16) throw new RangeError("PNG too narrow for the caption");
  const ctx = context2D(output);
  ctx.fillStyle = "#060c15";
  ctx.fillRect(0, 0, output.width, output.height);
  panels.forEach((panel, index) => {
    // Letterbox a rectangular volume in a square slice grid without cropping.
    const fit = Math.min(w / panel.width, h / panel.height);
    const width = panel.width * fit,
      height = panel.height * fit;
    ctx.drawImage(
      panel,
      (index % columns) * w + (w - width) / 2,
      Math.floor(index / columns) * h + (h - height) / 2,
      width,
      height
    );
    // A lost context can silently contribute transparent pixels before
    // the loss event reaches the viewer. Never encode that blank panel.
    const slice = panel.getContext("2d");
    const source = slice ?? panel.getContext("webgl2");
    if (!source || source.isContextLost?.()) throw new Error("Lost panel image during PNG export");
    // A bitmap can be cleared without a loss event. Slice margins are
    // always opaque, even when the scan contains transparent padding.
    if (slice && !slice.getImageData(0, 0, 1, 1).data[3]) throw new Error("Blank slice during PNG export");
  });
  if (footer) {
    ctx.fillStyle = "white";
    ctx.font = "14px sans-serif";
    caption.forEach((line, i) => {
      // Even a single glyph can extend past the line box, e.g. stacked accents.
      const top = output.height - footer + 6 + 22 * i;
      ctx.save();
      ctx.beginPath();
      ctx.rect(8, top, output.width - 16, 22);
      ctx.clip();
      ctx.fillText(line, 8, top + 14, output.width - 16);
      ctx.restore();
    });
  }
  context2D(output);
  return new Promise<Blob>((resolve, reject) => {
    output.toBlob(blob => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))), "image/png");
  });
}
