// Evaluate the candidate DICOM loader in a browser without reading any imaging files.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const phantom = require("./phantom.cjs");

const sources = [
  "brainbrowser.js", "core/tree-store.js", "lib/config.js", "lib/utils.js",
  "lib/events.js", "lib/pako.js", "lib/loader.js", "lib/daikon.js",
  "volume-viewer.js", "volume-viewer/lib/utils.js",
  "volume-viewer/volume-loaders/minc.js", "volume-viewer/volume-loaders/dicom.js"
];

const cases = {
  single: [phantom(0)],
  axial: [2, 0, 1].map(i => phantom(i)),
  descending: [2, 0, 1].map(i => phantom(i, { descending: true })),
  signed: [2, 0, 1].map(i => phantom(i, { signed: true })),
  scaled: [2, 0, 1].map(i => phantom(i, { scaled: true })),
  sagittal: [2, 0, 1].map(i => phantom(i, { sagittal: true })),
  sagittalScaled: [2, 0, 1].map(i => phantom(i, { sagittal: true, scaled: true })),
  mixed: [phantom(0), phantom(0, { series: 2 })],
  reversed: [phantom(0, { series: 2 }), phantom(0)]
};

async function inspect({ name, input, memory }) {
  const files = input.map((data, i) => new File(
    [Uint8Array.from(atob(data), c => c.charCodeAt(0))], i + ".dcm"
  ));
  const volume = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("DICOM loader timeout")), 5000);
    BrainBrowser.VolumeViewer.volume_loaders.dicom({
      dicom_file: files.length === 1 ? files[0] : files
    }, result => {
      clearTimeout(timer);
      if (memory) debugger; // Final sample before the analytical checks allocate anything.
      resolve(result);
    });
  });
  const order = volume.header.order;
  const size = order.map(axis => volume.header[axis].space_length);
  const values = [];
  const first = [];
  let mismatches = 0;
  const compareAxial = order.join() === "xspace,yspace,zspace" && !["mixed", "reversed"].includes(name);
  const compareSagittal = order.join() === "yspace,zspace,xspace" && name.startsWith("sagittal");
  const expectedStored = new Set();
  let sampleErrors = 0;
  let landmark;
  for (let k = 0; k < size[2]; k++) {
    for (let j = 0; j < size[1]; j++) {
      for (let i = 0; i < size[0]; i++) {
        const value = volume.getIntensityValue(i, j, k);
        values.push(value);
        // In the axial phantom, increasing i and j move right and anterior.
        // DICOM column and row indices therefore decrease from 4 and 6.
        if (compareAxial) {
          const raw = (name === "signed" ? -1000 : 1000) + 100 * k + 10 * (6 - j) + (4 - i);
          expectedStored.add(raw);
          const expected = name === "scaled" ? 2 * raw - 7 : raw;
          if (value !== expected) sampleErrors++;
        }
        // In a positive YZX frame, sagittal i, j, k advance anterior,
        // superior, right. The phantom's columns and slices run in reverse.
        if (compareSagittal) {
          const raw = 1000 + 100 * (2 - k) + 10 * j + (4 - i);
          expectedStored.add(raw);
          const expected = name === "sagittalScaled" ? 2 * raw - 7 : raw;
          if (value !== expected) sampleErrors++;
        }
        if (i === 0 && j === 0) first.push(value);
        const { x, y, z } = volume.voxelToWorld(i, j, k);
        const back = volume.worldToVoxel(x, y, z);
        if (i !== back.i || j !== back.j || k !== back.k) mismatches++;
        if (value === 1021) landmark = [x, y, z];
      }
    }
  }
  const observed = new Set(values);
  return {
    inputBytes: files.reduce((sum, file) => sum + file.size, 0), voxelBytes: volume.data.byteLength,
    order: order.map(a => a[0]).join(""), size, first,
    distinct: observed.size, zeros: values.filter(v => v === 0).length,
    missingStored: expectedStored.size ? [...expectedStored].filter(v => !observed.has(v)).length : undefined,
    landmark, mismatches,
    valueErrors: compareAxial || compareSagittal ? sampleErrors : undefined
  };
}

