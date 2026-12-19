// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

// Serve only these checked-in resources to an otherwise blank loopback page.
export async function verifyMesh(page) {
  const scripts = [
    "brainbrowser", "core/tree-store", "lib/config", "lib/utils", "lib/events", "lib/loader",
    "lib/color-map", "surface-viewer", "surface-viewer/lib/three", "surface-viewer/lib/parse-intensity-data",
    ...["annotations", "color", "loading", "rendering", "views"].map(name => "surface-viewer/modules/" + name)
  ].map(name => name + ".js");
  const files = new Set([...scripts, "workers/freesurferasc.worker.js",
    "workers/gifti.worker.js", "workers/gifti-reader.js",
    "workers/freesurferasc.intensity.worker.js", "workers/deindex.worker.js", "workers/wireframe.worker.js"]);
  const route = "**/mesh-test/**";
  await page.route(route, async handler => {
    const name = new URL(handler.request().url()).pathname.slice("/mesh-test/".length);
    if (name === "held.worker.js") {
      // Acknowledge startup out of band. Leave the viewer's own job pending.
      return handler.fulfill({ contentType: "text/javascript",
        body: "onmessage = ({ data: port }) => port.postMessage('started');" });
    }
    if (files.has(name)) {
      const path = fileURLToPath(new URL("../src/brainbrowser/" + name, import.meta.url));
      return handler.fulfill({ path, contentType: "text/javascript" });
    }
    if (name === "freesurfer-surface.asc" || name === "freesurfer-thickness.asc") {
      const data = await readFile(new URL("../examples/models/" + name + ".gz", import.meta.url));
      return handler.fulfill({ body: gunzipSync(data), contentType: "text/plain" });
    }
    if (name === "patch.asc") {
      return handler.fulfill({ contentType: "text/plain", body:
        "#!ascii\n4 2\n-40 -40 0 0\n40 -40 0 0\n0 0 0 0\n-40 40 0 0\n0 1 2 0\n2 3 0 0\n" });
    }
    if (name === "values.asc") {
      return handler.fulfill({ contentType: "text/plain", body:
        "0 -40 -40 0 1\n1 40 -40 0 2\n2 0 0 0 3\n3 -40 40 0 4\n" });
    }
    return handler.fulfill({ status: 404 });
  });
  const path = worker => new URL(worker.url(), page.url()).pathname;
  const seen = new Set();
  const observe = worker => seen.add(path(worker));
  page.on("worker", observe);
  try {
    for (const file of scripts) await page.addScriptTag({ url: "/mesh-test/" + file });
    const result = await page.evaluate(async () => {
      const { createSurfaceLink, createNiftiGeometry } = await import("/geometry/index.mjs");
      const check = (valid, message) => { if (!valid) throw new Error(message); };
      const { SurfaceViewer } = BrainBrowser;
      const host = document.body.appendChild(document.createElement("div"));
      host.style.width = host.style.height = "256px";
      BrainBrowser.config.set("worker_dir", "/mesh-test/workers");
      const indexedAtStart = BrainBrowser.WEBGL_UINT_INDEX_ENABLED;
      const originalRenderer = SurfaceViewer.THREE.WebGLRenderer;
      const gpu = BrainBrowser.WEBGL_ENABLED && indexedAtStart;
      // Exercise the real parser, scene, matrix and raycaster on machines
      // without WebGL1. Only the rasterization step needs a context.
      if (!gpu) SurfaceViewer.THREE.WebGLRenderer = function() {
        this.domElement = document.createElement("canvas");
        this.setClearColor = this.setSize = () => {};
        this.render = (scene, camera) => {
          scene.updateMatrixWorld();
          camera.updateMatrixWorld();
        };
      };
      const viewer = SurfaceViewer.start(host, () => {}, { inline_workers: false });
      function wait(start) {
        return new Promise((resolve, reject) => {
          const stop = viewer.addEventListener("error", event => finish(new Error(event.message)));
          const timer = setTimeout(() => finish(new Error("Timed out loading surface data")), 20000);
          function finish(error) {
            clearTimeout(timer);
            stop();
            if (error) reject(error); else resolve();
          }
          start(() => finish());
        });
      }
      function draw(ready = () => true) {
        return wait(complete => {
          const stop = viewer.addEventListener("draw", () => {
            if (ready()) { stop(); complete(); }
          });
          viewer.updated = true;
        });
      }
      async function checkLabels(mesh, wire, fallback) {
        const sparse = new Map([[0, [0,0,1,1]], [7, [1,0,0,0.5]], [42, [0,1,0,1]]]);
        const signed = new Map([[-2147483648, [1,1,0,1]], [-1, [0,1,1,1]], [2147483647, [1,0,1,1]]]);
        // Unused palette endpoints and constant labels must not rescale IDs.
        for (const [table, keys] of [
          [sparse, [7,42,7,7]], [sparse, [0,7,7,0]], [sparse, [7,7,7,7]],
          [sparse, [7,8,99,42]], [signed, [-2147483648,-1,2147483647,-1]]
        ]) {
          const labels = Array.from(table, ([key, [r,g,b,a]]) =>
            `<Label Key="${key}" Red="${r}" Green="${g}" Blue="${b}" Alpha="${a}">${key}</Label>`).join("");
          const xml = `<GIFTI Version="1.0" NumberOfDataArrays="1"><LabelTable>${labels}</LabelTable>
            <DataArray Intent="NIFTI_INTENT_LABEL" DataType="NIFTI_TYPE_INT32" Dimensionality="1"
              Dim0="4" Encoding="ASCII"><Data>${keys.join(" ")}</Data></DataArray></GIFTI>`;
          const files = [new File([xml], "patch.label.gii")];
          await wait(complete => viewer.loadIntensityDataFromFile({ files }, { format: "gifti", complete }));
          const layer = viewer.model_data.getDefaultIntensityData("patch.asc");
          check(layer.values.join() === keys.join(), "GIFTI vertex labels " + keys);
          for (const key of new Set(keys)) {
            const swatch = viewer.color_map.colorFromValue(key, { min: layer.range_min, max: layer.range_max });
            check(swatch.join() === (table.get(key) ?? [0,0,0,0]).join(), "GIFTI swatch for " + key);
          }
          function colors(name, attrs, vertices) {
            vertices.forEach((vertex, i) => {
              const offset = 4 * (attrs.index?.array[i] ?? i);
              const rgba = attrs.color.array.subarray(offset, offset + 4);
              const expected = table.get(keys[vertex]) ?? fallback;
              check(rgba.join() === expected.join(), "GIFTI " + name + " vertex " + vertex + " for " + keys);
            });
          }
          colors("mesh", mesh, [0,1,2,2,3,0]);
          colors("wire", wire, [0,1,1,2,2,0,2,3,3,0,0,2]);
        }
      }
      // Explicit test registration into a synthetic scalar volume, unrelated
      // to the actual scan that generated this cortical surface.
      const image = createNiftiGeometry({
        type: "nifti", data: Uint16Array.from({ length: 420 }, (_, n) =>
          1000 * Math.floor(n / 210) + 100 * (Math.floor(n / 42) % 5) + 10 * (Math.floor(n / 6) % 7) + n % 6),
        header: { time: { space_length: 2 }, nifti: {
          dimensions: [6, 7, 5], xyztUnits: 2, qform: { code: 0, qfac: 1 },
          sform: { code: 1, matrix: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]] }
        } }
      });
      viewer.render();
      try {
        for (const indexed of [true, false]) {
          BrainBrowser.WEBGL_UINT_INDEX_ENABLED = indexed;
          await wait(complete => viewer.loadModelFromURL("/mesh-test/freesurfer-surface.asc", {
            format: "freesurferasc", recenter: true, complete
          }));
          const model = viewer.model_data.get();
          const shape = viewer.model.children[0];
          check(model.vertices.length === 137720 * 3, "FreeSurfer vertex count");
          check(model.shapes[0].indices.length === 275436 * 3, "FreeSurfer triangle count");
          check(!!shape.geometry.attributes.index === indexed, "Storage path");

          // For the default camera at (0,0,500), 30° vertical FOV, the ray
          // through (100,128) reaches triangle 189115 at z=64.163816 mm.
          // Barycentric weights from projection of its raw XYZ coordinates
          // are (0.323,0.583,0.094). Its closest original vertex is 95343.
          const ids = model.shapes[0].indices.slice(189115 * 3, 189115 * 3 + 3);
          check(ids.join() === "94347,95343,94348", "Original vertex order");
          const rendered = indexed ? 95343 : 189115 * 3 + 1;
          viewer.color_map = {
            mapColors(values) {
              const colors = new Float32Array(values.length * 4);
              for (let i = 0; i < values.length; i++) {
                colors[i * 4] = values[i] / 8;
                colors[i * 4 + 3] = 1;
              }
              return colors;
            }
          };
          await wait(complete => viewer.loadIntensityDataFromURL("/mesh-test/freesurfer-thickness.asc", {
            format: "freesurferasc", complete
          }));
          await draw();
          const values = model.intensity_data[0].values;
          check(Math.abs(values[95343] - 3.17731) < 1e-6, "Independent thickness value");
          check(shape.geometry.attributes.color.array[4 * rendered] === values[95343] / 8, "Scalar overlay order");
          const hit = viewer.pick(100, 128);
          check(hit?.index === 95343, "Original ray pick, indexed=" + indexed + ", got " + hit?.index);
          check(viewer.pick(106, 132)?.index === 91645 && viewer.pick(94, 112)?.index === 109534, "Additional rays");
          const byID = viewer.pickByVertex(95343, { model_name: model.name });
          check(byID?.object === shape && byID.point.equals(hit.point), "Exact ID and ray pick agree");
          check(viewer.pickByVertex(95343)?.object === shape, "Implicit first model");
          check(viewer.pickByVertex(137720) === null, "Outside mesh");
          const link = createSurfaceLink({ vertices: model.vertices, values }, image, {
            registration: { surfaceToWorld: [[1, 0, 0, 28], [0, 1, 0, 3], [0, 0, 1, -63]] },
            maxDistanceMM: 1
          });
          const selected = link.probeVertex(hit.index, 1);
          check(selected.linked && selected.value === 1132 && selected.scalar === values[95343], "Voxel probe");
          const reverse = link.probeVolume({ space: "worldMM", xyz: selected.worldMM }, 1);
          check(reverse.vertex === hit.index && reverse.value === 1132, "Reverse registered pick");
          viewer.setTransparency(0.2);
          check(viewer.pick(100, 128) === null && viewer.pick(100, 128, 10)?.index === 95343, "Opacity threshold");
          shape.userData.pick_ignore = true;
          check(viewer.pick(100, 128, 10) === null, "Explicit ignore survives opacity changes");
          viewer.clearScreen();

          // Two triangles share vertices 0 and 2. Flip the global capability
          // after import. Each live object must remember its own storage order.
          await wait(complete => viewer.loadModelFromURL("/mesh-test/patch.asc", {
            format: "freesurferasc", complete
          }));
          const patch = viewer.model.children[0];
          const fallback = patch.geometry.attributes.color.array.slice(0, 4);
          BrainBrowser.WEBGL_UINT_INDEX_ENABLED = !indexed;
          viewer.setWireframe(true, { keep_surface: true });
          await draw(() => !!patch.getObjectByName("__WIREFRAME__"));
          const lines = patch.getObjectByName("__WIREFRAME__").geometry.attributes;
          await wait(complete => viewer.loadIntensityDataFromURL("/mesh-test/values.asc", {
            format: "freesurferasc", complete
          }));
          const actual = Array.from({ length: 12 }, (_, i) => lines.color.array[4 * (lines.index?.array[i] ?? i)] * 8);
          check(actual.join() === "1,2,2,3,3,1,3,4,4,1,1,3", "Both endpoints of each edge follow vertex colors");
          await checkLabels(patch.geometry.attributes, lines, fallback);
          viewer.annotations.add(2, { note: "centre" });
          await draw();
          const marker = viewer.pick(128, 128);
          check(marker?.index === 2 && marker.object.userData.annotation_info?.vertex === 2, "Annotation anchor");
          viewer.annotations.add(2, { note: "revised" }, { model_name: "patch.asc" });
          await draw();
          const revised = viewer.pick(128, 128);
          check(revised?.index === 2 && revised.object !== marker.object &&
            revised.object.userData.annotation_info?.data.note === "revised", "Only the revised note is pickable");
          viewer.annotations.reset();
          await draw();
          check(viewer.model.children.length === 1 && viewer.model.children[0] === patch &&
            !viewer.pick(128, 128)?.object.userData.annotation_info, "Reset leaves only the original surface");
          viewer.annotations.add(2, { note: "after reset" });
          viewer.clearScreen();
          check(!viewer.annotations.get(2, { model_name: "patch.asc" }), "Annotation released");
          check(viewer.pick(128, 128) === null, "No hits in cleared scene");
        }
        const canvas = host.querySelector("canvas");
        const gl = gpu && canvas.getContext("webgl");
        const canLose = gl && gl.getExtension("WEBGL_lose_context");
        if (gpu) check(gl && !gl.isContextLost(), "Live WebGL canvas before disposal");
        const { port1, port2 } = new MessageChannel();
        let released = 0;
        viewer.worker_urls.held = "/mesh-test/held.worker.js";
        try {
          await wait(complete => {
            port1.onmessage = complete;
            viewer.runWorker("held", port2, complete, { transfer: [port2], release: () => released++ });
          });
        } finally {
          port1.close();
        }
        check(released === 0, "Worker still running before disposal");
        viewer.dispose();
        check(released === 1 && !canvas.isConnected && !Object.keys(viewer.worker_urls).length,
          "Disposal cancels the worker and clears the canvas and URLs");
        if (canLose) check(gl.isContextLost(), "WebGL context released");
        return gpu ? "WebGL scene" : "CPU scene";
      } finally {
        viewer.dispose();
        BrainBrowser.WEBGL_UINT_INDEX_ENABLED = indexedAtStart;
        SurfaceViewer.THREE.WebGLRenderer = originalRenderer;
        host.remove();
      }
    });
    const active = () => page.workers().filter(worker => path(worker).startsWith("/mesh-test/"));
    await Promise.all(active().map(worker => once(worker, "close", { signal: AbortSignal.timeout(5000) })));
    assert.ok(seen.has("/mesh-test/held.worker.js"), "Browser observed the held worker");
    assert.equal(active().length, 0, "No live surface workers after disposal");
    console.log("FreeSurfer picks, thickness, registration, GIFTI labels and disposal passed indexed and expanded on the " + result);
  } finally {
    page.off("worker", observe);
    await page.unroute(route);
  }
}
