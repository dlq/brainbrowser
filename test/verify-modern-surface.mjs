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
      "gifti.worker.js", "gifti-reader.js", "wavefrontobj.worker.js", "mniobj.worker.js", "json.worker.js"].map(file =>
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
      return handler.fulfill({ contentType: js, body: "const BrainBrowser = {SurfaceViewer: {}};\n" +
        await readFile(source, "utf8") + "\nexport default BrainBrowser.SurfaceViewer.THREE;" });
    }
    return handler.fulfill({ status: 404 });
  });
  try {
    const result = await page.evaluate(async () => {
      const { createSurface, createLineSegments } = await import("/viewer/surface.mjs");
      const THREE = await import("/surface-test/three.module.js");
      const { AnaglyphEffect } = await import("/surface-test/effects/AnaglyphEffect.js");
      const classic = window.BrainBrowser?.SurfaceViewer?.THREE ?? (await import("/surface-test/classic.mjs")).default;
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
      const context = document.createElement("canvas").getContext("webgl2", { antialias: false });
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
        verifyStereo(points, values);
        return renderer ? "WebGL2 and CPU, including anaglyph disparity and return to mono" :
          "CPU only (WebGL2 unavailable, stereo pixels skipped)";
      } finally {
        renderer?.dispose();
        renderer?.forceContextLoss();
      }
    });
    console.log("Three.js r187 matched r69 triangles and depth across six mesh formats. " +
      "Disjoint lines, picks, scalars and annotation anchors passed on " + result);
    await verifySurfaceControls(page);
  } finally {
    await page.unroute(route);
  }
}
