// SPDX-License-Identifier: AGPL-3.0-or-later
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const phantom = require("./phantom.cjs");

async function pilot({ generated, threshold, invalidWindow, compressed, enhanced, stack, gap }) {
  const { createVoxelGeometry } = await import("https://geometry.test/voxel-geometry.mjs");
  const loader = BrainBrowser.VolumeViewer.volume_loaders.dicom;
  const buffer = bytes => Uint8Array.from(bytes).buffer;
  const files = generated.map((bytes, i) => new File([buffer(bytes)], "TESTONLY-" + i + ".dcm"));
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

  await reject(options, "DICOM_SERIES");
  await reject({ ...options, maxFiles: 1 }, "DICOM_LIMIT");
  await reject({ ...options, maxBytes: files[0].size + files[1].size - 1 }, "DICOM_LIMIT");
  await reject({ ...options, selectSeries: () => 2 }, "DICOM_SERIES");
  const gray = Array.from({ length: 256 }, (_, i) => [i/255, i/255, i/255].join(" ")).join("\n");
  for (let n = 0; n < 2; n++) {
    const volume = await loader({ ...options, async selectSeries(choices) {
      check(JSON.stringify(choices) === "[[0],[1]]", "unexpected series groups");
      check(Object.isFrozen(choices) && choices.every(Object.isFrozen), "mutable selection");
      return n;
    } });
    const sample = loader.createSampler(volume, createVoxelGeometry);
    const values = [null, null, -15, -9, -5, -1, 1, 5, 9, 11, 13, 15];
    check(volume.header.voxel_min === -15 && volume.header.voxel_max === 15, "padding changed data range");
    check(volume.intensity_min === -10 && volume.intensity_max === 10, "incorrect LINEAR window");
    check(volume.dicom.photometric === "MONOCHROME" + (n + 1), "wrong selected series");
    privateData([volume.header, volume.dicom, sample]);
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
  }
  const scaled = await loader({ dicom_source: stack.map(buffer) });
  check(scaled.getIntensityValue(0, 0, 0) === 1000 && scaled.getIntensityValue(0, 0, 1) === 2193,
    "per-slice scaling incorrect");
  const binary = await loader({ dicom_source: buffer(threshold) });
  check(binary.displayValue(1000) === 0 && binary.displayValue(1001) === 1, "width-one threshold");
  await reject({ dicom_source: buffer(invalidWindow) }, "DICOM_PIXELS");
  await reject({ dicom_source: buffer(enhanced) }, "DICOM_UNSUPPORTED");
  await reject({ dicom_source: gap.map(buffer) }, "DICOM_GEOMETRY");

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

  // Simulate an already parsed large plane. The CPU loop must yield to abort.
  const plane = daikon.Series.parseImage(new DataView(buffer(stack[1])));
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
    check(!completed && events.length === 1, "callback or error after cancellation");
  } finally {
    release();
  }
}

module.exports = async function verifyPilot(page) {
  let disclosure = false;
  const watch = message => { if (/TESTONLY|302719010001234567890/i.test(message.text())) disclosure = true; };
  page.on("console", watch);
  try {
    await page.evaluate(pilot, {
      generated: [1, 2].map(n => Array.from(readFileSync(join(__dirname, "mono" + n + ".dcm")))),
      stack: [Array.from(phantom(1, { scaled: true })), Array.from(phantom(0))],
      gap: [Array.from(phantom(0)), Array.from(phantom(2))],
      threshold: Array.from(phantom(0, { window: [1000.5, 1] })),
      invalidWindow: Array.from(phantom(0, { window: [10, 0] })),
      enhanced: Array.from(phantom(0, { sopClass: "1.2.840.10008.5.1.4.1.1.2.1" })),
      compressed: ["1.2.840.10008.1.2.1.99", "1.2.840.10008.1.2.4.50"].map(transferSyntax =>
        Array.from(phantom(0, { transferSyntax })))
    });
  } finally {
    page.off("console", watch);
  }
  if (disclosure) throw new Error("Synthetic identifier in DICOM console output");
  console.log("DICOM pydicom reference, display, series selection, bounds, cancellation and privacy passed");
};
