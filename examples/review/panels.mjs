// SPDX-License-Identifier: AGPL-3.0-or-later
import { checkerboard, differencePlane, reslice, segmentationBoundaries } from "./geometry/index.mjs";
import { size } from "./phantom.mjs";

const half = (size - 1) / 2;
const clamp = n => Math.min(size - 1, Math.max(0, n));

// Both cursors live on the reference's 1 mm lattice, independent of file axes.
export function position([x, y, z], registration = "same-world") {
  const point = [x - half, y - half, z - 4];
  return { space: "worldMM", xyz: registration === "same-world" ? point : registration.aToB.map(point) };
}

export function cursorAt([x, y, z]) {
  return [x + half, y + half, z + 4];
}

function viewport([x, y, z], zoom) {
  const start = v => Math.min(2 * half * (1 - 1 / zoom), Math.max(0, v - half / zoom));
  const left = start(x), top = start(2 * half - y);
  return {
    left, top,
    plane: {
      origin: [left - half, half - top, z - 4],
      column: [1 / zoom, 0, 0], row: [0, -1 / zoom, 0], width: size, height: size
    }
  };
}

function flip(x, mirrored) {
  return mirrored ? size - 1 - x : x;
}

export function pick(button, event, cursor, { zoom, mirrored }) {
  const box = button.getBoundingClientRect();
  const { left, top } = viewport(cursor, zoom);
  const x = flip(clamp(Math.floor(size * (event.clientX - box.left) / box.width)), mirrored);
  const y = clamp(Math.floor(size * (event.clientY - box.top) / box.height));
  return [Math.round(left + x / zoom), Math.round(size - 1 - top - y / zoom), cursor[2]];
}

// Keep one plane per loaded image. Moving a crosshair or swapping a flicker
// frame can reuse it. No cache survives the lifetime of its image.
const cache = new WeakMap();
function samplePlane(image, plane, frame, labels = false, registration = "same-world") {
  const key = [frame, ...plane.origin, plane.column[0], labels].join(",");
  if (cache.get(image)?.key !== key || cache.get(image).registration !== registration) {
    const samples = reslice(image, plane, {
      registration, frame, interpolation: labels ? "nearest" : "linear"
    });
    cache.set(image, { key, registration, result: labels ? segmentationBoundaries(samples) : samples });
  }
  return cache.get(image).result;
}

function paint(canvas, samples, differences, mask, mirrored) {
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const rgb = image.data;
  for (let i = 0; i < samples.data.length; i++) {
    if (!samples.valid[i] || (differences && !differences.valid[i])) continue;
    const offset = i * 4;
    const delta = differences?.data[i];
    if (mask?.[i]) {
      rgb.set([255, 102, 211, 255], offset);
    } else if (delta) {
      rgb.set(delta > 0 ? [255, 158, 58, 255] : [75, 179, 255, 255], offset);
    } else if (samples.data[i] !== 0) {
      const luminance = samples.data[i] * 0.255;
      rgb[offset] = rgb[offset + 1] = luminance;
      rgb[offset + 2] = luminance + 4;
      rgb[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  canvas.style.transform = mirrored ? "scaleX(-1)" : "";
}

const plain = { number: String, list: values => values.join(", ") };

export function drawPanels(scans, cursor, frames, labels, view, format = plain) {
  const { mode, tileSize, flickerSide, boundaries, zoom, mirrored } = view;
  const planes = {};
  for (const side of ["a", "b"]) {
    const t = frames[side];
    const { image } = scans[side];
    const panel = document.getElementById(side);
    const [x, y, z] = cursor[side];
    const { left, top, plane } = viewport(cursor[side], zoom);
    const registration = side === "b" ? view.registration : "same-world";
    const native = position(cursor[side], registration);
    const location = image.locate(native);
    const pixels = planes[side] = samplePlane(image, plane, t, false, registration);
    const mask = boundaries ? samplePlane(labels.image, plane, 0, true) : null;
    let shown = pixels, delta;
    if (side === "b") {
      let title = "B  Candidate";
      if (mode === "difference") {
        delta = differencePlane(planes.a, pixels, { commonUnits: true });
        title = "B − A";
      } else if (mode === "checkerboard") {
        shown = checkerboard(planes.a, pixels, tileSize);
        title = "A / B  Tiles";
      } else if (mode === "flicker") {
        shown = planes[flickerSide];
        title = "Showing " + flickerSide.toUpperCase();
      }
      panel.querySelector("h2").textContent = title;
    }
    paint(panel.querySelector("canvas"), shown, delta, mask, mirrored);
    const percent = v => (v + .5) * 100 / size + "%";
    panel.querySelector(".vertical").style.left = percent(flip((x - left) * zoom, mirrored));
    panel.querySelector(".horizontal").style.top = percent((size - 1 - y - top) * zoom);
    panel.querySelector(".left").textContent = mirrored ? "R" : "L";
    panel.querySelector(".right").textContent = mirrored ? "L" : "R";
    panel.querySelector(".meta").textContent = "z = " + z + " / 8\nt = " + t + " / 4\n" + format.number(1 / zoom) + " mm/px";
    const [value, voxel] = panel.querySelector(".reading").children;
    value.textContent = side.toUpperCase() + " = " + format.number(image.sample(native, t));
    voxel.textContent = "i, j, k = (" + format.list(location.nearestStoredVoxel) + ")";
  }
}
