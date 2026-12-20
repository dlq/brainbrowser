// SPDX-License-Identifier: AGPL-3.0-or-later
import { fixed } from "./viewer.mjs";
import { createSurfaceLink } from "./vendor/geometry/surface-link.mjs";

// Project into a 200 mm field centred on this left hemisphere. Only this
// camera rotates. The link always sees the original scanner coordinates.
function createView(canvas, vertices, lighting, triangles) {
  const ctx = canvas.getContext("2d");
  const size = canvas.width;
  const frame = ctx.createImageData(size, size);
  const depth = new Float32Array(size * size);
  const hits = new Int32Array(size * size);
  const points = Array.from({ length: vertices.length / 3 }, () => ({ x: 0, y: 0, z: 0, shade: 0 }));

  function project(yaw, pitch) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const up = Math.cos(pitch), tilt = Math.sin(pitch);
    const scale = size / 200;
    for (let i = 0; i < points.length; i++) {
      const x = -28 - vertices[i*3], y = 5 - vertices[i*3 + 1], z = -vertices[i*3 + 2];
      const front = c * x - s * y;
      const point = points[i];
      point.x = size / 2 + scale * (c * y + s * x);
      point.y = size / 2 + scale * (up * z + tilt * front);
      point.z = up * front - tilt * z;
      // Rotate normals too, with a fixed light above and left of the camera.
      const nx = -lighting[i*4], ny = -lighting[i*4 + 1], nz = -lighting[i*4 + 2];
      const facing = c * nx - s * ny;
      const light = 0.8 * (up * facing - tilt * nz) - 0.3 * (c * ny + s * nx) - 0.5 * (up * nz + tilt * facing);
      point.shade = (0.42 + 0.58 * Math.max(0, light / 127)) * lighting[i*4 + 3] / 127;
    }

    // Rebuild the visible surface and its vertex IDs together for accurate picking.
    frame.data.fill(0);
    depth.fill(-Infinity);
    hits.fill(-1);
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
  }

  return {
    project,
    pick(x, y) {
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return -1;
      return hits[Math.floor(y * size) * size + Math.floor(x * size)];
    },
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
  canvas.lang = document.documentElement.lang;
  canvas.width = canvas.height = 520;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-description", "Drag or use the arrow keys to rotate. Click to select a vertex, or use Next point.");
  canvas.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown");
  host.prepend(canvas);

  const view = createView(canvas, vertices, lighting, triangles);
  let current, picked, pending;
  function mark(hit) {
    current = hit;
    view.mark(hit.linked ? hit.vertex : null);
    status.textContent = hit.linked
      ? "Left cortex · Vertex " + original[hit.vertex] + " · " + fixed(hit.distanceMM, 2) + " mm from voxel centre"
      : "No surface vertex within 4 mm. Pick a point on the left cortex.";
  }
  // Keep the exact picked ID when several vertices map to one voxel.
  const off = viewer.on("selection", ({ storedVoxel }) => {
    mark(picked ?? link.probeVolume({ space: "storedVoxel", xyz: storedVoxel }));
  });
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(pending);
    off();
    canvas.remove();
  }, { once: true });
  function pick(x, y, skipCurrent = false) {
    const vertex = view.pick(x, y);
    if (vertex < 0 || (skipCurrent && current?.vertex === vertex)) return false;
    picked = link.probeVertex(vertex);
    try {
      if (picked.linked) viewer.setPosition({ space: "storedVoxel", xyz: picked.location.nearestStoredVoxel });
    } finally {
      picked = null;
    }
    return true;
  }
  function button(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", action, { signal });
    controls.append(button);
    return button;
  }
  let yaw = 0, pitch = 0;
  function draw() {
    pending = undefined;
    const outside = pitch === 0 && yaw === 0;
    const inside = pitch === 0 && Math.abs(yaw) === Math.PI;
    lateral.setAttribute("aria-pressed", String(outside));
    medial.setAttribute("aria-pressed", String(inside));
    const label = outside ? "Lateral" : inside ? "Medial" : "Rotated";
    canvas.setAttribute("aria-label", label + " view of the left cortex");
    view.project(yaw, pitch);
    view.mark(current?.linked ? current.vertex : null);
  }
  function orient(horizontal, vertical) {
    yaw = horizontal % (2 * Math.PI);
    pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, vertical));
    pending ??= requestAnimationFrame(draw);
  }
  const lateral = button("Lateral", () => orient(0, 0));
  const medial = button("Medial", () => orient(Math.PI, 0));
  const samples = [[0.5, 0.5], [0.334, 0.426], [0.58, 0.32], [0.73, 0.45], [0.46, 0.6]];
  let next = 0;
  function advance() {
    for (let i = 0; i < samples.length; i++) {
      if (pick(...samples[next++ % samples.length], true)) break;
    }
  }
  button("Next point", advance);
  draw();
  advance();

  let drag;
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw, pitch, moved: false };
  }, { signal });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const scale = Math.PI / canvas.clientWidth;
    orient(drag.yaw + dx * scale, drag.pitch + dy * scale);
  }, { signal });
  canvas.addEventListener("pointerup", event => {
    if (event.pointerId !== drag?.id) return;
    const moved = drag.moved;
    drag = undefined;
    if (moved) return;
    const rect = canvas.getBoundingClientRect();
    pick((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  }, { signal });
  canvas.addEventListener("lostpointercapture", event => {
    if (event.pointerId === drag?.id) drag = undefined;
  }, { signal });
  canvas.addEventListener("keydown", event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const step = Math.PI / 12;
    switch (event.key) {
      case "ArrowLeft": orient(yaw - step, pitch); break;
      case "ArrowRight": orient(yaw + step, pitch); break;
      case "ArrowUp": orient(yaw, pitch - step); break;
      case "ArrowDown": orient(yaw, pitch + step); break;
      default: return;
    }
    event.preventDefault();
  }, { signal });
}
