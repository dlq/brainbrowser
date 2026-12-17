// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in test of the host-owned scene and registered browser APIs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { createSurfaceReview, decodeMgh } from "../../build/geometry/index.mjs";
import { parse } from "../parse-worker.mjs";
import { launchGraphicsBrowser } from "../graphics-browser.mjs";
import { serveReview } from "../review-server.mjs";

const [directory, ...engines] = process.argv.slice(2);
if (!directory) throw Error("Pass the reference directory produced by cortex.py");
if (!engines.length) engines.push("chromium");
assert.ok(engines.every(name => ["chromium", "webkit", "firefox"].includes(name)));
const ref = JSON.parse(readFileSync(join(directory, "cortex.json")));
const rays = [...ref.lh.rays, ...ref.rh.rays];
assert.equal(rays.length, 6);
assert.ok(rays.some(ray => ray.vertex !== ray.reverse), "Include a changed ID after snapping");
const files = ["brain.mgz", "ribbon.mgz", ...["lh", "rh"].flatMap(side =>
  ["white", "pial.T2", "thickness"].map(suffix => side + "." + suffix))].map(name => {
  const buffer = readFileSync(join(directory, name));
  assert.equal(createHash("sha256").update(buffer).digest("hex"), ref.sources[name]);
  return { name, buffer, mimeType: "application/octet-stream" };
});

// Independently reload the original files for headless verification. The
// display mesh uses float32 midpoints, including after splitting the scene.
async function prepareReviews() {
  const bytes = name => files.find(f => f.name === name).buffer;
  const brain = decodeMgh(gunzipSync(bytes("brain.mgz"), { maxOutputLength: 17 * 1024 ** 2 }));
  const reviews = {};
  for (const side of ["lh", "rh"]) {
    const read = (suffix, format = "freesurferbin") =>
      parse(format, Uint8Array.from(bytes(side + "." + suffix)).buffer);
    const white = await read("white"), pial = await read("pial.T2");
    const vertices = Float32Array.from(white.vertices, (v, i) => (v + pial.vertices[i]) / 2);
    const { values } = await read("thickness", "thickness");
    reviews[side] = createSurfaceReview({ vertices, values }, brain, {
      mesh: { id: side, revision: "midpoint-f32-v1" }, volume: { id: "brain", revision: "1" },
      registration: { surfaceToWorld: brain.surfaceToWorld }, maxDistanceMM: 1
    });
  }
  return reviews;
}
const reviews = await prepareReviews();

