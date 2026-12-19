// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import niftiFixture from "./nifti1-fixture.js";

// Use only public package APIs. RGB expectations are derived from the two
// independent voxel functions and native pixel spacings below.
export async function verifyOverlay(page) {
  const bytes = niftiFixture([7,7,3], [1,1,1], 2, [[1,0,0,0],[0,1,0,0],[0,0,1,0]],
    (i,j,k,t) => t ? 64 : 32);
  const result = await page.evaluate(async raw => {
    const { createViewer, readScalarImage } = await import("/viewer/index.mjs");
    const { createScalarImage, createDisplacementField } = await import("/geometry/index.mjs");
    const host = document.body.appendChild(document.createElement("div"));
    const display = { layout: "axial", cursor: false, window: [0,255] };
    const viewer = createViewer(host, { display });
    const source = { id: "anatomy", revision: "1" };
    const identity = [[1,0,0,0],[0,1,0,0],[0,0,1,0]];
    const base = createScalarImage({ dimensions: [7,7,3], affineMM: identity, frames: 2, read: i => i < 147 ? 32 : 64 });
    // Overlay [i,j,k] maps to base [6-2j, 1+i, k]. Label 4 spans x = 2 and 3 at y = 3, z = 1.
    const grid = { dimensions: [5,4,3], affineMM: [[0,-2,0,6],[1,0,0,1],[0,0,1,0]] };
    const image = createScalarImage({ ...grid, read: i => i === 32 ? 4 : 0 });
    const binding = { image, source: { id: "mask", revision: "2" }, registration: "same-world" };
    const layer = { ...binding, style: { kind: "labels", color: [255,0,0] }, opacity: 1, frame: 0 };
    const point = (x, y, z) => viewer.setPosition({ space: "storedVoxel", xyz: [x,y,z] });
    const canvas = (n = 0) => host.querySelectorAll("canvas")[n];
    function check(ok, description) { if (!ok) throw Error(description); }
    function pixel(x, y, expected, target = canvas()) {
      const rgba = target.getContext("2d").getImageData(x,y,1,1).data;
      check(rgba[3] === 255 && expected.every((v,i) => v === rgba[i]),
        "Pixel " + [x,y] + " expected " + expected + " got " + rgba);
    }
    async function reject(fn, description) {
      try { await fn(); } catch (error) {
        if (["RangeError","TypeError"].includes(error.name)) return;
        throw error;
      }
      throw Error("Accepted " + description);
    }
    let events = 0;
    viewer.on("selection", p => { if (p.origin === "overlay") events++; });
    const red = [255,0,0], gray = [32,32,32];
    try {
      await viewer.load(base);
      point(2,3,1);
      const plain = viewer.capture(source);
      check(!Object.hasOwn(plain, "overlay"), "legacy session shape");
      viewer.setOverlay(layer);
      check(viewer.selection.value === 32 && viewer.selection.overlay.value === 4, "separate measurements");
      check(canvas().getAttribute("aria-description").includes("Overlay frame 0. Value 4."), "accessible readout");
      for (const [x,y] of [[160,224],[192,256],[287,287]]) pixel(x,y,red);
      pixel(159,256,gray);
      pixel(288,256,gray);
      const saved = JSON.parse(JSON.stringify(viewer.capture(source)));
      check(saved.overlay.value === 4 && !Object.hasOwn(saved.overlay,"image"), "no source data");
      viewer.setDisplay({ convention: "radiological" });
      pixel(192,256,gray);
      pixel(320,256,red);
      viewer.setOverlay({ ...layer, style: { ...layer.style, kind: "boundaries" } });
      pixel(351,256,red);
      pixel(350,256,gray);
      pixel(320,224,red);
      pixel(320,225,gray);
      viewer.setDisplay({ convention: "neurological", layout: "lightbox",
        lightbox: { plane: "axial", first: 0, step: 1, count: 3 } });
      viewer.setOverlay({ ...layer, opacity: 0.5 });
      pixel(96,128,gray);
      pixel(96,128,[144,16,16],canvas(1));
      pixel(96,128,gray,canvas(2));
      const blob = viewer.exportPNG();
      viewer.setOverlay(null);
      const bitmap = await createImageBitmap(await blob);
      const exported = document.createElement("canvas");
      exported.width = exported.height = 512;
      exported.getContext("2d").drawImage(bitmap,0,0);
      bitmap.close();
      pixel(352,128,[144,16,16],exported);
      pixel(96,128,gray,canvas(1));
      await reject(() => viewer.restore(source,saved), "unresolved layer");
      for (const other of [{ source: { ...binding.source, revision: "3" } },
        { registration: { aToB: identity } }, { image: createScalarImage({ ...grid, read: () => 9 }) },
        { image: createScalarImage({ ...grid, affineMM: identity, read: () => 4 }) }]) {
        await reject(() => viewer.restore(source,saved,{ ...binding, ...other }), "mismatched reference");
      }
      for (const edit of [{ value: 2 }, { extra: 3 }, { style: { ...layer.style, path: "private" } }]) {
        await reject(() => viewer.restore(source,{ ...saved, overlay: { ...saved.overlay, ...edit } },binding), "bad state");
      }
      check(!viewer.selection.overlay && viewer.display.layout === "lightbox", "rejection is atomic");
      await viewer.restore(source,saved,binding);
      pixel(192,256,red);
      await viewer.setFrame(1);
      check(viewer.selection.value === 64 && viewer.selection.overlay.frame === 0, "fixed overlay frame");
      for (const invalid of [{ frame: "linked" }, { opacity: 1.1 }, { registration: null }, { volume: true },
        { style: {kind: "labels", color:[256,0,0]} }, { frame: -1 }, { style: { kind: "scalar" } }]) {
        await reject(() => viewer.setOverlay({ ...layer,...invalid }), "bad layer");
      }
      pixel(192,256,red);
      await viewer.restore(source, plain);
      pixel(192,256,gray);
      check(!viewer.selection.overlay, "restoring a plain session clears overlays");

      const scalar = createScalarImage({ ...grid, frames: 2, read: n =>
        n % 5 + 10 * (Math.floor(n / 5) % 4) + 100 * (Math.floor(n / 20) % 3) + 5 * Math.floor(n / 60) });
      const shift = [[1,0,0,1],[0,1,0,0],[0,0,1,0]];
      const functional = { image: scalar, source: { id:"signal", revision:"1" }, registration: { aToB: shift },
        frame:"linked", opacity:1, style: { kind:"scalar", interpolation:"linear", window:[0,255], colorMap:"gray" } };
      viewer.setOverlay(functional);
      const state = viewer.capture(source);
      await reject(() => viewer.restore(source, state, { ...functional,
        image: { ...scalar, presentation: { inverted: true, window: [0,255] } } }), "inverted overlay");
      // Shift moves [2,3,1] to [3,3,1], or continuous [2,1.5,1] in the overlay.
      pixel(192,256,[117,117,117]);
      check(viewer.selection.overlay.value === 117, "trilinear scalar readout");
      shift[0][3] = 100; // applied settings must be snapshots
      await viewer.setFrame(1);
      pixel(192,256,[122,122,122]);
      check(viewer.selection.overlay.frame === 1 && viewer.selection.overlay.value === 122, "linked signal");
      point(2,0,1);
      check(viewer.selection.overlay.value === null && viewer.selection.value === 64, "outside overlay");
      pixel(192,448,[64,64,64]);
      await viewer.reset();
      check(!viewer.selection.overlay, "reset clears layer");
      const vectors = new Float32Array(147 * 3);
      vectors[3 * (1 + 7 * 3 + 49)] = 1;
      const field = createDisplacementField({ dimensions: [7,7,3], affineMM: identity, vectorsMM: vectors });
      const warp = { deformation: { id: "shift", revision: "a" }, aToB: field };
      viewer.setOverlay({ ...layer, registration: warp });
      point(1,3,1);
      check(viewer.selection.overlay.value === 4, "displaced label");
      pixel(128,256,red);
      const warped = viewer.capture(source);
      check(!JSON.stringify(warped).includes("aToB"), "no field data in session");
      await viewer.restore(source,JSON.parse(JSON.stringify(warped)));
      pixel(128,256,red);
      await viewer.load(base);
      check(!viewer.selection.overlay, "replacement drops overlay");
      pixel(128,256,gray);
      const count = events;

      // The host can reuse its grid arrays after removal. Keep the original
      // capture in memory so serialization cannot hide an aliased row.
      const borrowed = { ...image, dimensions: [...image.dimensions], transform: structuredClone(image.transform) };
      viewer.setOverlay({ ...layer, image: borrowed });
      const detached = viewer.capture(source);
      viewer.setOverlay(null);
      borrowed.dimensions[0] = 6;
      borrowed.transform.affineMM[0][3] = 7;
      const snapshot = detached.overlay;
      check(snapshot.dimensions[0] === 5 && snapshot.affineMM[0][3] === 6 && snapshot.value === 4,
        "reused host arrays changed the captured overlay");
      check(Object.isFrozen(snapshot.dimensions) && Object.isFrozen(snapshot.affineMM) &&
        snapshot.affineMM.every(Object.isFrozen), "mutable overlay geometry");
      const { dimensions, transform: { affineMM } } = borrowed;
      for (const change of [{ dimensions }, { affineMM }, { dimensions, affineMM }]) {
        const other = createScalarImage({ ...grid, ...change, read: () => 4 });
        await reject(() => viewer.restore(source, detached, { ...binding, image: other }), "changed grid with same label");
      }
      check(!viewer.selection.overlay, "a mismatched grid restored an overlay");
      await viewer.restore(source, detached, binding);
      pixel(192,256,red);

      const data = Uint8Array.from(raw);
      await reject(() => readScalarImage(data, { mode: "paged" }), "paged standalone decode");
      await reject(() => readScalarImage(data.subarray(0, 50)), "truncated input");
      const gz = new Uint8Array(await new Response(new Blob([data]).stream()
        .pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
      await reject(() => readScalarImage(gz, { maxBytes: 140, maxCompressedBytes: gz.length }), "decoded limit");
      const signal = AbortSignal.abort();
      const aborted = await readScalarImage(gz, { signal }).then(() => null, e => e);
      check(aborted === signal.reason, "aborted standalone decode");

      // A new restore started by a host in the overlay event owns its own
      // settings, even when a paged read yields to the event dispatcher.
      await viewer.load(data, { mode: "paged", maxBytes: 450, chunkBytes: 98 });
      const original = viewer.capture(source);
      let restored;
      const remove = viewer.on("selection", p => {
        if (p.origin === "overlay") restored = viewer.restore(source, original);
      });
      viewer.setOverlay(layer);
      remove();
      check(!(await restored).overlay && !viewer.selection.overlay, "host restore inherited an overlay");

      // A corrupt label away from the cursor is invisible until the next frame
      // or plane. Recover even after a one-frame cache evicts the prior frame.
      for (const paged of [false, true]) {
        const shape = { dimensions: [7,7,3], affineMM: identity, frames: 2 };
        await viewer.load(paged ? Uint8Array.from(raw) : base, paged ?
          { mode: "paged", maxBytes: 450, chunkBytes: 98 } : {});
        const invalid = { ...layer, frame: "linked",
          image: createScalarImage({ ...shape, read: i => i === 98 || i === 196 ? 0.5 : 0 }) };
        viewer.setOverlay(invalid);
        const current = viewer.capture(source);
        const before = canvas().toDataURL();
        const altered = structuredClone(current);
        altered.selection.frame = 1;
        for (const run of [() => point(3,3,2), () => viewer.setFrame(1), () => viewer.restore(source, altered)]) {
          await reject(run, "corrupt off-cursor label");
          check(viewer.selection.frame === 0 && viewer.selection.value === 32, "frame advanced on error");
          check(JSON.stringify(current) === JSON.stringify(viewer.capture(source)), "corrupt layer changed state");
          check(canvas().toDataURL() === before, "corrupt layer changed pixels");
          check(canvas().getAttribute("aria-description").includes("Frame 0. Value 32."), "stale frame readout");
        }
        viewer.setOverlay(null);
        await viewer.setFrame(1);
        pixel(256,256,[64,64,64]);
      }
      // Applying this registration to two adjacent X positions gives
      // identical rounded world coordinates. Only one has the red label.
      const aToB = [[1.125,-.5,0,-80],[.5,1.125,0,84],[0,0,1,0]];
      const labels = createScalarImage({ dimensions: [2,2,1], affineMM: aToB, read: i => i });
      const registered = { ...binding, image: labels, registration: { aToB } };
      for (const [x, expected] of [[.5 - 2 ** -54, 0], [.5, 1]]) {
        await viewer.load(createScalarImage({ dimensions: [1,1,1], read: () => 32,
          affineMM: [[1,0,0,x],[0,1,0,0],[0,0,1,0]] }));
        viewer.setOverlay({ ...layer, ...registered });
        check(viewer.selection.overlay.value === expected, "registered boundary readout");
        pixel(256,256,expected ? red : gray);
        const record = JSON.parse(JSON.stringify(viewer.capture(source)));
        viewer.setOverlay(null);
        await viewer.restore(source, record, registered);
        pixel(256,256,expected ? red : gray);
      }
      return count;
    } finally {
      viewer.dispose();
      check(!host.childElementCount, "disposed layer");
      host.remove();
    }
  }, Array.from(new Uint8Array(bytes)));
  assert.equal(result, 6);
  console.log("Registered scalar and label overlays passed frame linking, boundaries, deformation, PNG and restore");
}
