// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

export async function verifyModernSurface(page) {
  const route = "**/surface-test/**";
  const files = new Map([
    ...["three.module.js", "three.core.js"].map(file => [file, "./node_modules/three/build/" + file]),
    ...["freesurferasc.worker.js", "freesurferasc.intensity.worker.js"].map(file =>
      [file, "../src/brainbrowser/workers/" + file])
  ]);
  await page.route(route, async handler => {
    const name = new URL(handler.request().url()).pathname.slice("/surface-test/".length);
    const js = "text/javascript";
    if (files.has(name)) {
      const path = fileURLToPath(new URL(files.get(name), import.meta.url));
      return handler.fulfill({ path, contentType: js });
    }
    if (name === "freesurfer-surface.asc" || name === "freesurfer-thickness.asc") {
      const data = await readFile(new URL("../examples/models/" + name + ".gz", import.meta.url));
      return handler.fulfill({ body: gunzipSync(data), contentType: "text/plain" });
    }
    if (name === "classic.mjs") {
      const source = new URL("../src/brainbrowser/surface-viewer/lib/three.js", import.meta.url);
      return handler.fulfill({ contentType: js, body: "const BrainBrowser = {SurfaceViewer: {}};\n" +
        await readFile(source, "utf8") + "\nexport default BrainBrowser.SurfaceViewer.THREE;" });
    }
    return handler.fulfill({ status: 404 });
  });
  try {
    const result = await page.evaluate(async () => {
      const { createSurface } = await import("/viewer/surface.mjs");
      const THREE = await import("/surface-test/three.module.js");
      const classic = window.BrainBrowser?.SurfaceViewer?.THREE ?? (await import("/surface-test/classic.mjs")).default;
      const check = (ok, label) => { if (!ok) throw new Error(label); };
      check(THREE.REVISION === "187" && classic.REVISION === "69", "Independent Three.js engines");
      async function parse(file, worker) {
        const data = await (await fetch("/surface-test/freesurfer-" + file + ".asc")).text();
        const parser = new Worker("/surface-test/" + worker + ".worker.js");
        try {
          return await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error("FreeSurfer worker timeout")), 20000);
            parser.onmessage = e => { clearTimeout(timeout); resolve(e.data); };
            parser.onerror = e => { clearTimeout(timeout); reject(new Error(e.message)); };
            parser.postMessage({ data });
          });
        } finally {
          parser.terminate();
        }
      }
      const scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, Math.PI));
      const camera = new THREE.PerspectiveCamera(30, 1, 1, 1000);
      camera.position.z = 500;
      camera.updateMatrixWorld();
      const ray = new THREE.Raycaster();
      function hits(surface, x, y) {
        scene.updateMatrixWorld(true);
        ray.setFromCamera({ x: x / 128 - 1, y: 1 - y / 128 }, camera);
        return ray.intersectObject(surface.object);
      }
      const context = document.createElement("canvas").getContext("webgl2");
      const renderer = context && new THREE.WebGLRenderer({ canvas: context.canvas, context });
      if (renderer) {
        renderer.setSize(256, 256);
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      }

      try {
        // Feed the very same worker buffers to r69 and the modern adapter.
        const { vertices, shapes } = await parse("surface", "freesurferasc");
        const { values } = await parse("thickness", "freesurferasc.intensity");
        const indices = shapes[0].indices;
        const surface = createSurface(THREE, { vertices, indices });
        const geometry = new classic.BufferGeometry();
        geometry.addAttribute("position", new classic.BufferAttribute(vertices, 3));
        geometry.addAttribute("index", new classic.BufferAttribute(indices, 1));
        const original = new classic.Mesh(geometry, new classic.MeshPhongMaterial());
        scene.add(surface.object);
        surface.setScalars(values, v => [Math.min(1, Math.max(0, v / 8)), 0, 0]);
        renderer?.render(scene, camera);
        check(surface.object.geometry.index.array === indices &&
          surface.object.geometry.attributes.position.array === vertices, "Borrow original worker arrays");
        // Independent landmark IDs from the classic scene checks.
        for (const [x, y, id] of [[100, 128, 95343], [106, 132, 91645], [94, 112, 109534]]) {
          const list = hits(surface, x, y);
          const hit = surface.pick(list);
          const dir = ray.ray.direction;
          const old = new classic.Raycaster(new classic.Vector3(0, 0, 500),
            new classic.Vector3(dir.x, dir.y, dir.z)).intersectObject(original)[0];
          check(hit?.index === id && hit.scalar === values[id], "Vertex and thickness " + id);
          check(["a", "b", "c"].every(k => old.face[k] === list[0].face[k]) &&
            Math.abs(old.distance - list[0].distance) < 1e-4, "Classic triangle and depth " + id);
        }
        check(Math.abs(surface.vertex(95343).scalar - 3.17731) < 1e-6 &&
          surface.object.geometry.attributes.color.getX(95343) === values[95343] / 8, "Thickness map");
        original.material.dispose();
        geometry.dispose();
        surface.dispose();
        check(!renderer || renderer.info.memory.geometries === 0, "Released cortical geometry");

        // Same two-triangle patch as verify-mesh.mjs, now with 16-bit indices.
        const patch = { vertices: new Float32Array([-40,-40,0, 40,-40,0, 0,0,0, -40,40,0]),
          indices: new Uint16Array([0,1,2, 2,3,0]) };
        function rejects(fn) {
          try { fn(); } catch (error) { return error instanceof RangeError; }
          return false;
        }
        check(rejects(() => createSurface(THREE, { ...patch, indices: new Uint16Array([0,1,4]) })),
          "Invalid triangle");
        const front = createSurface(THREE, patch), back = createSurface(THREE, patch);
        const object = front.object;
        const wire = object.children[0];
        let releases = 0;
        for (const owned of [object.geometry, object.material, wire.material]) {
          owned.addEventListener("dispose", () => releases++);
        }
        scene.add(object, back.object);
        back.object.position.z = -20;
        const data = [1,2,3,4];
        front.setScalars(data, v => [v / 8, 0, 0]);
        front.setWireframe(true, true);
        check(wire.visible && wire.material.wireframe && wire.geometry === object.geometry &&
          wire.geometry.attributes.color.getX(2) === 3 / 8, "Shared indexed colours");
        front.setScalars(data, () => [1, 0, 0]);
        back.setScalars(data, () => [0, 0, 1]);
        check(rejects(() => front.setScalars(data, () => [0, 2, 0])) &&
          wire.geometry.attributes.color.getX(2) === 1, "Invalid colours leave existing map intact");
        front.setWireframe(false);
        front.setOpacity(0.2);
        const list = hits(front, 97, 159);
        check(front.pick(list) === null && front.pick(list, 0.1)?.index === 0, "Opacity threshold");
        if (renderer) {
          front.setOpacity(0.5);
          back.setOpacity(0.5);
          renderer.render(scene, camera);
          const rgba = new Uint8Array(4);
          context.readPixels(120, 100, 1, 1, context.RGBA, context.UNSIGNED_BYTE, rgba);
          check(Math.abs(rgba[0] - 128) <= 2 && Math.abs(rgba[2] - 64) <= 2, "Transparent order " + rgba);
          front.setScalars(data, () => [0, 1, 0]);
          renderer.render(scene, camera);
          context.readPixels(120, 100, 1, 1, context.RGBA, context.UNSIGNED_BYTE, rgba);
          check(rgba[0] === 0 && Math.abs(rgba[1] - 128) <= 2, "Updated colours reach GPU " + rgba);
          back.object.visible = false;
          front.setWireframe(true);
          renderer.render(scene, camera);
          check(renderer.info.render.lines === 6 && renderer.info.render.triangles === 0, "Wireframe edges");
        }
        back.dispose();
        front.setWireframe(false);
        front.setOpacity(1);
        object.rotation.z = Math.PI / 2;
        object.position.x = 15;
        object.scale.set(1.5, 1, 1);
        const selected = front.pick(hits(front, 175, 174));
        check(selected?.index === 0 && selected.point.join() === "-40,-40,0", "Local vertex after transform");
        scene.visible = false;
        check(front.pick(hits(front, 175, 174)) === null, "Hidden hierarchy");
        scene.visible = true;
        const marker = new THREE.Mesh(new THREE.SphereGeometry(3), new THREE.MeshBasicMaterial());
        const detach = front.annotate(2, marker);
        const anchor = front.pick(hits(front, 142, 128));
        check(anchor?.index === 2 && anchor.annotation, "Marker pick follows transformed surface");
        detach();
        front.annotate(0, marker);
        detach();
        check(marker.parent === object && marker.position.x === -40, "Reused marker");
        front.dispose();
        front.dispose();
        check(releases === 3 && !marker.parent && !object.parent, "Owned geometry and materials disposed once");
        marker.geometry.dispose();
        marker.material.dispose();
        check(!renderer || renderer.info.memory.geometries === 0, "Released patch geometry");
        return renderer ? "WebGL2 and CPU" : "CPU only (WebGL2 unavailable)";
      } finally {
        renderer?.dispose();
        renderer?.forceContextLoss();
      }
    });
    console.log("Three.js r187 matched r69 picks, scalars and annotation anchors on " + result);
  } finally {
    await page.unroute(route);
  }
}
