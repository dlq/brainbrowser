// SPDX-License-Identifier: AGPL-3.0-or-later
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const phantom = require("./phantom.cjs");

async function pilot({ generated, padding, invalidPixels, threshold, fractional, compressed, enhanced, stack, gap,
  windows, invalidGeometry, unsupported, depth, oblique }) {
  const { createVoxelGeometry } = await import("https://geometry.test/geometry/voxel-geometry.mjs");
  const { createClassicImage } = await import("https://geometry.test/geometry/classic.mjs");
  const { verifyFinding } = await import("https://geometry.test/geometry/finding.mjs");
  const { createViewer } = await import("https://geometry.test/viewer/index.mjs");
  const { createSliceView, defaultSliceDisplay } = await import("https://geometry.test/viewer/slices.mjs");
  const { createVolumeView } = await import("https://geometry.test/viewer/volume3d.mjs");
  const loader = BrainBrowser.VolumeViewer.volume_loaders.dicom;
  const buffer = bytes => Uint8Array.from(bytes).buffer;
  const files = generated.map((bytes, i) => {
    const file = new File([buffer(bytes)], "TESTONLY-" + i + ".dcm");
    return Object.defineProperty(file, "webkitRelativePath", {
      value: "TESTONLY-DIRECTORY/study/" + file.name, enumerable: true
    });
  });
  const options = { dicom_file: files };
  function check(ok, message) {
    if (!ok) throw new Error("DICOM: " + message);
  }
  function privateData(value) {
    const visited = new WeakSet();
    const text = JSON.stringify(value, (key, item) => {
      if (typeof item === "object" && item !== null) {
        if (visited.has(item)) return;
        visited.add(item);
      }
      return item;
    });
    check(!/TESTONLY|302719010001234567890/i.test(text), "synthetic identifier disclosed");
  }
  async function reject(request, code) {
    try {
      await loader(request);
    } catch (error) {
      privateData([error.code, error.message, error.stack]);
      check(error.code === code, "expected " + code + ", got " + error.code);
      if (code === "DICOM_ABORTED") check(error.name === "AbortError", "abort error name");
      return;
    }
    throw new Error("Expected " + code);
  }
  try {
    loader.createSampler({ type: "nifti1" }, createVoxelGeometry);
    throw new Error("Accepted a non-DICOM sampler");
  } catch (error) {
    check(error.code === "DICOM_INPUT", "wrong sampler type");
  }

  // The pydicom inputs are 4 × 3, reflected and turned in the axial plane.
  // The width-one threshold fixture is 5 × 7 and reflected on both axes.
  // All three are one slice, 2 × 3 × 4 mm. An axial ray crosses exactly
  // 4 mm of one level, giving a closed form independent of sample count.
  let gpuChecks = 0;
  async function checkPixels(scalar, values, inverted, binary = false) {
    const host = document.body.appendChild(document.createElement("div"));
    host.style.width = host.style.height = "151px";
    const slices = createSliceView(host, () => {});
    const position = { space: "storedVoxel", xyz: [0, 0, 0] };
    const camera = { yaw: 0, pitch: 90, zoom: 1 };
    const span = binary ? Math.hypot(10, 21, 4) : Math.hypot(11.8, 12, 4);
    const [nx, ny] = binary ? [5, 7] : [4, 3];
    const scale = 448 / (3 * ny);
    let view;
    try {
      try { view = createVolumeView(host, () => {}); }
      catch (error) { if (!/WebGL2 is unavailable/.test(error.message)) throw error; }
      for (const window of [null, binary ? [999, 1003] : [-15, 15], null]) {
        const [low, high] = window ?? (binary ? [1000, 1000] : [-10, 10]);
        slices.draw(scalar, position, 0, { ...defaultSliceDisplay, layout: "axial", cursor: false, window });
        const ctx = host.querySelector('[data-plane="axial"]').getContext("2d");
        view?.draw(scalar, position, 0, { camera, window, cutaway: null });
        const gl = host.querySelector('[aria-label="3D volume"]')?.getContext("webgl2");
        for (const [id, value] of values.entries()) {
          const i = id % nx, j = Math.floor(id / nx);
          const x = (nx - 1) / 2 - i, y = (ny - 1) / 2 - j;
          const pixel = ctx.getImageData(256 + 2*x*scale, 256 - 3*y*scale, 1, 1).data;
          const fraction = high === low ? Number(value > low) : Math.max(0, Math.min(1, (value - low) / (high - low)));
          const level = value === null ? 0 : inverted ? 1 - fraction : fraction;
          check(pixel[3] === (value === null ? 0 : 255) &&
            pixel.slice(0, 3).every(c => Math.abs(c - 255 * level) <= 1), "typed axial pixel " + id);
          if (!gl) continue;
          const right = binary ? 2*x : 1.6*x - 1.8*y;
          const anterior = binary ? 3*y : 1.2*x + 2.4*y;
          const ray = new Uint8Array(4);
          gl.readPixels(Math.floor((0.5 + right/span) * gl.drawingBufferWidth),
            Math.floor((0.5 + anterior/span) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, ray);
          const expected = 255 * level * (1 - Math.exp(-4 * level * level));
          check(Math.abs(ray[0] - expected) <= 1 && ray[3] === 255, "typed 3D ray " + id);
          gpuChecks++;
        }
      }
      if (!binary) {
        // Check the encoded artifact for plain-text sentinels. Burned-in
        // text is part of the source pixels and outside this metadata check.
        const png = await slices.exportPNG(512);
        privateData(await png.text());
        const bitmap = await createImageBitmap(png);
        try {
          check(bitmap.width === 512 && bitmap.height === 512, "wrong PNG dimensions");
          const pixel = document.createElement("canvas").getContext("2d");
          // Stored (2,1,0) is one millimetre left of centre, with value 1.
          pixel.drawImage(bitmap, 206, 256, 1, 1, 0, 0, 1, 1);
          const red = pixel.getImageData(0, 0, 1, 1).data[0];
          check(Math.abs(red - (inverted ? 115 : 140)) <= 1, "wrong PNG polarity");
        } finally {
          bitmap.close();
        }
      }
      if (view) {
        let refused = false;
        try { view.draw({ ...scalar, sample: () => null }, position, 0, { camera, window: null, cutaway: null }); }
        catch (error) { refused = /entire frame/.test(error.message); }
        check(refused, "unavailable voxel treated as padding");
      }
    } finally {
      view?.dispose();
      slices.dispose();
      host.remove();
    }
  }

  await reject(options, "DICOM_SERIES");
  await reject({ ...options, maxFiles: 1 }, "DICOM_LIMIT");
  await reject({ ...options, maxBytes: files[0].size + files[1].size - 1 }, "DICOM_LIMIT");
  await reject({ ...options, selectSeries: () => 2 }, "DICOM_SERIES");
  const gray = Array.from({ length: 256 }, (_, i) => [i/255, i/255, i/255].join(" ")).join("\n");
  for (let n = 0; n < 2; n++) {
    const input = await files[n].text();
    check(["TESTONLY-ID", "TESTONLY-PRIVATE", "302719010001234567890"].every(tag => input.includes(tag)),
      "missing synthetic privacy sentinels");
    const volume = await loader({ ...options, async selectSeries(choices) {
      check(JSON.stringify(choices) === "[[0],[1]]", "unexpected series groups");
      check(Object.isFrozen(choices) && choices.every(Object.isFrozen), "mutable selection");
      return n;
    } });
    const scalar = createClassicImage(volume, { units: "mm" });
    const sample = loader.createSampler(volume, createVoxelGeometry);
    const values = [null, null, -15, -9, -5, -1, 1, 5, 9, 11, 13, 15];
    await checkPixels(scalar, values, n === 0);
    check(volume.header.voxel_min === -15 && volume.header.voxel_max === 15, "padding changed data range");
    check(volume.intensity_min === -10 && volume.intensity_max === 10, "incorrect LINEAR window");
    check(volume.dicom.photometric === "MONOCHROME" + (n + 1), "wrong selected series");
    privateData([volume.header, volume.dicom, sample, scalar]);
    const source = { id: "series-" + n, revision: "1" };
    const position = { space: "worldMM", xyz: [-8.4, -15.8, 13] };
    const host = document.body.appendChild(document.createElement("div"));
    const viewer = createViewer(host);
    try {
      await viewer.load(scalar);
      viewer.setPosition(position);
      const session = viewer.capture(source);
      const json = JSON.stringify(viewer.captureFinding(source));
      privateData([session, json]);
      check(session.selection.source.id === source.id && session.selection.storedVoxel.join() === "2,1,0",
        "session lost the selected series or patient-space position");
      const reopened = verifyFinding(scalar, source, JSON.parse(json));
      check(reopened.value === 1 && reopened.state.storedVoxel.join() === "2,1,0",
        "exported finding lost the patient-space measurement");
    } finally {
      viewer.dispose();
      host.remove();
    }
    volume.color_map = BrainBrowser.createColorMap(gray, { scale: 255 });
    const image = volume.getSliceImage(volume.slice("zspace", 0));
    check(image.width === 8 && image.height === 9, "wrong physical slice dimensions");
    for (let id = 0; id < 12; id++) {
      const i = id % 4, j = Math.floor(id / 4);
      const expected = values[id];
      const value = volume.getIntensityValue(i, j, 0);
      const world = [-7 - 1.6*i + 1.8*j, -11 - 1.2*i - 2.4*j, 13];
      const position = { space: "worldMM", xyz: world };
      check(sample.sample(position, 0) === expected, "bad typed patient-space sample " + id);
      check(scalar.sample(position) === expected, "bad decoded DICOM scalar " + id);
      const stored = sample.locate(position).nearestStoredVoxel;
      check(stored[0] === i && stored[1] === j && stored[2] === 0, "typed landmark mismatch");
      // Negative x and y steps reflect the horizontal pixel order.
      const offset = 4 * (2 * (3 - i) + 3 * j * image.width);
      if (expected === null) {
        check(Number.isNaN(value) && volume.displayValue(value) === null, "padding became a number");
        check(image.data[offset + 3] === 0, "padding is not transparent");
      } else {
        check(value === expected, "presentation changed modality value");
        const fraction = Math.max(0, Math.min(1, (expected + 10) / 20));
        const level = n === 0 ? 1 - fraction : fraction;
        check(Math.abs(volume.displayValue(value) - level) < 1e-12, "wrong display polarity");
        check(image.data[offset + 3] === 255 && image.data[offset] === Math.min(255, Math.floor(level * 256)),
          "wrong displayed pixel " + id);
      }
    }
    check(sample.sample({ space: "storedVoxel", xyz: [1, 1, 0] }, 1) === null, "accepted extra frame");
    check(sample.sample({ space: "storedVoxel", xyz: [-1, 1, 0] }) === null, "sample outside the image");
  }
  // The first four words are 0xfffd through 0x0000. Interpret the middle
  // pair as padding before applying the slope of 2 and intercept of -7.
  for (const { bytes, first } of padding) {
    const volume = await loader({ dicom_source: buffer(bytes) });
    const image = createClassicImage(volume, { units: "mm" });
    for (const [i, value] of [first, null, null, -7].entries()) {
      const raw = volume.getIntensityValue(i, 0, 0);
      check(value === null ? Number.isNaN(raw) : raw === value, "classic padding or scaling");
      check(image.sample({ space: "storedVoxel", xyz: [i, 0, 0] }) === value, "typed padding or scaling");
    }
  }
  // Slices 1 and 2 round the in-plane geometry slightly differently from
  // slice 0. File order must never choose the patient transform or preset.
  for (const { shared, planes } of windows) {
    const inputs = planes.map(buffer);
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const volume = await loader({ dicom_source: order.map(i => inputs[i]) });
      const image = createClassicImage(volume, { units: "mm" });
      const [low, high] = shared ? [1100, 1300] : [1000, 2321];
      check((volume.dicom.window !== null) === shared && image.presentation.inverted &&
        volume.intensity_min === low && volume.intensity_max === high &&
        image.presentation.window.join() === [low, high].join(), "inconsistent stack window");
      for (let n = 0; n < 105; n++) {
        const i = n % 5, j = Math.floor(n / 5) % 7, k = Math.floor(n / 35);
        const raw = 1000 + 100*k + 10*j + i;
        const value = k === 1 ? 2*raw - 7 : raw;
        const { x, y, z } = volume.voxelToWorld(i, j, k);
        const xyz = [-10 - 2*i, -20 - 3*j, 30 + 4*k];
        check(x === xyz[0] && y === xyz[1] && z === xyz[2], "geometry changed with file order " + order);
        check(volume.data[n] === value && image.sample({ space: "worldMM", xyz }) === value,
          "window or ordering changed a quantitative sample");
        const level = 1 - Math.max(0, Math.min(1, (value - low) / (high - low)));
        check(volume.displayValue(value) === level, "wrong MONOCHROME1 stack level");
      }
    }
    check(inputs.every((bytes, k) => new Uint8Array(bytes).every((byte, i) => byte === planes[k][i])),
      "source bytes changed");
  }
  for (const [bytes, step] of depth) {
    const volume = await loader({ dicom_source: buffer(bytes) });
    check(volume.header.zspace.step === step, "single-slice display spacing");
  }
  // A 5 mm column step is exactly (-4, -3, 0) in RAS. The second stack
  // swaps X and Y and reverses the slice normal. The midpoint and its
  // immediate floating-point neighbours must select the same stored
  // columns in the classic viewer and both typed adapters.
  for (const { swap, planes } of oblique) {
    const volume = await loader({ dicom_source: planes.map(buffer) });
    const scalar = createClassicImage(volume, { units: "mm" });
    const sampler = loader.createSampler(volume, createVoxelGeometry);
    for (const k of [0, 1, 2]) {
      const z = 30 + (swap ? -4 : 4) * k;
      for (const [x, i] of [[-3, 1], [-3 + 2 ** -51, 0], [-3 - 2 ** -51, 1]]) {
        const xyz = swap ? [-5.5, x, z] : [x, -5.5, z];
        const position = { space: "worldMM", xyz };
        const value = 1000 + 100 * k + i;
        volume.setWorldCoords(...xyz);
        check(volume.getIntensityValue() === value && scalar.sample(position) === value &&
          sampler.sample(position) === value, "oblique midpoint at " + xyz);
      }
      for (const i of [0, 1]) {
        const point = volume.voxelToWorld(i, 0, k);
        const x = -1 - 4 * i, y = -4 - 3 * i;
        check(point.x === (swap ? y : x) && point.y === (swap ? x : y) && point.z === z,
          "oblique column centre shifted");
      }
    }
  }
  for (const bytes of invalidGeometry) await reject({ dicom_source: buffer(bytes) }, "DICOM_GEOMETRY");
  for (const bytes of invalidPixels) await reject({ dicom_source: buffer(bytes) }, "DICOM_PIXELS");
  // The first series has a malformed slope. A different selected series
  // must still load with its own values.
  const selection = { dicom_source: [buffer(invalidPixels[0]), buffer(stack[1])] };
  await reject({ ...selection, selectSeries: () => 0 }, "DICOM_PIXELS");
  check((await loader({ ...selection, selectSeries: () => 1 })).data[0] === 1000, "unselected malformed series");
  for (const bytes of unsupported) await reject({ dicom_source: buffer(bytes) }, "DICOM_UNSUPPORTED");
  await reject({ dicom_source: [buffer(stack[0]), buffer(windows[0].planes[0])] }, "DICOM_UNSUPPORTED");
  await reject({ dicom_source: [null] }, "DICOM_INPUT");
  // Truncate the preamble or metadata, or remove the whole Pixel Data tag.
  for (const length of [128, 150, 172, stack[0].length - 12 - 70]) {
    await reject({ dicom_source: buffer(stack[0]).slice(0, length) }, "DICOM_INPUT");
  }
  const scaled = await loader({ dicom_source: stack.map(buffer) });
  check(createClassicImage(scaled, { units: "mm" }).presentation.window.join() === "1000,2321",
    "no preset should use the whole series range");
  check(scaled.getIntensityValue(0, 0, 0) === 1000 && scaled.getIntensityValue(0, 0, 1) === 2193,
    "per-slice scaling incorrect");
  const binary = await loader({ dicom_source: buffer(threshold) });
  await checkPixels(createClassicImage(binary, { units: "mm" }), [1000, 1001], false, true);
  check(binary.displayValue(1000) === 0 && binary.displayValue(1001) === 1, "width-one threshold");
  // A decimal width-one threshold must be identical in the classic and
  // typed views. Reverse both in-plane axes without changing raster size.
  for (const { sign, bytes } of fractional) {
    const volume = await loader({ dicom_source: buffer(bytes) });
    const scalar = createClassicImage(volume, { units: "mm" });
    const point = [-10 - sign * 2.88, -20 - sign * 4.5, 30];
    volume.setWorldCoords(...point);
    check(volume.getIntensityValue() === -32 && scalar.sample({ space: "worldMM", xyz: point }) === -32,
      "fractional spacing or negative slope");
    check(volume.displayValue(-0.3) === 0 && volume.displayValue(0) === 1 &&
      scalar.presentation.window.every(value => value === -0.3), "decimal threshold");
    const slice = volume.slice("zspace", 0);
    volume.color_map = BrainBrowser.createColorMap(gray, { scale: 255 });
    for (const [zoom, width, height] of [[1, 3, 5], [0.01, 1, 1], [1 / 0.72, 5, 7], [4, 14, 21]]) {
      const image = volume.getSliceImage(slice, zoom);
      check(image.width === width && image.height === height, "reflected raster extent");
      if (zoom === 4) {
        // The first two stored samples are 0 and -0.5 after rescaling.
        const row = sign === 1 ? 0 : 20;
        const pixel = x => image.data[4 * (row * width + x)];
        check(pixel(sign === 1 ? 13 : 0) === 255 && pixel(sign === 1 ? 9 : 3) === 0, "threshold pixels");
      }
    }
  }
  await reject({ dicom_source: buffer(enhanced) }, "DICOM_UNSUPPORTED");
  await reject({ dicom_source: gap.map(buffer) }, "DICOM_GEOMETRY");

  // Missing or verbose parsers fail before touching patient metadata.
  const dependency = window.daikon;
  const verbose = dependency.Parser.verbose;
  try {
    window.daikon = undefined;
    await reject({ dicom_file: files[0] }, "DICOM_DEPENDENCY");
    window.daikon = dependency;
    dependency.Parser.verbose = true;
    await reject({ dicom_file: files[0] }, "DICOM_INPUT");
  } finally {
    window.daikon = dependency;
    dependency.Parser.verbose = verbose;
  }
  // Daikon can inflate deflated datasets inside parse(). Reject them earlier.
  const parse = daikon.Parser.prototype.parse;
  let calls = 0;
  daikon.Parser.prototype.parse = () => { calls++; throw new Error("TESTONLY-parser"); };
  try {
    for (const bytes of compressed) await reject({ dicom_source: buffer(bytes) }, "DICOM_UNSUPPORTED");
    check(calls === 0, "compressed input reached parser");
    await reject({ dicom_file: files[0] }, "DICOM_INPUT");
  } finally {
    daikon.Parser.prototype.parse = parse;
  }

  const early = new AbortController();
  early.abort("TESTONLY-reason");
  await reject({ ...options, signal: early.signal }, "DICOM_ABORTED");
  const reading = new AbortController();
  const readingResult = reject({ ...options, signal: reading.signal }, "DICOM_ABORTED");
  reading.abort();
  await readingResult;

  // The 35-sample plane needs 70 decoded bytes and 140 bytes for source RGBA.
  const plane = daikon.Series.parseImage(new DataView(buffer(stack[1])));
  const request = { dicom_source: { images: [plane] }, maxBytes: 70 };
  const limited = await loader(request);
  await reject({ ...request, maxBytes: 69 }, "DICOM_LIMIT");
  const slice = limited.slice("zspace", 0);
  function rejectDisplay(zoom, code) {
    try { limited.getSliceImage(slice, zoom); }
    catch (error) { check(error.code === code, "expected display error " + code); return; }
    throw new Error("Expected " + code);
  }
  rejectDisplay(1, "DICOM_DISPLAY");
  limited.color_map = BrainBrowser.createColorMap(gray, { scale: 255 });
  rejectDisplay(0, "DICOM_LIMIT");
  rejectDisplay(1, "DICOM_LIMIT");
  rejectDisplay(0.01, "DICOM_LIMIT"); // Even a 1×1 raster needs the source colour buffer.

  // Simulate an already parsed large plane. The CPU loop must yield to abort.
  plane.getRows = plane.getCols = () => 1024;
  plane.getPixelData = () => ({ value: new DataView(new ArrayBuffer(2 * 1024 * 1024)) });
  const decoding = new AbortController();
  setTimeout(() => decoding.abort(), 0);
  await reject({ dicom_source: { images: [plane] }, signal: decoding.signal }, "DICOM_ABORTED");

  const events = [];
  const release = BrainBrowser.events.addEventListener("error", ({ code, message }) => events.push({ code, message }));
  try {
    let completed = 0;
    const choose = () => { throw new Error("TESTONLY-selector"); };
    await loader({ ...options, selectSeries: choose }, () => completed++);
    privateData(events);
    check(events.length === 1 && events[0].code === "DICOM_INPUT", "missing sanitized error");
    const waiting = new AbortController();
    await loader({ ...options, signal: waiting.signal, selectSeries() {
      queueMicrotask(() => waiting.abort("TESTONLY-cancel"));
      return new Promise(() => {});
    } }, () => completed++);
    // A selection hook can cancel the request before returning its promise.
    // A signal aborted before registration never fires a second time.
    const during = new AbortController();
    const add = during.signal.addEventListener.bind(during.signal);
    let stale = 0;
    during.signal.addEventListener = (...args) => {
      if (during.signal.aborted) stale++;
      return add(...args);
    };
    await reject({ ...options, signal: during.signal, selectSeries() {
      during.abort();
      return new Promise(() => {});
    } }, "DICOM_ABORTED");
    check(stale === 0, "registered an abort handler after cancellation");
    const closing = new AbortController();
    await reject({ ...options, signal: closing.signal, selectSeries() {
      closing.abort();
      throw new Error("TESTONLY-dialog-closed");
    } }, "DICOM_ABORTED");
    const superseded = new AbortController();
    const pending = loader({ dicom_source: [], signal: superseded.signal }, () => completed++);
    superseded.abort();
    await pending;
    // The host can replace the scan between constructing the volume and
    // publishing it. Factory failures must also keep private details local.
    const viewer = BrainBrowser.VolumeViewer;
    const create = viewer.createVolume;
    const built = new AbortController();
    try {
      viewer.createVolume = (...args) => {
        const volume = create(...args);
        queueMicrotask(() => built.abort());
        return volume;
      };
      await loader({ dicom_file: files[0], signal: built.signal }, () => completed++);
      check(built.signal.aborted, "did not reach volume construction");
      viewer.createVolume = () => ({
        saveOriginAndTransform() { throw new Error("TESTONLY-host"); }
      });
      await reject({ dicom_file: files[0] }, "DICOM_INPUT");
    } finally {
      viewer.createVolume = create;
    }
    check(!completed && events.length === 1, "callback or error after cancellation");
    const replacement = new AbortController();
    const replace = BrainBrowser.events.addEventListener("error", () => replacement.abort());
    try {
      await loader({ dicom_source: [], signal: replacement.signal, onError: () => completed++ }, () => completed++);
      check(!completed && events.length === 2, "stale DICOM retry after a global error listener replaced the load");
    } finally {
      replace();
    }
  } finally {
    release();
  }
  return gpuChecks;
}