async function mount({ lh, rh, requireWebGL }) {
  const THREE = await import("/deps/three.module.js");
  const { createViewer, readScalarImage } = await import("/viewer/index.mjs");
  const { createSurfaceModel } = await import("/viewer/surface.mjs");
  const { createSurfaceReview } = await import("/geometry/index.mjs");
  const input = document.querySelector("input");
  const files = new Map(Array.from(input.files, file => [file.name, file]));
  function check(ok, label) { if (!ok) throw Error(label); }
  async function parse(name) {
    const data = await files.get(name).arrayBuffer();
    const worker = new Worker("/deps/freesurferbin" + (name.endsWith("thickness") ? ".intensity" : "") + ".worker.js");
    let timeout;
    try {
      return await new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(Error("FreeSurfer worker timed out")), 20000);
        worker.onerror = e => reject(Error(e.message));
        worker.onmessage = e => e.data.error ? reject(Error(e.data.error_message)) : resolve(e.data);
        worker.postMessage({ data }, [data]);
      });
    } finally {
      clearTimeout(timeout);
      worker.terminate();
    }
  }

  const options = { format: "mgh", maxBytes: 32 * 1024 ** 2 };
  const brain = await readScalarImage(files.get("brain.mgz"), options);
  const image = await readScalarImage(files.get("ribbon.mgz"), options);
  async function hemisphere(side, expected) {
    const white = await parse(side + ".white"), pial = await parse(side + ".pial.T2");
    const { values } = await parse(side + ".thickness");
    const { indices } = white.shapes[0];
    const vertices = Float32Array.from(white.vertices, (v, i) => (v + pial.vertices[i]) / 2);
    check(vertices.length === expected.vertices * 3 && values.length === expected.vertices &&
      indices.length === expected.faces * 3 && indices.length === pial.shapes[0].indices.length &&
      indices.every((id, i) => id === pial.shapes[0].indices[i]), "FreeSurfer topology or scalars changed");
    const link = createSurfaceReview({ vertices, values }, brain, {
      mesh: { id: side, revision: "midpoint-f32-v1" }, volume: { id: "brain", revision: "1" },
      registration: { surfaceToWorld: brain.surfaceToWorld }, maxDistanceMM: 1
    });
    return { vertices, indices, values, link };
  }
  const parts = { left: await hemisphere("lh", lh), right: await hemisphere("rh", rh) };
  const model = createSurfaceModel(THREE, parts);
  const scene = new THREE.Scene();
  scene.add(model.object, new THREE.AmbientLight(0xffffff, Math.PI));
  const camera = new THREE.OrthographicCamera(-128, 128, 128, -128, 1, 500);
  camera.position.z = 250;
  camera.updateMatrixWorld();
  const canvas = document.body.appendChild(document.createElement("canvas"));
  canvas.width = canvas.height = 512;
  const gl = canvas.getContext("webgl2", { antialias: false });
  check(gl || !requireWebGL, "Required WebGL2 context unavailable");
  const renderer = gl && new THREE.WebGLRenderer({ canvas, context: gl });
  if (renderer) renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const host = document.body.appendChild(document.createElement("div"));
  const viewer = createViewer(host, { display: { cursor: false, layout: "axial", window: [0,255] } });
  await viewer.load(brain);
  viewer.setOverlay({ image, source: { id: "ribbon", revision: "1" }, registration: "same-world",
    frame: 0, opacity: 1, style: { kind: "labels", color: [120, 240, 90] } });
  const ray = new THREE.Raycaster();
  const marker = new THREE.Mesh(new THREE.SphereGeometry(2), new THREE.MeshBasicMaterial({ color: 0x0000ff }));
  let picked;
  function hits(x, y) {
    ray.setFromCamera({ x: (x + .5) / 256 - 1, y: 1 - (y + .5) / 256 }, camera);
    return ray.intersectObject(model.object);
  }
  function palette(shifted) {
    for (const part of ["left", "right"]) {
      model.shape(part).setScalars(parts[part].values, t => {
        const level = Math.min(1, Math.max(0, t / 8));
        return shifted ? [0, level, 0] : [level, 0, 0];
      });
    }
  }
  function checkPixel(x, y, expected) {
    const pixel = new Uint8Array(4);
    gl.readPixels(x, 511 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    check(expected.every((v, i) => Math.abs(v - pixel[i]) <= 2),
      "Mesh pixel " + [x, y] + " expected " + expected + " got " + pixel);
  }
  function draw(controls, shifted) {
    scene.updateMatrixWorld(true);
    if (!renderer) return;
    renderer.render(scene, camera);
    check(renderer.info.render.triangles === lh.faces + rh.faces, "Missing cortical faces");
    for (const { x, y, red, side } of controls) {
      const expected = shifted ? [0, red, 0, 255] : [red, 0, 0, 255];
      checkPixel(x + (shifted ? (side === "lh" ? -16 : 16) : 0), y, expected);
    }
    check(gl.getError() === gl.NO_ERROR, "WebGL error");
  }
  function select(event) {
    const { left, top } = canvas.getBoundingClientRect();
    const list = hits(Math.floor(event.clientX - left), Math.floor(event.clientY - top));
    const hit = model.pick(list);
    const probe = parts[hit.part].link.probeVertex(hit.index);
    viewer.setPosition({ space: "worldMM", xyz: probe.worldMM });
    const { nearestStoredVoxel, overlay, value } = viewer.selection;
    const reverse = parts[hit.part].link.probeVolume({ space: "storedVoxel", xyz: nearestStoredVoxel });
    const finding = parts[hit.part].link.captureFinding({ vertex: hit.index });
    picked = { hit, finding: JSON.stringify(finding), face: list[0].faceIndex, depth: list[0].point.z, world: probe.worldMM,
      centre: nearestStoredVoxel, label: overlay.value, value, reverse: reverse.vertex, distance: reverse.distanceMM };
  }
  canvas.addEventListener("pointerdown", select);
  return {
    rendered: !!renderer,
    display({ controls, shifted }) {
      if (shifted) model.separateHalves(8);
      palette(shifted);
      draw(controls, shifted);
    },
    result([r, a, s]) {
      const axial = host.querySelector('canvas[data-plane="axial"]');
      const centre = n => Math.floor(32 + (n + .5) * 448 / 256);
      const pixel = axial.getContext("2d").getImageData(centre(r), centre(255 - a), 1, 1).data;
      check(axial.dataset.slice === String(s) && pixel.join() === "120,240,90,255", "Wrong axial ribbon pixel");
      const value = picked;
      picked = undefined;
      return value;
    },
    annotate({ part, index, xyz, offset }) {
      const detach = model.shape(part).annotate(index, marker);
      scene.updateMatrixWorld(true);
      // Project the reference vertex independently, including visual separation.
      const x = Math.floor(256 + 2 * xyz[0]) + offset, y = Math.floor(256 - 2 * xyz[1]);
      const selected = model.pick(hits(x, y));
      check(selected?.annotation && selected.index === index && selected.part === part, "Marker lost its anchor");
      if (renderer) {
        renderer.render(scene, camera);
        checkPixel(x, y, [0, 0, 255, 255]);
      }
      detach();
      check(!marker.parent, "Marker still attached");
    },
    dispose() {
      canvas.removeEventListener("pointerdown", select);
      model.dispose();
      marker.geometry.dispose();
      marker.material.dispose();
      viewer.dispose();
      check(!host.childElementCount && !model.object.parent && (!renderer || !renderer.info.memory.geometries),
        "Viewer or cortical geometry still mounted");
      renderer?.dispose();
      renderer?.forceContextLoss();
      canvas.remove();
      host.remove();
      input.remove();
    }
  };
}

