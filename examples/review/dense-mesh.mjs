// SPDX-License-Identifier: AGPL-3.0-or-later
// Deterministic, closed, folded synthetic hemisphere. This is a stress fixture,
// with no subject data, anatomical correspondence or inferred registration.
const columns = 512, bands = 320;
export const landmark = 1 + (bands / 2 - 1) * columns;

export function denseMesh() {
  const count = 2 + (bands - 1) * columns;
  const vertices = new Float32Array(3 * count);
  const values = new Float32Array(count);
  const indices = new Uint32Array(6 * (count - 2));
  const labels = new Array(count);
  function point(id, x, y, z) {
    const wave = Math.sin(13*x + 4*Math.sin(5*y + z)) +
      0.65*Math.sin(15*y + 3*Math.sin(5*z + 2*x)) + 0.36*Math.sin(19*z + 9*x);
    const depth = Math.exp(-2.6 * wave * wave);
    const scale = 1 - 0.15 * depth;
    vertices[3 * id] = 42 * x * scale;
    vertices[3 * id + 1] = 78 * y * scale;
    vertices[3 * id + 2] = 56 * z * scale;
    values[id] = depth;
    labels[id] = id === landmark ? "Landmark" : depth > 0.5 ? "Fold" : "Crown";
  }
  point(0, 0, 1, 0);
  point(count - 1, 0, -1, 0);
  let next = 0;
  function face(i, j, k) {
    indices[next++] = i;
    indices[next++] = j;
    indices[next++] = k;
  }
  for (let row = 1; row < bands; row++) {
    const v = (0.5 - row / bands) * Math.PI;
    const first = 1 + (row - 1) * columns;
    for (let col = 0; col < columns; col++) {
      const u = 2 * Math.PI * col / columns;
      const id = first + col;
      const right = first + (col + 1) % columns;
      point(id, Math.sin(u) * Math.cos(v), Math.sin(v), Math.cos(u) * Math.cos(v));
      if (row === 1) face(0, id, right);
      if (row === bands - 1) face(id, count - 1, right);
      else {
        face(id, id + columns, right);
        face(right, id + columns, right + columns);
      }
    }
  }
  return { vertices, indices, values, labels };
}

// A software depth buffer keeps the demonstration usable without WebGL.
// Pick the vertex with the largest barycentric weight on the visible face.
export function densePlot(canvas, mesh, select) {
  const { vertices, indices, values } = mesh;
  const ctx = canvas.getContext("2d");
  const width = canvas.width = 560, height = canvas.height = 480;
  const frame = ctx.createImageData(width, height);
  const pixels = frame.data;
  const depth = new Float32Array(width * height);
  const ids = new Int32Array(width * height);
  const screen = new Float32Array(vertices.length);
  let yaw = 0, pitch = 0, selected = null, linked = true;

  function triangle(a, b, c) {
    const ax = screen[3*a], ay = screen[3*a + 1], az = screen[3*a + 2];
    const bx = screen[3*b], by = screen[3*b + 1], bz = screen[3*b + 2];
    const cx = screen[3*c], cy = screen[3*c + 1], cz = screen[3*c + 2];
    const ux = bx-ax, uy = by-ay, uz = bz-az;
    const vx = cx-ax, vy = cy-ay, vz = cz-az;
    const area = ux*vy - uy*vx;
    if (area >= 0) return;
    const left = Math.ceil(Math.min(ax, bx, cx)), right = Math.floor(Math.max(ax, bx, cx));
    const top = Math.ceil(Math.min(ay, by, cy)), bottom = Math.floor(Math.max(ay, by, cy));
    if (left > right || top > bottom) return;
    const nx = uz*vy - uy*vz, ny = ux*vz - uz*vx;
    const light = Math.max(0, (-0.38*nx - 0.46*ny - 0.8*area) / Math.hypot(nx, ny, area));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const u = ((x-ax)*vy - (y-ay)*vx) / area;
        const v = (ux*(y-ay) - uy*(x-ax)) / area;
        const w = 1 - u - v;
        if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
        const z = az + u*uz + v*vz;
        const p = y*width + x;
        if (z <= depth[p]) continue;
        depth[p] = z;
        ids[p] = w >= u && w >= v ? a : u >= v ? b : c;
        const fold = w*values[a] + u*values[b] + v*values[c];
        const shade = (0.35 + 0.65*light) * (1 - 0.52*fold);
        pixels[4*p] = 145*shade + 8;
        pixels[4*p + 1] = 222*shade + 6;
        pixels[4*p + 2] = 245*shade + 18;
      }
    }
  }

  function mark(vertex, registered) {
    selected = vertex;
    linked = registered;
    ctx.putImageData(frame, 0, 0);
    if (vertex === null) return;
    const x = screen[3*vertex], y = screen[3*vertex + 1];
    const hidden = screen[3*vertex + 2] < depth[Math.round(y)*width + Math.round(x)] - 3;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, 2*Math.PI);
    ctx.setLineDash(hidden ? [6, 4] : []);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#0e1120";
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = registered ? "#84ffc4" : "#ffd088";
    ctx.stroke();
  }

  function render() {
    // Orthographic rotation about the origin. All radii are <= 78, so at
    // 2.8 pixels/unit the mesh remains within the canvas for every angle.
    const s = Math.sin(yaw), c = Math.cos(yaw), t = Math.sin(pitch), d = Math.cos(pitch);
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i], y = vertices[i+1], z = vertices[i+2];
      const rotated = z*c - x*s;
      screen[i] = width/2 + 2.8*(x*c + z*s);
      screen[i+1] = height/2 - 2.8*(y*d - rotated*t);
      screen[i+2] = 2.8*(y*t + rotated*d);
    }
    depth.fill(-Infinity);
    ids.fill(-1);
    for (let p = 0; p < pixels.length; p += 4) {
      pixels[p] = 14;
      pixels[p+1] = 17;
      pixels[p+2] = 32;
      pixels[p+3] = 255;
    }
    for (let i = 0; i < indices.length; i += 3) triangle(indices[i], indices[i+1], indices[i+2]);
    canvas.dataset.angle = [yaw, pitch].map(v => Math.round(v * 180 / Math.PI)).join(",");
    mark(selected, linked);
  }

  let drag, pending;
  function orbit(x, y) {
    yaw += x;
    pitch = Math.max(-Math.PI/2, Math.min(Math.PI/2, pitch + y));
    if (!pending) pending = requestAnimationFrame(() => { pending = null; render(); });
  }
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, moved: false };
  };
  canvas.onpointermove = e => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag = { x: e.clientX, y: e.clientY, moved: true };
    orbit(dx * 0.012, dy * 0.012);
  };
  canvas.onpointerup = e => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    if (!drag.moved) {
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor((e.clientX - rect.left)/rect.width * width);
      const y = Math.floor((e.clientY - rect.top)/rect.height * height);
      if (x >= 0 && x < width && y >= 0 && y < height && ids[y*width+x] >= 0) select(ids[y*width+x]);
    }
    drag = null;
  };
  canvas.onlostpointercapture = () => { drag = null; };
  canvas.onkeydown = e => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    orbit(e.key === "ArrowLeft" ? -0.15 : e.key === "ArrowRight" ? 0.15 : 0,
      e.key === "ArrowUp" ? -0.15 : e.key === "ArrowDown" ? 0.15 : 0);
  };
  render();
  return { mark, reset() { yaw = pitch = 0; render(); } };
}