module.exports = async function verifyPilot(page) {
  let disclosure = false;
  const watch = message => { if (/TESTONLY|302719010001234567890/i.test(message.text())) disclosure = true; };
  page.on("console", watch);
  await page.route(/^https:\/\/geometry\.test\/(?:geometry|viewer)\/[\w-]+\.mjs$/, route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    return route.fulfill({ path: join(__dirname, "../../build", file),
      contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" } });
  });
  let rays;
  try {
    const implicit = { transferSyntax: "1.2.840.10008.1.2" };
    const high = { unsigned: true, base: 65533, padding: [65534, 65535], scaled: true };
    const preset = [1200.5, 201];
    const mono = { photometric: "MONOCHROME1", shape: "INVERSE", voi: "LINEAR", window: preset };
    rays = await page.evaluate(pilot, {
      generated: [1, 2].map(n => Array.from(readFileSync(join(__dirname, "mono" + n + ".dcm")))),
      padding: [{ ...high, ...implicit }, high, { ...implicit, base: -3, padding: [-2, -1], scaled: true }]
        .map(options => ({ bytes: Array.from(phantom(0, options)), first: options.unsigned ? 131059 : -13 })),
      windows: [["1200.5\\1100", "201\\51"], [1200.5, 199], [1201.5, 201], null].map((window, n) => ({
        shared: n === 0, planes: [
          Array.from(phantom(0, { ...mono, slope: "+1.0E+0", spacing: ["3.", ".2e1"] })),
          Array.from(phantom(1, { ...mono, window, scaled: true, spacing: [3, 2.00008] })),
          Array.from(phantom(2, { ...mono, orientation: [1, 0.00004, 0, -0.00004, 1, 0] }))
        ]
      })),
      depth: [[{ gap: null, thickness: 2.5 }, 2.5], [{ gap: null, thickness: null }, 1]]
        .map(([options, step]) => [Array.from(phantom(0, options)), step]),
      oblique: [false, true].map(swap => ({ swap, planes: [2, 0, 1].map(k => Array.from(phantom(k, {
        ...(swap && implicit), spacing: [1, 5],
        orientation: swap ? [.6, .8, 0, .8, -.6, 0] : [.8, .6, 0, -.6, .8, 0],
        position: swap ? [4, 1, 30 - 4 * k] : [1, 4, 30 + 4 * k]
      }))) })),
      invalidGeometry: [{ rows: 0 }, { columns: 0 }, { frames: 0 }, { frames: "1.9" },
        { ...implicit, position: [10, 20, "30X"] }, { spacing: ["3mm", 2] },
        { gap: "bad" }, { gap: null, thickness: "bad" }, { spacing: [3, 1e-15] },
        { orientation: [1, 0, 0, 0, "1.0X", 0] }, { gap: 0 }]
        .map(options => Array.from(phantom(0, options))),
      unsupported: [{ voi: "SIGMOID" }, { voi: "LINEAR_EXACT" }, { shape: "INVERSE" },
        { ...mono, shape: "IDENTITY" }].map(options => Array.from(phantom(0, options))),
      invalidPixels: [{ series: 2, slope: "2X" }, { ...high, ...implicit, bits: 12 },
        { ...high, ...implicit, padding: [65535, 65534] },
        { ...high, paddingVR: "SS", padding: [-2, -1] }, { padding: [1000, 1064] },
        { window: ["40\\60", 10] }, { window: ["40\\60", "10\\0"] }, { window: [41, "10mm"] },
        { intercept: "1\\2" }, { ...implicit, slope: "1.5x" },
        { window: [10, 0] }, { window: [1e20, 2] }, { slope: 0 }, { slope: 1e308 }, { pixelBytes: 68 }]
        .map(options => Array.from(phantom(0, options))),
      stack: [Array.from(phantom(1, { scaled: true })), Array.from(phantom(0))],
      gap: [Array.from(phantom(0)), Array.from(phantom(2))],
      threshold: Array.from(phantom(0, { window: [1000.5, 1] })),
      fractional: [1, -1].map(sign => ({ sign, bytes: Array.from(phantom(0, {
        spacing: [0.75, 0.72], orientation: [sign, 0, 0, 0, sign, 0],
        base: 2, slope: -0.5, intercept: 1, window: [0.2, 1]
      })) })),
      enhanced: Array.from(phantom(0, { sopClass: "1.2.840.10008.5.1.4.1.1.2.1" })),
      compressed: ["1.2.840.10008.1.2.1.99", "1.2.840.10008.1.2.4.50"].map(transferSyntax =>
        Array.from(phantom(0, { transferSyntax })))
    });
  } finally {
    page.off("console", watch);
  }
  if (disclosure) throw new Error("Synthetic identifier in DICOM console output");
  console.log("DICOM pydicom, presentation, selection, bounds, cancellation, session, finding and PNG privacy passed.",
    rays ? rays + " WebGL2 rays." : "WebGL2 unavailable.");
};