async function verify(engine, url) {
  const browser = await launchGraphicsBrowser(engine);
  try {
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 900, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const deps = new Map([
      ...["three.module.js", "three.core.js"].map(file => [file, "../node_modules/three/build/"]),
      ...["freesurferbin.worker.js", "freesurferbin.intensity.worker.js"].map(file =>
        [file, "../../src/brainbrowser/workers/"])
    ].map(([file, path]) => [url + "deps/" + file, fileURLToPath(new URL(path + file, import.meta.url))]));
    await page.context().route("**/*", route => {
      const request = route.request();
      if (request.method() !== "GET" || !request.url().startsWith(url)) {
        errors.push("Unexpected request");
        return route.abort();
      }
      const path = deps.get(request.url());
      return path ? route.fulfill({ path, contentType: "text/javascript" }) : route.continue();
    });
    await page.goto(url + "test-host/");
    await page.evaluate(() => {
      const input = document.body.appendChild(document.createElement("input"));
      input.type = "file";
      input.multiple = true;
      input.hidden = true;
    });
    await page.setInputFiles("input", files);
    const counts = ({ vertices, faces }) => ({ vertices, faces });
    const view = await page.evaluateHandle(mount, {
      lh: counts(ref.lh), rh: counts(ref.rh), requireWebGL: process.env.BB_REQUIRE_WEBGL2 === "1"
    });
    try {
      const canvas = page.locator("body > canvas");
      for (const shifted of [false, true]) {
        await view.evaluate((host, args) => host.display(args), { controls: rays, shifted });
        for (const control of rays) {
          const { x, y, side, face, depth, vertex, scalar, xyz, world, centre, label, value, reverse, distance } = control;
          const part = side === "lh" ? "left" : "right";
          const offset = shifted ? (part === "left" ? -16 : 16) : 0;
          await canvas.click({ position: { x: x + offset, y } });
          const result = await view.evaluate((host, grid) => host.result(grid), control.rasVoxel);
          assert.deepEqual(result.hit, { part, index: vertex, scalar, point: xyz, annotation: false });
          const record = JSON.parse(result.finding);
          const saved = reviews[side].verifyFinding(record);
          assert.equal(saved.vertex, vertex);
          assert.equal(saved.scalar, scalar);
          assert.equal(saved.volume.value, value);
          assert.deepEqual(saved.volume.state.storedVoxel, centre);
          assert.ok(world.every((v, i) => Math.abs(saved.vertexWorldMM[i] - v) < 1e-8));
          const fromVolume = reviews[side].captureFinding({ position: { space: "storedVoxel", xyz: centre } });
          assert.equal(fromVolume.vertex, reverse);
          assert.throws(() => reviews[side === "lh" ? "rh" : "lh"].verifyFinding(record), /revision/);
          assert.equal(result.face, face);
          assert.ok(Math.abs(result.depth - depth) < 1e-8);
          assert.ok(world.every((v, i) => Math.abs(v - result.world[i]) < 1e-8));
          assert.deepEqual(result.centre, centre);
          assert.equal(result.label, label);
          assert.equal(result.value, value);
          assert.equal(result.reverse, reverse);
          assert.ok(Math.abs(result.distance - distance) < 1e-8);
          await view.evaluate((host, hit) => host.annotate(hit), { part, index: vertex, xyz, offset });
        }
      }
      console.log(engine, browser.version(), "verified 12 cortical picks, annotations, headless finding replays and reverse probes",
        await view.evaluate(host => host.rendered) ? "with WebGL2 thickness pixels" : "with CPU raycasts only");
    } finally {
      await view.evaluate(host => host.dispose());
      await view.dispose();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

const { server, url } = await serveReview();
try {
  for (const engine of engines) await verify(engine, url);
} finally {
  server.closeAllConnections();
  server.close();
}