// Polling can miss an entire synchronous decode. Pause at function entries
// in the original scripts, including each file read and the output allocation.
async function measure(page, task, images) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Debugger.enable");
  const points = new Map();
  for (const [phase, expression] of Object.entries({
    baseline: "BrainBrowser.VolumeViewer.volume_loaders.dicom",
    parse: "daikon.Series.parseImage",
    allocate: "BrainBrowser.VolumeViewer.utils.extractNativeDicomData",
    normalize: "BrainBrowser.VolumeViewer.utils.normalizeVolumeCoordinates"
  })) {
    const { result } = await cdp.send("Runtime.evaluate", { expression });
    const { breakpointId } = await cdp.send("Debugger.setBreakpointOnFunctionCall", { objectId: result.objectId });
    points.set(breakpointId, phase);
  }
  const samples = [];
  let failure;
  cdp.on("Debugger.paused", async ({ hitBreakpoints = [] }) => {
    try {
      const phase = hitBreakpoints.length ? points.get(hitBreakpoints[0]) : "callback";
      const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
      assert([usedSize, backingStorageSize].every(Number.isSafeInteger), "Missing Chromium memory counters");
      samples.push({ phase, heapBytes: usedSize, backingBytes: backingStorageSize });
    } catch (error) {
      failure ??= error;
    } finally {
      await cdp.send("Debugger.resume");
    }
  });
  await cdp.send("HeapProfiler.collectGarbage");
  const result = await task();
  if (failure) throw failure;
  assert.deepEqual(samples.map(s => s.phase),
    ["baseline", ...images.map(() => "parse"), "allocate", "normalize", "callback"]);
  const peak = key => Math.max(...samples.map(s => s[key]));
  result.inputSha256 = createHash("sha256").update(Buffer.concat(images)).digest("hex");
  result.memory = { samples, peakHeapBytes: peak("heapBytes"), peakBackingBytes: peak("backingBytes") };
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const headerStrides = args.includes("--header-strides");
  const memory = args.includes("--memory");
  const [sourceRoot, override] = args.filter(arg => arg !== "--header-strides" && arg !== "--memory");
  if (!sourceRoot) throw new Error("Expected src/brainbrowser directory and optional minc.js override");
  const browser = await chromium.launch();
  try {
    const hash = createHash("sha256");
    const scripts = sources.map(name => {
      const path = override && name.endsWith("/minc.js") ? override : join(sourceRoot, name);
      let content = readFileSync(path, "utf8");
      // Reproduce the offset experiment in memory without editing the candidate.
      if (headerStrides && name.endsWith("/dicom.js")) {
        for (const [index, axis] of ["x", "y", "z"].entries()) {
          const term = `${axis}_idx * header.${axis}space.offset`;
          if (content.split(term).length !== 2) throw new Error("Unexpected stride expression");
          content = content.replace(term, `${axis}_idx * header[header.order[${index}]].offset`);
        }
      }
      hash.update(content);
      return content;
    });
    const results = {};
    let page;
    for (const [name, images] of Object.entries(cases)) {
      if (!page || memory) {
        await page?.close();
        page = await browser.newPage();
        await page.route("**/*", route => route.abort());
        page.on("pageerror", error => { console.error(error.message); process.exitCode = 1; });
        for (const content of scripts) await page.addScriptTag({ content });
      }
      const input = images.map(b => b.toString("base64"));
      const run = () => page.evaluate(inspect, { name, input, memory });
      results[name] = memory ? await measure(page, run, images) : await run();
    }
    console.log(JSON.stringify({ browser: browser.version(), headerStrides, inverseOverride: Boolean(override), sha256: hash.digest("hex"), results }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
