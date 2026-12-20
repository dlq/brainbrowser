// SPDX-License-Identifier: AGPL-3.0-or-later
import { createSurfaceLink } from "./vendor/geometry/surface-link.mjs";

// Small fixed orthographic views keep this example independent of a 3D engine.
// Store the visible triangle's dominant vertex at each pixel for picking.
function project(canvas, vertices, lighting, triangles, side) {
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  const frame = ctx.createImageData(size, size);
  const depth = new Float32Array(size * size).fill(-Infinity);
  const hits = new Int32Array(size * size).fill(-1);
  const points = Array.from({ length: vertices.length / 3 }, (_, i) => {
    const x = size / 2 + side * (vertices[i*3 + 1] - 5) * 2.6;
    const y = size / 2 - vertices[i*3 + 2] * 2.6;
    const z = side * vertices[i*3];
    const light = side * (0.8 * lighting[i*4] - 0.3 * lighting[i*4 + 1]) + 0.5 * lighting[i*4 + 2];
    const shade = (0.42 + 0.58 * Math.max(0, light / 127)) * lighting[i*4 + 3] / 127;
    return { x, y, z, shade };
  });

  for (let t = 0; t < triangles.length; t += 3) {
    const i = triangles[t], j = triangles[t+1], k = triangles[t+2];
    const a = points[i], b = points[j], c = points[k];
    const dx = b.x - a.x, dy = b.y - a.y, ex = c.x - a.x, ey = c.y - a.y;
    const area = dx * ey - dy * ex;
    if (area === 0) continue;
    const right = Math.max(a.x, b.x, c.x), bottom = Math.max(a.y, b.y, c.y);
    for (let y = Math.ceil(Math.min(a.y, b.y, c.y)); y <= bottom; y++) {
      for (let x = Math.ceil(Math.min(a.x, b.x, c.x)); x <= right; x++) {
        const u = ((x - a.x) * ey - (y - a.y) * ex) / area;
        const v = ((y - a.y) * dx - (x - a.x) * dy) / area;
        const w = 1 - u - v;
        if (Math.min(u, v, w) < 0) continue;
        const p = y * size + x, z = w * a.z + u * b.z + v * c.z;
        if (z <= depth[p]) continue;
        depth[p] = z;
        hits[p] = w >= u && w >= v ? i : u >= v ? j : k;
        const light = w * a.shade + u * b.shade + v * c.shade;
        frame.data[p*4] = 20 + 211 * light;
        frame.data[p*4 + 1] = 32 + 210 * light;
        frame.data[p*4 + 2] = 55 + 200 * light;
        frame.data[p*4 + 3] = 255;
      }
    }
  }

  return {
    pick(x, y) { return hits[Math.floor(y * size) * size + Math.floor(x * size)]; },
    mark(index) {
      ctx.putImageData(frame, 0, 0);
      if (index === null) return;
      const { x, y, z } = points[index];
      const hidden = z < depth[Math.round(y) * size + Math.round(x)] - 2;
      ctx.setLineDash(hidden ? [6, 5] : []);
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = "#ffda67";
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  };
}

export async function setup({ viewer, controls, status, host, signal }) {
  const response = await fetch(new URL("./cortex.bin", import.meta.url), { signal });
  if (!response.ok) throw Error("Left cortex unavailable");
  const data = await response.arrayBuffer();
  signal.throwIfAborted();
  const count = new DataView(data).getUint32(0, true);
  const vertices = new Float32Array(data, 4, count * 3);
  const original = new Uint32Array(data, 4 + count * 12, count);
  const lighting = new Int8Array(data, 4 + count * 16, count * 4);
  const triangles = new Uint16Array(data, 4 + count * 20);
  const link = createSurfaceLink({ vertices }, viewer.image, {
    registration: "same-world", maxDistanceMM: 4
  });
  viewer.setDisplay({ layout: "sagittal" });
  const canvas = document.createElement("canvas");
  canvas.className = "cortex";
  canvas.width = canvas.height = 480;
  host.prepend(canvas);

  let view, current, picked;
  function mark(hit) {
    current = hit;
    view.mark(hit.linked ? hit.vertex : null);
    status.textContent = hit.linked
      ? "Left cortex · Vertex " + original[hit.vertex] + " · " + hit.distanceMM.toFixed(2) + " mm from voxel centre"
      : "No surface vertex within 4 mm. Pick a point on the left cortex.";
  }
  // Keep the exact picked ID when several vertices map to one voxel.
  const off = viewer.on("selection", ({ storedVoxel }) => {
    mark(picked ?? link.probeVolume({ space: "storedVoxel", xyz: storedVoxel }));
  });
  signal.addEventListener("abort", () => { off(); canvas.remove(); }, { once: true });
  function pick(x, y) {
    const vertex = view.pick(x, y);
    if (vertex < 0) return;
    picked = link.probeVertex(vertex);
    try {
      if (picked.linked) viewer.setPosition({ space: "storedVoxel", xyz: picked.location.nearestStoredVoxel });
    } finally {
      picked = null;
    }
  }
  canvas.addEventListener("click", event => {
    const rect = canvas.getBoundingClientRect();
    pick((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  }, { signal });

  function button(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", action, { signal });
    controls.append(button);
    return button;
  }
  function show(side) {
    lateral.setAttribute("aria-pressed", String(side === -1));
    medial.setAttribute("aria-pressed", String(side === 1));
    canvas.setAttribute("aria-label", (side === -1 ? "Lateral" : "Medial") + " view of the left cortex");
    view = project(canvas, vertices, lighting, triangles, side);
    if (current) mark(current);
  }
  const lateral = button("Lateral", () => show(-1));
  const medial = button("Medial", () => show(1));
  const samples = [[0.5, 0.5], [0.32, 0.42], [0.58, 0.32], [0.73, 0.45], [0.46, 0.6]];
  let next = 0;
  function advance() { pick(...samples[next++ % samples.length]); }
  button("Next point", advance);
  show(-1);
  advance();
}
