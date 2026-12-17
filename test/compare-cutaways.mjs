// SPDX-License-Identifier: AGPL-3.0-or-later
// Opt-in control. See docs/guides/cutaway.md for inputs and comparison limits.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import playwright from "playwright";
import niftiFixture from "./nifti1-fixture.js";

const reference = readFileSync(process.argv[2]);
assert.equal(createHash("sha256").update(reference).digest("hex"),
  "d6c2be4feb1ad53b2ac76b4196da8d8fd2263b662b511c55ca0fd127eb6a6532",
  "Expected @niivue/niivue 0.69.0 dist/index.js");
const grids = [
  [[1, 0, 0, 10], [0, 2, 0, 20], [0, 0, 3, 30]],
  [[0, -1, 0, 10], [0, 0, 2, 20], [3, 0, 0, 30]],
  [[0, -1, 0.75, 10], [1, 0, 0, 20], [0, 0, 1, 30]]
];

async function compare(bytes) {
  const { Niivue, NVImage, SLICE_TYPE } = await import("/reference.js");
  const { createVolumeView, faceOctant } = await import("/viewer/volume3d.mjs");
  const { decodeNifti } = await import("/geometry/index.mjs");
  const check = (ok, reason) => { if (!ok) throw new Error(reason); };
  const canvas = document.body.appendChild(document.createElement("canvas"));
  const nv = new Niivue({ sliceType: SLICE_TYPE.RENDER, isClipPlanesCutaway: true, clipPlaneColor: [0, 0, 0, 0] });
  await nv.attachToCanvas(canvas);
  const control = await NVImage.loadFromUrl({ url: Uint8Array.from(bytes).buffer, name: "control.nii" });
  nv.addVolume(control);
  const image = decodeNifti(Uint8Array.from(bytes));
  const host = document.body.appendChild(document.createElement("div"));
  host.style.width = host.style.height = "101px";
  const view = createVolumeView(host, () => {});
  const gl = host.querySelector("canvas").getContext("webgl2");
  const read = (g, p, key) => g.getUniform(p, g.getUniformLocation(p, key));
  const signs = [-1, 1];
  const [nx, ny, nz] = image.dimensions;
  // Use the reference's signed axis permutation independently of BrainBrowser.
  const ras = xyz => control.permRAS.map(axis => axis < 0 ?
    image.dimensions[-axis - 1] - 1 - xyz[-axis - 1] : xyz[axis - 1]);
  let points = 0, cameras = 0, removed = 0, maxError = 0;
  for (const xyz of [[2, 3, 4], [1, 5, 2]]) {
    nv.scene.crosshairPos = nv.vox2frac(ras(xyz));
    for (const x of signs) for (const y of signs) for (const z of signs) {
      const corner = [x, y, z];
      // Public depth and angle controls used by the reference embedding.
      const angles = [[x > 0 ? 270 : 90, 0], [y > 0 ? 0 : 180, 0], [0, -90 * z]];
      nv.setClipPlanes(angles.map((pair, i) => [corner[i] * (0.5 - nv.scene.crosshairPos[i]), ...pair]));
      nv.setRenderAzimuthElevation(180 + Math.atan2(x, y) * 180 / Math.PI, z * 35);
      const uniform = name => read(nv.gl, nv.renderShader.program, name);
      const planes = angles.map((_, i) => uniform("clipPlanes[" + i + "]"));
      const ray = uniform("rayDir");
      const camera = { ...faceOctant(corner), pitch: z * 35 };
      view.draw(image, { space: "storedVoxel", xyz }, 0,
        { camera, window: [0, 1000], cutaway: corner, cutawaySpace: "rasVoxel" });
      const actual = name => read(gl, gl.getParameter(gl.CURRENT_PROGRAM), name);
      check(uniform("isClipCutaway") && actual("nativeCuts"), "Missing cutaway uniforms");
      const center = actual("crosshair"), signsIJK = actual("corner");
      const world = [0, 1, 2].map(i => ray.reduce((v, d, j) => v + d * control.obliqueRAS[4 * j + i], 0));
      const unit = world.map(v => v / Math.hypot(...world));
      maxError = Math.max(maxError, ...actual("direction").map((v, i) => Math.abs(v - unit[i])));
      check(maxError < 1e-5, "Camera directions disagree");
      cameras++;
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        if (i === xyz[0] || j === xyz[1] || k === xyz[2]) continue; // Exclude boundary policy.
        const p = [i, j, k], f = nv.vox2frac(ras(p));
        const expected = planes.every(n => f.reduce((v, a, r) => v + n[r] * (a - 0.5), n[3]) > 0);
        const clipped = p.every((v, r) => signsIJK[r] * (v - (image.dimensions[r] - 1) / 2 - center[r]) > 0);
        check(clipped === expected, "Plane mismatch at stored voxel " + p);
        points++;
        removed += Number(clipped);
      }
    }
  }
  view.dispose();
  check(points > 0 && removed * 8 === points, "Every point belongs to one octant");
  return { permutation: control.permRAS, points, removed, cameras, maxError };
}

const engine = process.env.BROWSER_ENGINE ?? "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const browser = await playwright[engine].launch();
try {
  for (const grid of grids) {
    const page = await browser.newPage({ viewport: { width: 240, height: 240 } });
    const origin = "https://cutaway.test";
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html><body>" });
      if (path !== "/reference.js" && !/^\/(viewer|geometry)\/[a-z0-9-]+\.mjs$/.test(path)) return route.abort();
      const body = path === "/reference.js" ? reference : readFileSync(new URL("../build" + path, import.meta.url));
      return route.fulfill({ contentType: "text/javascript", body });
    });
    await page.goto(origin);
    const spacing = [0, 1, 2].map(j => Math.hypot(...grid.map(row => row[j])));
    const bytes = niftiFixture([5, 7, 9], spacing, 1, grid, (i, j, k) => i + 10*j + 100*k);
    console.log(engine, browser.version(), await page.evaluate(compare, [...new Uint8Array(bytes)]));
    await page.close();
  }
} finally {
  await browser.close();
}
