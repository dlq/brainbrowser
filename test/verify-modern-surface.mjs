// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { verifySurfaceControls } from "./verify-surface-controls.mjs";

export async function verifyModernSurface(page) {
  const route = "**/surface-test/**";
  const files = new Map([
    ...["three.module.js", "three.core.js"].map(file => [file, "./node_modules/three/build/" + file]),
    ...["freesurferasc.worker.js", "freesurferasc.intensity.worker.js",
      "freesurferbin.worker.js", "freesurferbin.intensity.worker.js", "text.intensity.worker.js",
      "gifti.worker.js", "gifti-reader.js", "wavefrontobj.worker.js", "mniobj.worker.js", "json.worker.js",
      "deindex.worker.js", "wireframe.worker.js"].map(file =>
      [file, "../src/brainbrowser/workers/" + file])
  ]);
  await page.route(route, async handler => {
    const name = new URL(handler.request().url()).pathname.slice("/surface-test/".length);
    const js = "text/javascript";
    if (files.has(name)) {
      const path = fileURLToPath(new URL(files.get(name), import.meta.url));
      return handler.fulfill({ path, contentType: js });
    }
    // Resolve the add-ons' bare imports to the same pinned engine as the host.
    // Only this Playwright page serves Three.js and its effect dependencies.
    if (["controls/OrbitControls.js", "effects/AnaglyphEffect.js",
      "postprocessing/Pass.js", "utils/CameraUtils.js"].includes(name)) {
      const source = await readFile(new URL("./node_modules/three/examples/jsm/" + name, import.meta.url), "utf8");
      return handler.fulfill({ contentType: js, body: source.replace("from 'three'", "from '/surface-test/three.module.js'") });
    }
    if (["freesurfer-surface.asc", "freesurfer-thickness.asc",
      "freesurfer-binary-surface", "freesurfer-binary-thickness"].includes(name)) {
      const data = await readFile(new URL("../examples/models/" + name + ".gz", import.meta.url));
      const contentType = name.endsWith(".asc") ? "text/plain" : "application/octet-stream";
      return handler.fulfill({ body: gunzipSync(data), contentType });
    }
    if (name === "classic.mjs") {
      const source = new URL("../src/brainbrowser/surface-viewer/lib/three.js", import.meta.url);
      const views = new URL("../modules/views.js", source);
      return handler.fulfill({ contentType: js,
        body: "const BrainBrowser = {SurfaceViewer: {modules: {}}, utils: {isFunction: fn => typeof fn === 'function'}};\n" +
          await readFile(source, "utf8") + "\n" + await readFile(views, "utf8") +
          "\nexport default BrainBrowser.SurfaceViewer;" });
    }
    return handler.fulfill({ status: 404 });
  });
  try {
    async function exercise(mode) {
      const { createSurface, createLineSegments, createSurfaceModel } = await import("/viewer/surface.mjs");
      const THREE = await import("/surface-test/three.module.js");
      const { AnaglyphEffect } = await import("/surface-test/effects/AnaglyphEffect.js");
      const legacy = window.BrainBrowser?.SurfaceViewer ?? (await import("/surface-test/classic.mjs")).default;
      const classic = legacy.THREE;
      const check = (ok, label) => { if (!ok) throw new Error(label); };
      check(THREE.REVISION === "187" && classic.REVISION === "69", "Independent Three.js engines");
      async function parse(worker, data, options = {}) {
        const parser = new Worker("/surface-test/" + worker + ".worker.js");
        let timeout;
        try {
          return await new Promise((resolve, reject) => {
            const fail = message => reject(new Error(worker + ": " + message));
            timeout = setTimeout(() => fail("Worker timeout"), 20000);
            parser.onmessage = e => e.data.error ? fail(e.data.error_message) : resolve(e.data);
            parser.onerror = e => fail(e.message);
            const url = new URL("/surface-test/", location.href).href;
            parser.postMessage({ data, options, url }, data instanceof ArrayBuffer ? [data] : []);
          });
        } finally {
          clearTimeout(timeout);
          parser.terminate();
        }
      }
      async function freeSurfer(file, binary) {
        const name = binary ? "binary-" + file : file + ".asc";
        const data = await fetch("/surface-test/freesurfer-" + name);
        const worker = binary ? "freesurferbin" : "freesurferasc";
        return parse(worker + (file === "thickness" ? ".intensity" : ""),
          binary ? await data.arrayBuffer() : await data.text());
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
      const context = mode === "cpu" ? null : document.createElement("canvas").getContext("webgl2", { antialias: false });
      check(mode !== "required" || context, "Expected WebGL2 for surface pixels and stereo projections");
      const renderer = context && new THREE.WebGLRenderer({ canvas: context.canvas, context });
      if (renderer) {
        renderer.setSize(256, 256);
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      }

      // Feed the same worker buffers to r69 and the modern adapter.
      function compare(label, vertices, indices, values, landmarks, { normals, colors } = {}) {
        const surface = createSurface(THREE, { vertices, indices, normals, colors });
        const attributes = surface.object.geometry.attributes;
        if (normals) check(attributes.normal.array === normals, label + " borrows supplied normals");
        if (colors) check(attributes.color.getX(3) === colors[0] && attributes.color.getW(3) === 1,
          label + " expands constant RGBA");
        const geometry = new classic.BufferGeometry();
        geometry.addAttribute("position", new classic.BufferAttribute(vertices, 3));
        geometry.addAttribute("index", new classic.BufferAttribute(indices, 1));
        const original = new classic.Mesh(geometry, new classic.MeshPhongMaterial());
        scene.add(surface.object);
        surface.setScalars(values, v => [Math.min(1, Math.max(0, v / 8)), 0, 0]);
        if (renderer) {
          renderer.render(scene, camera);
          check(renderer.info.render.triangles === indices.length / 3 && context.getError() === context.NO_ERROR,
            label + " renders indexed triangles");
        }
        const gpu = surface.object.geometry.index.array;
        const borrowed = indices instanceof Int32Array ?
          gpu instanceof Uint32Array && gpu.buffer === indices.buffer &&
          gpu.byteOffset === indices.byteOffset && gpu.length === indices.length : gpu === indices;
        check(borrowed && surface.object.geometry.attributes.position.array === vertices, label + " borrows worker buffers");
        for (const [x, y, id, scalar] of landmarks) {
          const list = hits(surface, x, y);
          const hit = surface.pick(list);
          const dir = ray.ray.direction;
          const old = new classic.Raycaster(new classic.Vector3(0, 0, 500),
            new classic.Vector3(dir.x, dir.y, dir.z)).intersectObject(original)[0];
          check(hit?.index === id && hit.scalar === values[id], label + " vertex and scalar " + id);
          check(old && ["a", "b", "c"].every(k => old.face[k] === list[0].face[k]) &&
            Math.abs(old.distance - list[0].distance) < 1e-4, label + " classic triangle and depth " + id);
          if (scalar !== undefined) {
            check(Math.abs(surface.vertex(id).scalar - scalar) < 1e-6 &&
              surface.object.geometry.attributes.color.getX(id) === values[id] / 8, label + " scalar map " + id);
          }
        }
        original.material.dispose();
        geometry.dispose();
        surface.dispose();
        check(!renderer || renderer.info.memory.geometries === 0, label + " released geometry");
      }

      // verifyMesh installed the classic viewer earlier on this page. Exercise its
      // actual loader, worker, renderer and annotations on the same patch.
      async function classicPatch(patch) {
        const host = document.body.appendChild(document.createElement("div"));
        host.style.width = host.style.height = "256px";
        const directory = BrainBrowser.config.get("worker_dir");
        BrainBrowser.config.set("worker_dir", "/surface-test");
        let viewer, timer;
        try {
          viewer = legacy.start(host, () => {}, { inline_workers: false });
          viewer.render();
          const gl = host.querySelector("canvas").getContext("webgl");
          const failure = new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error("Classic patch timeout")), 20000);
            viewer.addEventListener("error", e => reject(Error(e.message)));
          });
          const wait = start => Promise.race([new Promise(start), failure]);
          function pixel() {
            viewer.canvasDataURL();
            const rgba = new Uint8Array(4);
            gl.readPixels(120, 100, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
            return rgba;
          }
          for (const [name, color] of [["front", [1,0,0,1]], ["back", [0,0,1,0.5]]]) {
            const text = JSON.stringify({ type: "polygon", vertices: [...patch.vertices], color,
              shapes: [{ name, indices: [...patch.indices] }] });
            const file = new File([text], name + ".json");
            await wait(complete => viewer.loadModelFromFile({ files: [file] }, { format: "json", complete }));
          }
          const [front, back] = viewer.model.children;
          back.position.z = -20;
          front.visible = false;
          viewer.setTransparency(1);
          check(back.geometry.attributes.color.array[3] === 0.5 && pixel()[2] >= 253,
            "Classic retains vertex alpha but renders the blue patch opaque");
          viewer.setTransparency(0.5);
          check(Math.abs(pixel()[2] - 128) <= 2, "Classic material opacity");
          front.visible = true;
          viewer.updated = true;
          const blend = pixel();
          viewer.setWireframe(true, { shape_name: "front", keep_surface: true });
          await wait(complete => {
            const stop = viewer.addEventListener("draw", () => {
              if (front.children.length) { stop(); complete(); }
            });
          });
          viewer.color_map = { mapColors: values => Float32Array.from([...values].flatMap(v => [0, v / 4, 0, 1])) };
          const file = new File(["4 4 4 4"], "green.txt");
          await wait(complete => viewer.loadIntensityDataFromFile({ files: [file] }, { format: "text", complete }));
          viewer.setWireframe(false);
          const updated = pixel();
          viewer.setWireframe(true, { shape_name: "front" });
          const wire = front.children[0];
          const attrs = wire.geometry.attributes;
          check(wire.material.visible && !front.material.visible && wire.material.opacity === 0.5 &&
            attrs.color.array[1] === 1, "Classic wire follows fill colour and opacity");
          const edges = (attrs.index?.array.length ?? attrs.position.array.length / 3) / 2;
          viewer.setWireframe(false);
          viewer.model.rotation.z = Math.PI / 2;
          viewer.model.position.x = 15;
          viewer.model.scale.set(1.5, 1, 1);
          viewer.annotations.add(2, {});
          const pick = viewer.pick(142, 128);
          check(pick?.object.userData.annotation_info, "Classic transformed marker pick");
          return { blend, updated, edges, anchor: pick.index, point: pick.point.toArray() };
        } finally {
          clearTimeout(timer);
          viewer?.dispose();
          host.remove();
          BrainBrowser.config.set("worker_dir", directory);
        }
      }

      function verifyReplacement(patch) {
        // A reusable host marker shares its assets with a permanent scene
        // object. Replacing a scan must not dispose or re-upload those assets.
        const texture = new THREE.DataTexture(new Uint8Array([0,255,0,255]), 1, 1);
        texture.needsUpdate = true;
        const material = new THREE.MeshBasicMaterial({ map: texture });
        const geometry = new THREE.PlaneGeometry(8, 8);
        const fixed = new THREE.Mesh(geometry, material);
        const marker = new THREE.Mesh(geometry, material);
        const assets = [geometry, material, texture];
        let disposed = 0;
        for (const asset of assets) asset.addEventListener("dispose", () => disposed++);
        scene.add(fixed);
        renderer?.render(scene, camera);
        const programs = renderer?.info.programs.length;
        const initial = patch.vertices.slice();
        let detach;
        for (let i = 0; i < 100; i++) {
          const surface = createSurface(THREE, patch);
          scene.add(surface.object);
          surface.setScalars([1,2,3,4], v => [v / 4, 0, 0]);
          surface.setWireframe(true, true);
          const next = surface.annotate(0, marker);
          detach?.();
          check(marker.parent === surface.object, "Stale annotation removed replacement");
          detach = next;
          renderer?.render(scene, camera);
          if (renderer) check(renderer.info.memory.geometries === 2, "Host and shared fill/wire geometry");
          if (i % 2) scene.add(marker);
          if (i === 0) {
            const failure = new Error("Host marker removed");
            const fail = () => { throw failure; };
            marker.addEventListener("removed", fail);
            let caught;
            try { surface.dispose(); } catch (error) { caught = error; }
            marker.removeEventListener("removed", fail);
            check(caught === failure, "Propagate marker listener failure after cleanup");
          }
          surface.dispose();
          check(marker.parent === (i % 2 ? scene : null), "Respect reparented marker");
          marker.removeFromParent();
          check(!surface.object.geometry.index && !surface.object.geometry.attributes.position,
            "Retained surface geometry still references scan");
          check(!disposed && patch.vertices.every((v, k) => v === initial[k]), "Shared host resources");
          if (renderer) {
            const { memory } = renderer.info;
            check(memory.geometries === 1 && memory.textures === 1 && renderer.info.programs.length === programs,
              "Leaked GPU resources after replacement " + i);
          }
        }
        // An 'added' listener can close a host panel synchronously.
        const closing = createSurface(THREE, patch);
        marker.addEventListener("added", closing.dispose);
        closing.annotate(0, marker);
        marker.removeEventListener("added", closing.dispose);
        check(!marker.parent, "Disposal during marker attachment");
        if (renderer) {
          renderer.render(scene, camera);
          const pixel = new Uint8Array(4);
          context.readPixels(128, 128, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
          check(pixel.join() === "0,255,0,255" && context.getError() === context.NO_ERROR, "Host texture lost");
        }
        fixed.removeFromParent();
        for (const asset of assets) asset.dispose();
        check(disposed === 3 && (!renderer || (!renderer.info.memory.geometries && !renderer.info.memory.textures)),
          "Host resource cleanup");
      }

      function verifyIndexedParts() {
        // File-order arrays shared by two opposing depth layers and a line.
        // Create the nearer red triangle first so a depth tie draws blue last.
        const vertices = new Float32Array([-40,-40,25, 40,-40,25, 0,40,25,
          -40,-40,-25, 40,-40,-25, 0,40,-25]);
        const colors = new Float32Array(6 * 4);
        for (let i = 0; i < 6; i++) colors.set(i < 3 ? [1,0,0,1] : [0,0,1,0.5], 4 * i);
        const near = createSurface(THREE, { vertices, colors, indices: new Uint16Array([0,1,2]) });
        const far = createSurface(THREE, { vertices, colors, indices: new Uint16Array([3,4,5]) });
        const edge = createLineSegments(THREE, { vertices, colors, indices: new Uint16Array([0,1]) });
        try {
          scene.add(near.object, far.object);
          near.setOpacity(0.5);
          if (renderer) {
            renderer.render(scene, camera);
            const rgba = new Uint8Array(4);
            context.readPixels(128, 128, 1, 1, context.RGBA, context.UNSIGNED_BYTE, rgba);
            check(Math.abs(rgba[0] - 128) <= 2 && Math.abs(rgba[2] - 64) <= 2,
              "Indexed transparent depth order " + rgba);
          }
          near.setOpacity(1);
          for (const obj of [near.object, near.object.children[0], edge.object]) {
            check(!obj.material.transparent && obj.material.depthWrite, "Ignore unused vertex alpha");
          }
          check(far.object.material.transparent && !far.object.material.depthWrite, "Retain indexed alpha");
          check(near.object.geometry.boundingSphere.center.z === 25 &&
            far.object.geometry.boundingSphere.center.z === -25 &&
            edge.object.geometry.boundingSphere.center.toArray().join() === "0,-40,25", "Indexed bounds");
          check(far.pick(hits(far, 128, 98))?.index === 5 && far.object.geometry.attributes.position.array === vertices,
            "Shared vertices retain source indices");
        } finally {
          near.dispose();
          far.dispose();
          edge.dispose();
        }
      }

      function verifyPresets(split) {
        // Overlapping front-facing triangles. Vertex 6 is deliberately unused.
        const vertices = new Float32Array([-46,-30,-4, 20,-30,6, -14,28,0,
          -20,-30,19, 46,-30,29, 14,28,23, 500,80,-100]);
        const original = vertices.slice();
        const left = { vertices, indices: new Uint16Array([0,1,2]) };
        const right = { vertices, indices: new Uint16Array([3,4,5]) };
        const input = split ? { left, right } : { whole: left };
        const model = createSurfaceModel(THREE, input);
        scene.add(model.object);
        check(model.center.join() === (split ? "0,-1,12.5" : "-13,-1,1"), "Indexed model bounds");
        const marker = new THREE.Mesh(new THREE.SphereGeometry(2), new THREE.MeshBasicMaterial());
        const first = model.shape(split ? "left" : "whole");
        check(!model.shape(split ? "whole" : "left") && !first.dispose, "Only owned parts exposed");
        let wrongPart = false;
        try { first.annotate(3, marker); } catch (error) { wrongPart = error instanceof RangeError; }
        check(wrongPart && !marker.parent && !first.vertex(3) && !first.vertex(2 ** 32) &&
          first.vertex(2)?.index === 2, "Only referenced vertices can anchor markers");
        first.annotate(2, marker);
        first.setScalars([10,11,12,13,14,15,16], () => [1, 0, 0]);
        if (split) {
          const second = model.shape("right");
          second.setScalars([20,21,22,23,24,25,26], () => [0, 0, 1]);
          const list = hits(model, 128, 138);
          const front = model.pick(list);
          check(front?.part === "right" && front.index === 3 && front.scalar === 23, "Nearest hemisphere");
          second.object.visible = false;
          check(model.pick(list)?.part === "left", "Ignore hidden hemisphere");
          second.object.visible = true;
          second.setOpacity(0.1);
          check(model.pick(list)?.index === 1 && model.pick(list, 0.05)?.index === 3, "Pick through hemisphere");
          first.setOpacity(0.5);
          second.setOpacity(0.5);
          if (renderer) {
            renderer.render(scene, camera);
            const rgba = new Uint8Array(4);
            context.readPixels(128, 117, 1, 1, context.RGBA, context.UNSIGNED_BYTE, rgba);
            check(Math.abs(rgba[0] - 64) <= 2 && Math.abs(rgba[2] - 128) <= 2, "Split depth order " + rgba);
          }
        }

        // Run the actual classic views module with r69 objects. Recreate the
        // recentered coordinates and baseline transforms from the loader.
        const reference = {
          model: new classic.Object3D(), model_data: { get: () => ({ split }) },
          resetView() {
            this.model.rotation.set(0, 0, 0);
            for (const child of this.model.children) {
              child.rotation.set(0, 0, 0);
              child.position.copy(child.userData.center);
            }
          }
        };
        for (const part of Object.keys(input)) {
          const child = new classic.Object3D();
          child.name = part;
          child.userData.center = new classic.Vector3(...(part === "right" ? [13,-1,24] : [-13,-1,1]));
          reference.model.add(child);
        }
        legacy.modules.views(reference);
        function compareView(label) {
          scene.updateMatrixWorld(true);
          reference.model.updateMatrixWorld(true);
          for (const part of Object.keys(input)) {
            const shape = model.shape(part);
            const child = reference.model.getObjectByName(part);
            check(shape.object.material.opacity === 1, "Opacity reset");
            for (const index of input[part].indices) {
              const point = new classic.Vector3().fromArray(original, 3 * index);
              point.sub(child.userData.center).applyMatrix4(child.matrixWorld);
              const actual = shape.object.localToWorld(new THREE.Vector3().fromArray(vertices, 3 * index));
              check(actual.distanceTo(point) < 1e-5, label + " transform " + part + " vertex " + index);
            }
          }
          const p = marker.getWorldPosition(new THREE.Vector3()).project(camera);
          const selected = model.pick(hits(model, (1 + p.x) * 128, (1 - p.y) * 128));
          check(selected?.annotation && selected.index === 2 && selected.scalar === 12 &&
            selected.point.join() === "-14,28,0", label + " transformed annotation");
        }
        for (const view of ["medial", "posterior", "inferior", "anterior", "lateral", "superior"]) {
          model.setView(view);
          reference.setView(view);
          compareView(view);
          if (split) {
            for (const amount of [7.5, -2.5]) {
              model.separateHalves(amount);
              reference.separateHalves(amount);
              compareView(view + " separated");
            }
          }
        }
        model.setView("inferior", model.center);
        const q = first.object.localToWorld(new THREE.Vector3(-14, 28, 0));
        check(q.distanceTo(new THREE.Vector3(2 * model.center[0] + 14, 28, 2 * model.center[2])) < 1e-5,
          "Off-origin rotation pivot");
        const invalid = [() => model.setView("other"), () => model.setView("lateral", [1,2,NaN]),
          () => model.separateHalves(split ? Infinity : 1), () => model.pick([], -1)];
        for (const call of invalid) {
          let rejected = false;
          try { call(); } catch (error) { rejected = error instanceof RangeError; }
          check(rejected, "Invalid model command");
        }
        check(first.object.localToWorld(new THREE.Vector3(-14, 28, 0)).distanceTo(q) === 0 &&
          vertices.every((value, i) => original[i] === value), "Stable transform and original buffers");
        model.dispose();
        model.dispose();
        check(!marker.parent && !first.object.parent && !model.object.parent && !model.object.children.length,
          "Model and owned meshes detached");
        for (const call of [() => model.shape("left"), () => first.vertex(1), () => model.setView("anterior")]) {
          let rejected = false;
          try { call(); } catch (error) { rejected = /disposed/.test(error.message); }
          check(rejected, "No access to disposed model or handles");
        }
        marker.geometry.dispose();
        marker.material.dispose();
        check(!renderer || renderer.info.memory.geometries === 0, "Model geometry released");
      }

      async function verifyHardEdge(points, values, rays) {
        const obj = points.map(point => "v " + point.join(" ")).join("\n") +
          "\nvn 0 0 1\nvn 1 0 0\nf 1//1 2//1 3//1\nf 1//2 3//2 4//2";
        const mesh = await parse("wavefrontobj", obj);
        const part = mesh.shapes[0];
        const colors = new Float32Array([1,0,0,1, 1,0,0,1, 1,0,0,1, 1,0,0,1]);
        const surface = createSurface(THREE, { vertices: mesh.vertices, normals: mesh.normals, colors, ...part });
        const { geometry, material } = surface.object;
        const attributes = geometry.attributes;
        check(!geometry.index && attributes.position.count === 6 &&
          attributes.normal.array === part.cornerNormals, "Render distinct Wavefront corner normals");
        const lit = new THREE.Scene();
        const light = new THREE.DirectionalLight(0xffffff, Math.PI);
        light.position.set(3, 0, 4);
        material.specular.setHex(0);
        lit.add(light, surface.object);
        function verify(updated) {
          lit.updateMatrixWorld(true);
          renderer?.render(lit, camera);
          for (const [x, y, id, scalar] of rays) {
            const result = surface.pick(hits(surface, x, y));
            check(result?.index === id && result.point.join() === points[id].join() &&
              result.scalar === (updated ? scalar : null), "Original ID and value across a Wavefront seam");
            if (context) {
              const pixel = new Uint8Array(4);
              context.readPixels(x, 255 - y, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
              // The two authored normals project onto the unit light by 4/5 and 3/5.
              const level = id === 1 ? 204 : 153;
              check(Math.abs(pixel[updated ? 1 : 0] - level) <= 1 && pixel[updated ? 0 : 1] === 0 &&
                pixel[2] === 0 && pixel[3] === 255, "Wavefront seam light and scalar " + id + " " + pixel);
            }
          }
        }
        verify(false);
        let calls = 0;
        surface.setScalars(values, value => { calls++; return [0, 1, value / 4]; });
        check(calls === 4 && part.indices.every((id, i) => attributes.color.getZ(i) === values[id] / 4),
          "Map each scalar once and paint every occurrence of its vertex");
        surface.setScalars(values, () => [0,1,0]);
        verify(true);
        surface.setWireframe(true, true);
        renderer?.render(lit, camera);
        surface.dispose();
        check(!surface.object.parent && !geometry.attributes.normal &&
          (!renderer || (renderer.info.memory.geometries === 0 && context.getError() === context.NO_ERROR)),
          "Release expanded Wavefront geometry and wireframe");
      }

      // Project a white square in millimetres. The red and cyan images
      // coincide on the screen plane and swap sides across it.
      function verifyStereo(points, values) {
        const surface = createSurface(THREE, {
          vertices: new Float32Array(points.flat()), indices: new Uint16Array([0,1,2, 0,2,3])
        });
        surface.setScalars(values, () => [1, 1, 1]);
        const object = surface.object;
        object.rotation.z = Math.PI / 2;
        object.scale.set(0.2, 0.125, 1); // World half extents 5 by 8 mm.
        scene.add(object);
        const focal = 128 / Math.tan(Math.PI / 12);
        function checkFrame(distance, shift) {
          // The host still picks with its centre camera in either mode.
          const scale = focal / distance;
          const hit = surface.pick(hits(surface, 128 + 3 * scale, 128 - 5 * scale));
          check(hit?.index === 1 && hit.scalar === 2 && hit.point.join() === "40,-40,0",
            "Transformed stereo pick at " + distance);
          if (!context) return;
          const row = new Uint8Array(256 * 4);
          context.readPixels(0, 128, 256, 1, context.RGBA, context.UNSIGNED_BYTE, row);
          for (const [channel, offset] of [[0, shift], [1, -shift], [2, -shift]]) {
            let count = 0, total = 0;
            for (let x = 0; x < 256; x++) {
              if (row[4 * x + channel] > 200) {
                count++;
                total += x + 0.5;
              }
            }
            check(Math.abs(count - 10 * scale) < 1.5 && Math.abs(total / count - 128 - offset) < 1,
              "Stereo projection at " + distance + " channel " + channel + " centre " + total / count + " width " + count);
          }
        }
        const textures = renderer?.info.memory.textures;
        const effect = renderer && new AnaglyphEffect(renderer, 256, 256);
        if (effect) {
          effect.eyeSep = 64;
          effect.planeDistance = 500;
        }
        try {
          renderer?.render(scene, camera);
          checkFrame(500, 0);
          for (const distance of [500, 750, 250]) {
            object.position.z = 500 - distance;
            effect?.render(scene, camera);
            checkFrame(distance, focal * 32 * (1 / distance - 1 / 500));
          }
          check(!renderer || renderer.info.memory.textures === textures + 2, "Two stereo eye targets");
        } finally {
          effect?.dispose();
        }
        renderer?.render(scene, camera);
        checkFrame(250, 0);
        surface.dispose();
        check(!renderer || (renderer.info.memory.textures === textures && renderer.info.memory.geometries === 0 &&
          context.getError() === context.NO_ERROR), "Released eye targets, full-screen quad and surface");
      }

      try {
        // ASC landmarks match verify-mesh. Binary landmarks come from projecting
        // the distinct big-endian model onto the same 256 x 256 viewport.
        for (const binary of [false, true]) {
          const { vertices, shapes } = await freeSurfer("surface", binary);
          const { values } = await freeSurfer("thickness", binary);
          compare(binary ? "FreeSurfer binary" : "FreeSurfer ASC", vertices, shapes[0].indices, values,
            binary ? [[100, 128, 17919, 2.315436], [106, 132, 94049, 2.871349], [94, 112, 5864, 2.207357]] :
              [[100, 128, 95343, 3.17731], [106, 132, 91645], [94, 112, 109534]]);
        }

        // A square with two counterclockwise faces. The lower right ray
        // selects vertex 1 and the upper left selects 3, including split shapes.
        const points = [[-40,-40,0], [40,-40,0], [40,40,0], [-40,40,0]];
        const xyz = points.flat().join(" ");
        const rays = [[160, 150, 1, 2], [95, 100, 3, 4]];
        const { values } = await parse("text.intensity", "1 2 3 4");
        async function square(format, data, scalars = values, split = false) {
          const model = await parse(format, data, { split });
          // Like the classic viewer, skip Wavefront's empty initial group.
          const shapes = model.shapes.filter(shape => shape.indices.length);
          check(model.vertices.join(" ") === xyz && shapes.length === (split ? 2 : 1) &&
            shapes.map(shape => shape.indices.join()).join() === "0,1,2,0,2,3", format + " winding and IDs");
          shapes.forEach(({ indices }, n) => compare(format, model.vertices, indices, scalars,
            split ? [rays[n]] : rays, model));
        }
        await square("wavefrontobj", points.map(point => "v " + point.join(" ")).join("\n") + "\ng square\nf 1 2 3 4");
        await verifyHardEdge(points, values, rays);
        await square("json", JSON.stringify({ type: "polygon", vertices: points,
          shapes: [{ one_indexed: true, indices: [[1,2,3], [1,3,4]] }] }));
        await square("mniobj", "P 0.3 0.3 0.4 10 1 4 " + xyz +
          " 0 0 1 0 0 1 0 0 1 0 0 1 2 0 1 0 0 1 3 6 0 1 2 0 2 3", values, true);
        const shape = await parse("gifti", `<GIFTI Version="1.0" NumberOfDataArrays="1">
          <DataArray Intent="NIFTI_INTENT_SHAPE" DataType="NIFTI_TYPE_FLOAT32" Dimensionality="1"
            Dim0="4" Encoding="ASCII"><Data>1 2 3 4</Data></DataArray></GIFTI>`);
        await square("gifti", `<GIFTI Version="1.0" NumberOfDataArrays="2">
          <DataArray Intent="NIFTI_INTENT_POINTSET" DataType="NIFTI_TYPE_FLOAT32" Dimensionality="2"
            Dim0="4" Dim1="3" Encoding="ASCII"><Data>${xyz}</Data></DataArray>
          <DataArray Intent="NIFTI_INTENT_TRIANGLE" DataType="NIFTI_TYPE_INT32" Dimensionality="2"
            Dim0="2" Dim1="3" Encoding="ASCII"><Data>0 1 2 0 2 3</Data></DataArray></GIFTI>`, shape.values);

        // Same two-triangle patch as verify-mesh.mjs, now with 16-bit indices.
        const patch = { vertices: new Float32Array([-40,-40,0, 40,-40,0, 0,0,0, -40,40,0]),
          indices: new Uint16Array([0,1,2, 2,3,0]) };
        function rejects(fn) {
          try { fn(); } catch (error) { return error instanceof RangeError; }
          return false;
        }
        check(rejects(() => createSurface(THREE, { ...patch, indices: new Uint16Array([0,1,4]) })),
          "Invalid triangle");
        check(rejects(() => createSurface(THREE, { ...patch, indices: new Int32Array([0,1,-1]) })),
          "Invalid signed triangle");
        check(rejects(() => createSurface(THREE, { ...patch, normals: new Float32Array(3) })),
          "Invalid normal count");
        for (const cornerNormals of [new Float32Array(12), new Float32Array(18).fill(NaN), Array(18).fill(0)]) {
          check(rejects(() => createSurface(THREE, { ...patch, cornerNormals })), "Invalid corner normals");
        }
        check(rejects(() => createSurfaceModel(THREE, { left: patch })) &&
          rejects(() => createSurfaceModel(THREE, { whole: patch, left: patch })), "Invalid hemisphere set");
        let released = 0;
        class TrackedMesh extends THREE.Mesh {
          constructor(geometry, material) {
            super(geometry, material);
            if (!geometry) this.geometry.addEventListener("dispose", () => released++);
            material.addEventListener("dispose", () => released++);
          }
        }
        check(rejects(() => createSurfaceModel({ ...THREE, Mesh: TrackedMesh }, {
          left: patch, right: { ...patch, indices: new Uint16Array([0,1,4]) }
        })) && released === 3, "Release left mesh if right mesh fails");
        const signed = new Int32Array([-1, 0,1,2, 0,2,3, -1]).subarray(1, 7);
        compare("Signed subview", new Float32Array(points.flat()), signed, values, rays);

        // A polyline and a separate segment on the same row. A line strip
        // would add a spurious bridge from vertex 1 to 3 through the origin.
        const model = await parse("mniobj", "L 1 5 -24 0 0 -12 0 0 -48 0 0 12 0 0 48 0 0 " +
          "2 1 1 0 0 1 0 1 0 0.5 3 5 2 0 1 3 4");
        const segments = { vertices: model.vertices, indices: model.shapes[0].indices, colors: model.colors };
        check(model.type === "line" && segments.indices.join() === "2,0,0,1,3,4", "MNI OBJ segment pairs");
        for (const indices of [[], [0,1,2], [0,-1], [0,5]]) {
          check(rejects(() => createLineSegments(THREE, { ...segments, indices: new Int32Array(indices) })),
            "Reject malformed segment " + indices);
        }
        for (const colors of [[0,0,1], [1,0,2,1], [0,0,0,NaN]]) {
          check(rejects(() => createLineSegments(THREE, { ...segments, colors: new Float32Array(colors) })),
            "Reject malformed RGBA " + colors);
        }
        const path = createLineSegments(THREE, segments);
        const line = path.object;
        const { geometry, material } = line;
        const color = geometry.attributes.color;
        check(line.isLineSegments && geometry.index.array === segments.indices &&
          geometry.attributes.position.array === model.vertices && !geometry.attributes.normal, "Borrow indexed lines");
        check(geometry.boundingBox.min.x === -48 && geometry.boundingBox.max.x === 48 &&
          geometry.boundingSphere.radius === 48 && !path.vertex(-1) && !path.vertex(5), "Segment bounds");
        check(material.transparent && !material.depthWrite && color.getX(2) === 1 &&
          color.getY(4) === 1 && color.getW(4) === 0.5, "MNI per-line colours");
        scene.add(line);
        check(hits(path, 128, 128).length === 0, "No ray hit between disjoint lines");
        for (const [x, id, pair] of [[87, 2, "2,0"], [114, 1, "0,1"], [144, 3, "3,4"], [170, 4, "3,4"]]) {
          const hit = path.pick(hits(path, x, 128));
          check(hit?.index === id && hit.segment.join() === pair &&
            hit.point[0] === segments.vertices[3 * id], "Original line endpoint " + id);
        }
        if (renderer) {
          // Project onto the centre of row 128 in a single-sample target.
          // The canvas can antialias a line lying on the boundary of two rows.
          const target = new THREE.WebGLRenderTarget(256, 256, { samples: 0 });
          const alpha = renderer.getClearAlpha();
          line.position.y = camera.position.z / (256 * camera.projectionMatrix.elements[5]);
          try {
            renderer.setRenderTarget(target);
            renderer.setClearAlpha(0);
            renderer.render(scene, camera);
            check(renderer.info.render.lines === 3 && renderer.info.render.triangles === 0, "Three independent segments");
            const row = new Uint8Array(256 * 4);
            renderer.readRenderTargetPixels(target, 0, 128, 256, 1, row);
            for (const [x, expected] of [[91, [255,0,0,255]], [163, [0,128,0,128]], [128, [0,0,0,0]]]) {
              const rgba = row.subarray(4 * x, 4 * x + 4);
              check(rgba.every((value, i) => Math.abs(value - expected[i]) <= (expected[i] === 128 ? 1 : 0)),
                "Rendered line or gap at " + x + " RGBA " + rgba);
            }
          } finally {
            renderer.setRenderTarget(null);
            renderer.setClearAlpha(alpha);
            target.dispose();
          }
        }
        path.setScalars([0,1,2,3,4], value => [0, 0, value / 4]);
        check(color.getZ(4) === 1 && color.getW(4) === 0.5 && model.colors[18] === 0,
          "Line scalar update preserves authored alpha and worker array");
        path.setOpacity(0.2);
        line.position.y = 20;
        const selectedLine = hits(path, 170, 109);
        check(!path.pick(selectedLine) && path.pick(selectedLine, 0.1)?.scalar === 4, "Translated line opacity");
        path.setOpacity(1);
        check(material.transparent && !material.depthWrite, "Authored alpha survives opacity changes");
        let freed = 0;
        for (const owned of [geometry, material]) owned.addEventListener("dispose", () => freed++);
        path.dispose();
        path.dispose();
        check(freed === 2 && !line.parent && (!renderer || renderer.info.memory.geometries === 0),
          "Line geometry and material released once");

        const reference = renderer && legacy.start && window.BrainBrowser?.WEBGL_ENABLED && await classicPatch(patch);
        const front = createSurface(THREE, patch);
        const back = createSurface(THREE, { ...patch, colors: new Float32Array([0,0,1,0.5]) });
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
          function checkPixel(label, expected, classicPixel) {
            renderer.render(scene, camera);
            const rgba = new Uint8Array(4);
            context.readPixels(120, 100, 1, 1, context.RGBA, context.UNSIGNED_BYTE, rgba);
            const correct = expected.every((v, i) => v === 0 ? rgba[i] === 0 : Math.abs(rgba[i] - v) <= 2);
            check(correct && (!classicPixel || expected.every((_, i) => Math.abs(rgba[i] - classicPixel[i]) <= 2)),
              label + " modern " + rgba + " expected " + expected + " classic " + classicPixel);
          }
          // Classic uses material opacity only. r187 also applies the file's alpha.
          object.visible = false;
          checkPixel("Vertex alpha", [0,0,128]);
          back.setOpacity(0.5);
          checkPixel("Vertex alpha times material opacity", [0,0,64]);
          back.setOpacity(1);
          object.visible = true;
          front.setOpacity(0.5);
          checkPixel("Transparent order", [128,0,64], reference?.blend);
          front.setScalars(data, () => [0, 1, 0]);
          checkPixel("Updated colours reach GPU", [0,128,64], reference?.updated);
          back.object.visible = false;
          front.setWireframe(true);
          renderer.render(scene, camera);
          check(wire.visible && !object.material.visible && wire.material.opacity === 0.5 &&
            wire.geometry.attributes.color.getY(0) === 1, "Modern wire follows fill colour and opacity");
          check(renderer.info.render.lines === 6 && renderer.info.render.triangles === 0, "Wireframe edges");
          check(!reference || reference.edges === renderer.info.render.lines, "Classic wireframe edge count");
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
        check(!reference || (anchor.index === reference.anchor && anchor.point.join() === reference.point.join()),
          "Classic annotation anchor and source position");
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
        verifyReplacement(patch);
        verifyIndexedParts();
        verifyPresets(false);
        verifyPresets(true);
        verifyStereo(points, values);
        return { rendered: !!renderer, paired: !!reference };
      } finally {
        renderer?.dispose();
        renderer?.forceContextLoss();
      }
    }
    // Run the same meshes, picks and teardown without a renderer even on
    // GPU-enabled runners. Only the native pass may satisfy the WebGL2 gate.
    const mode = process.env.BB_REQUIRE_WEBGL2 === "1" ? "required" : "auto";
    const { rendered, paired } = await page.evaluate(exercise, mode);
    if (mode === "required" && !paired) throw Error("Missing classic and modern surface pixel comparison");
    console.log(paired ? "r69 and r187 checked layer order, vertex alpha, scalar updates, wireframe and annotation anchors" :
      "Paired surface raster checks skipped. Both classic WebGL and modern WebGL2 viewers are required.");
    await verifySurfaceControls(page, mode);
    if (rendered) {
      await page.evaluate(exercise, "cpu");
      await verifySurfaceControls(page, "cpu");
    }
    const result = rendered ? "WebGL2 (including stereo and return to mono) and CPU-only" :
      "CPU only (WebGL2 unavailable, stereo pixels skipped)";
    console.log("Three.js r187 matched r69 triangles and depth across six mesh formats. " +
      "Whole and split presets, disjoint lines, picks, scalars, annotations and 100 mesh replacements passed on " + result);
  } finally {
    await page.unroute(route);
  }
}
