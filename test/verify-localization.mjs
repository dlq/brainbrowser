// SPDX-License-Identifier: AGPL-3.0-or-later
// Run after verifyVolume3d so its startup test still owns the first lazy 3D import.
export async function verifyLocalization(page) {
  const volume = await page.evaluate(async requireGPU => {
    const { createViewer, createViewerLanguage } = await import("/viewer/index.mjs");
    const { enCA, frCA } = await import("/viewer/locales.mjs");
    const { createScalarImage } = await import("/geometry/index.mjs");
    const check = (ok, name) => { if (!ok) throw Error(name); };
    function rejects(fn, type) {
      try { fn(); } catch (error) { if (error instanceof type) return; throw error; }
      throw Error("Expected " + type.name);
    }
    const name = node => node.getAttribute("aria-label");
    const info = node => node.getAttribute("aria-description");
    const keys = node => node.getAttribute("aria-keyshortcuts");
    const press = (node, key) => node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    const source = { id: "language", revision: "1" };
    let reads = 0, now = 0, tick, selections = 0;
    const clock = { now: () => now, request(fn) { tick = fn; return 1; }, cancel() { tick = null; } };
    const grid = { dimensions: [3,3,3], affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]] };
    const scan = createScalarImage({ ...grid, frames: 3, read(i) { reads++; return i + 0.125; } });
    const host = document.body.appendChild(document.createElement("div"));
    host.style.width = "360px";
    const viewer = createViewer(host, { clock });
    const other = createViewer(host, { locale: "fr-CA", messages: frCA });
    const [first, second] = host.children;
    const snapshot = () => JSON.stringify([viewer.capture(source), viewer.captureFinding(source, "Mon point")]);
    try {
      // A logical string comparison misses reversed Arabic-Indic coordinates
      // and misplaced minus signs. Check the actual horizontal glyph positions.
      check(createViewerLanguage("az-Arab", enCA).direction === "rtl", "Explicit Arabic script");
      const arabic = createViewerLanguage("ar-EG", enCA);
      const probe = host.appendChild(document.createElement("div"));
      probe.lang = arabic.locale;
      probe.dir = arabic.direction;
      for (const value of [arabic.list([5, -3, 2]), arabic.number(-2.198e-9)]) {
        const run = document.createTextNode(value);
        probe.replaceChildren("القيمة ", run, " هنا");
        const range = document.createRange();
        let left = -Infinity;
        for (let i = 0; i < value.length; i++) {
          if (!/[\p{N}e−-]/u.test(value[i])) continue;
          range.setStart(run, i);
          range.setEnd(run, i + 1);
          const x = range.getBoundingClientRect().left;
          check(x > left, "Incorrect visual order in " + value);
          left = x;
        }
      }
      probe.remove();
      await Promise.all([viewer.load(scan), other.load(scan)]);
      const canvas = first.querySelector("canvas");
      const status = first.querySelector('[role="status"]');
      const sibling = second.querySelector("canvas");
      const shortcuts = keys(canvas);
      const caption = () => canvas.getContext("2d").getImageData(0, 0, 180, 32).data;
      const english = caption();
      check(viewer.locale === "en-CA" && info(canvas).includes("Value 13.125") &&
        other.locale === "fr-CA" && info(sibling).includes("Valeur 13,125"), "Independent language on mount");
      canvas.focus();
      viewer.play(2);
      viewer.on("selection", () => selections++);
      const saved = snapshot(), image = viewer.image, before = reads, pending = tick;
      viewer.setLocale("fr-CA", frCA);
      check(viewer.playing && tick === pending && reads === before && selections === 0 &&
        viewer.image === image && saved === snapshot(), "Language switch changed playback, selection or source");
      check(document.activeElement === canvas && first.lang === "fr-CA" && keys(canvas) === shortcuts &&
        name(canvas).includes("Coupe axiale") && info(canvas).includes("flèches") &&
        info(canvas).includes("13,125") && caption().some((byte, i) => byte !== english[i]),
        "French caption, descriptions and stable keyboard focus");
      now = 500;
      await tick();
      check(viewer.selection.value === 40.125 && viewer.playing && info(canvas).includes("Indice de l’image 1. Valeur 40,125") &&
        !status.textContent, "Playback keeps numeric data and does not announce each frame");
      viewer.pause();
      press(canvas, "ArrowRight");
      check(status.textContent.includes("41,125") && viewer.selection.value === 41.125, "French keyboard value");
      rejects(() => viewer.setLocale("en_CA"), RangeError);
      rejects(() => viewer.setLocale("fr-CA", {}), TypeError);
      check(viewer.locale === "fr-CA" && first.lang === "fr-CA" && info(canvas).includes("41,125"),
        "Rejected pack changed the active locale");

      // Compare asymmetric raster samples away from captions and crosshairs.
      const sample = x => canvas.getContext("2d").getImageData(x, 160, 1, 1).data[0];
      const left = sample(96), right = sample(416);
      viewer.setLocale("ar", { ...enCA, axialSlice: "مقطع محوري {slice}." });
      check(first.dir === "rtl" && name(canvas).includes("محوري") && second.lang === "fr-CA" &&
        info(sibling).includes("13,125") &&
        canvas.getBoundingClientRect().left < canvas.nextElementSibling.getBoundingClientRect().left &&
        left < right && sample(96) === left && sample(416) === right, "RTL changed anatomy or sibling");
      press(canvas, "ArrowLeft");
      check(viewer.selection.value === 40.125, "RTL reversed stored voxel navigation");
      viewer.setDisplay({ layout: "lightbox" });
      viewer.setOverlay({ image: createScalarImage({ ...grid, read: () => 1 }), frame: 0, opacity: 0.3,
        style: { kind: "labels", color: [255,0,0] },
        source: { id: "mask", revision: "1" }, registration: "same-world" });
      viewer.setLocale("fr-CA", frCA);
      check(name(canvas).includes("Mosaïque") && info(canvas).includes("Indice de l’image superposée 0.") &&
        keys(canvas).includes("Enter Space"), "Translated lightbox and registered overlay");
      viewer.setOverlay(null);

      let failure;
      other.setLocale("en-CA");
      other.on("loading", () => other.setLocale("fr-CA", frCA));
      other.on("error", event => { failure = event; });
      const cause = await other.load(new Uint8Array(12)).catch(error => error);
      check(failure?.cause === cause && failure.code === "image-read" &&
        failure.message === frCA.errorImageRead, "French load error and unchanged cause");
      other.dispose();
      rejects(() => other.setLocale("en-CA"), Error);
      check(!second.isConnected && first.isConnected, "Dispose one localized mount");

      viewer.setLocale("en-CA");
      const active = await viewer.setVolume("alongside", { cutaway: [1,-1,1] });
      if (!active) {
        check(!requireGPU && viewer.volumeMode === "off", "Expected WebGL2 for localized 3D");
        return false;
      }
      const volume = first.querySelector(".brainbrowser-volume canvas");
      volume.focus();
      press(volume, "ArrowRight");
      press(volume, "Enter");
      press(volume, "ArrowDown");
      const scene = snapshot(), aim = keys(volume), pixels = volume.toDataURL();
      viewer.setLocale("fr-CA", frCA);
      check(document.activeElement === volume && name(volume) === "Volume 3D" &&
        keys(volume) === aim && info(volume).includes("Colonne") && info(volume).includes("pixel") &&
        pixels === volume.toDataURL() && snapshot() === scene, "Switch while aiming changed 3D scene");
      press(volume, "Escape");
      check(info(volume).includes("Lacet") && info(volume).includes("pivoter"), "French camera controls");
      viewer.setLocale("en-CA");
      check(info(volume).includes("Yaw") && info(volume).includes("Arrow keys rotate") &&
        snapshot() === scene, "Return to English with camera and cutaway intact");
      return true;
    } finally {
      other.dispose();
      viewer.dispose();
      host.remove();
    }
  }, process.env.BB_REQUIRE_WEBGL2 === "1");
  console.log("Viewer languages passed independent mounts, playback, keyboard, RTL and",
    volume ? "3D aiming" : "slice fallback");
}
