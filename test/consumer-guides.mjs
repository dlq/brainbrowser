// SPDX-License-Identifier: AGPL-3.0-or-later
// Run the published code blocks as ES modules in an app where the viewer
// is installed but the separate geometry archive is deliberately absent.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import nifti from "./nifti1-fixture.js";
import dicom from "./dicom/phantom.cjs";
import { mghFixture } from "./mgh-fixture.mjs";
import { sample } from "../examples/consumer/sample.mjs";

function blocks(name) {
  const source = readFileSync("docs/" + name + ".md", "utf8");
  return [...source.matchAll(/^```js\n([\s\S]*?)\n```$/gm)].map(match => match[1]);
}

export async function checkMeasurementGuides(dir) {
  // A 1 mm RAS grid. Stored voxel (i,j,k) in frame t has the known
  // intensity i + 10j + 100k + 1000t. No external images or HTTP required.
  const unit = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
  const dimensions = [48, 48, 48];
  const bytes = new Uint8Array(nifti(dimensions, [1, 1, 1], 2, unit, (x, y, z, t) => x + 10 * y + 100 * z + 1000 * t));
  const volume = {
    type: "nifti", data: new Int16Array(bytes.buffer, 352),
    header: { time: { space_length: 2 }, nifti: {
      dimensions, xyztUnits: 10, sform: { code: 1, matrix: unit }, qform: { code: 0, qfac: 1 }
    } }
  };
  const archive = gzipSync(bytes);
  const etag = '"example"';
  const range = data => async (url, { headers }) => {
    assert.equal(headers["If-Match"], etag);
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range);
    return new Response(data.slice(+start, +end + 1), {
      status: 206, headers: { ETag: etag, "Content-Range": "bytes " + start + "-" + end + "/" + data.length }
    });
  };

  const fixture = join(dir, "fixture.mjs");
  writeFileSync(fixture, "export const hostInputs = new Map();\n");
  const { hostInputs } = await import(pathToFileURL(fixture));
  let count = 0;
  // Bind only the inputs a host would supply. Each guide runs verbatim,
  // including static imports, in the same order as the text.
  async function run(file, source, inputs, outputs) {
    const path = join(dir, file + ".mjs");
    count += source.length;
    const logs = [];
    hostInputs.set(file, { ...inputs, console: { log: (...args) => logs.push(args) } });
    const keys = [...Object.keys(inputs), "console"].join(", ");
    writeFileSync(path, `import { hostInputs } from "./fixture.mjs";
const { ${keys} } = hostInputs.get("${file}");
${source.join("\n")}
export { ${outputs} };
`);
    return { ...await import(pathToFileURL(path)), logs };
  }

  const affine = await run("affine", blocks("formats/nifti-affine"), {}, "point");
  assert.deepEqual(affine.point.worldMM, [-107, -16, -12]);
  const codec = await run("codec", blocks("formats/nifti-codec"), { bytes }, "image, firstValue, value");
  assert.deepEqual([codec.firstValue, codec.value], [0, 1000]);
  const image = codec.image;
  const inspection = await run("inspection", blocks("guides/inspection"), {
    reference: image, early: image, late: image, referenceToLate: unit
  }, "bin, selected, rows, aligned");
  assert.deepEqual([inspection.selected.frame, inspection.selected.time, inspection.bin.min.frame], [4099, 3074.25, 4101]);
  assert.deepEqual(inspection.rows.map(row => row.value), [4472, 5472]);
  assert.deepEqual(inspection.aligned.map(row => row.sourceFrame), [2, 0, 1]);
  const deformation = await run("deformation", blocks("guides/deformation"), {
    imageA: image, imageB: image
  }, "point, report");
  assert.deepEqual(deformation.point, [0.25, 0.5, 0.5]);
  assert.ok(Math.abs(deformation.report.meanMM - 0.15) < 1e-10);

  const sourceA = { id: "phantom-a", revision: "1" };
  const review = blocks("guides/review");
  assert.equal(review.length, 4);
  const finding = await run("finding", review.slice(0, 1), {
    volume, host: { resolve: () => ({ volume, source: sourceA }) }
  }, "verified");
  assert.equal(finding.verified.value, 1034);
  const paired = await run("paired", review.slice(1), {
    sourceA, sourceB: { id: "b", revision: "1" }, labelSource: { id: "labels", revision: "1" },
    reference: image, candidate: image, labels: image
  }, "reopened, delta");
  assert.deepEqual([paired.reopened.a.value, paired.reopened.b.value], [34, 1034]);
  assert.equal(paired.delta.data[96 * 193 + 130], 0);

  const vertices = [2, 3, 1], thickness = [1.75];
  const surface = await run("surface", blocks("guides/surface-link"), {
    image, vertices, thickness, mesh: { vertices }, intensity: { values: thickness },
    vertexLabels: ["A"], originalVertexID: 0, frame: 1, surfaceToWorld: unit,
    showReadout: (label, scalar, value) => assert.deepEqual([label, scalar, value], ["A", 1.75, 1132]),
    showUnavailable: assert.fail,
    moveVolumeCursor: xyz => assert.deepEqual(xyz, [2, 3, 1]),
    highlightVertex: id => assert.equal(id, 0)
  }, "checked, match");
  assert.equal(surface.match.vertex, 0);
  assert.equal(surface.checked.volume.value, 1132);

  const progressive = blocks("formats/progressive");
  assert.equal(progressive.length, 6);
  const lifetime = new AbortController();
  const loaded = await run("select-slice", [progressive[0], progressive[2]], {
    file: new Blob([bytes])
  }, "image");
  const anchor = { space: "storedVoxel", xyz: [1, 2, 3] };
  assert.deepEqual(loaded.logs.map(([value]) => value), [1000, 0]);
  assert.equal(loaded.image.sample(anchor, 1), 1321);
  const snapshot = await run("snapshot", [progressive[1]], {
    etag, lifetime, size: bytes.length, url: "fixture", fetch: range(bytes)
  }, "");
  assert.deepEqual(snapshot.logs, [[0, 321]]);
  const gzip = await run("gzip", [progressive[3]], {
    compressed: new Blob([archive]).stream(), controller: lifetime
  }, "image");
  assert.equal(gzip.image.sample(anchor, 1), 1321);

  hostInputs.clear();
  console.log(count + " guide blocks passed in a viewer-only host");
}

// Use the installed types, then run the compiled snippets against genuine
// decoders. The browser and plugin see only a tiny in-memory test dataset.
export async function checkFormatGuides(browser, dir) {
  const ts = path => readFileSync("docs/" + path + ".md", "utf8").split("```ts\n")[1].split("\n```")[0];
  writeFileSync(join(dir, "formats.mts"), `
const element = document.querySelector("main")!;
const file = new File([new Uint8Array([${mghFixture()}])], "fixture.mgh");
const vertices = [3, -10, 6], thickness = [1], vertexID = 0;
${ts("formats/mgh")}
${ts("guides/cutaway")}
export { viewer, point, active };
`);
  execFileSync(process.execPath, [resolve("test/node_modules/typescript/bin/tsc"),
    "--strict", "--module", "nodenext", "--target", "es2022", "formats.mts"], { cwd: dir, stdio: "inherit" });

  const samples = blocks("formats/dicom");
  assert.equal(samples.length, 4);
  const progressive = blocks("formats/progressive");
  const bytes = sample();
  const archive = gzipSync(bytes);
  const etag = '"scan"';
  const index = {
    etag, compressedSize: archive.length, members: [{ compressedBytes: archive.length, decodedBytes: bytes.length }]
  };
  const streaming = `
import { createViewer } from "@brainbrowser/viewer";
const viewer = createViewer(document.querySelector("main"));
const url = "./scan.nii.gz";
${progressive[4]}
const first = viewer.selection.value;
const index = ${JSON.stringify(index)};
const signal = new AbortController().signal;
${progressive[5]}
await viewer.setFrame(3);
const last = viewer.selection.value;
viewer.dispose();
export { first, last };
`;
  const plugin = `
import { createViewer } from "@brainbrowser/viewer";
const input = { files: [new File([new Uint8Array([${new Uint8Array(dicom(0))}])], "test.dcm")] };
const x = -10, y = -20, z = 30;
const viewer = createViewer(document.querySelector("aside"));
${samples.slice(1).join("\n")}

async function loadClassic() {
  const viewer = await new Promise(resolve => BrainBrowser.VolumeViewer.start("classic", resolve));
  const map = new File(["0 0 0\\n1 1 1\\n"], "grey.txt");
  await new Promise(resolve => viewer.loadDefaultColorMapFromFile({ value: map.name, files: [map] }, "#ff0000", resolve));
  ${samples[0]}
  return viewer;
}
const classic = await loadClassic();
export { viewer, classic, modalityValue, value };
`;
  const modules = {
    "formats.mjs": join(dir, "formats.mjs"),
    "classic.js": "build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js",
    "daikon.js": "test/node_modules/daikon/release/current/daikon-min.js",
    "dicom.js": "src/plugins/dicom.js"
  };
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    const base = "https://formats.test/";
    await page.route("**/*", route => {
      if (!route.request().url().startsWith(base)) return route.abort();
      const file = route.request().url().slice(base.length);
      if (!file) return route.fulfill({ contentType: "text/html", body: `<!doctype html>
        <script type="importmap">{"imports":{
          "@brainbrowser/viewer":"./viewer/index.mjs",
          "@brainbrowser/viewer/geometry":"./geometry/index.mjs",
          "@brainbrowser/viewer/volume3d":"./viewer/volume3d.mjs"
        }}</script>
        <script src="classic.js"></script><script src="daikon.js"></script><script src="dicom.js"></script>
        <main></main><aside></aside><div id="classic"></div>` });
      if (file === "plugin.mjs") return route.fulfill({ contentType: "text/javascript", body: plugin });
      if (file === "stream.mjs") return route.fulfill({ contentType: "text/javascript", body: streaming });
      if (file === "scan.nii.gz") {
        const headers = route.request().headers();
        if (!headers.range) return route.fulfill({ body: archive });
        const range = "0-" + (archive.length - 1);
        if (headers["if-match"] !== etag || headers.range !== "bytes=" + range) return route.abort();
        return route.fulfill({
          status: 206, body: archive, headers: { ETag: etag, "Content-Range": "bytes " + range + "/" + archive.length }
        });
      }
      if (Object.hasOwn(modules, file)) return route.fulfill({ path: modules[file] });
      if (/^(viewer|geometry)\/[\w-]+\.mjs$/.test(file)) {
        return route.fulfill({ path: join(dir, "node_modules/@brainbrowser/viewer/dist", file) });
      }
      return route.abort();
    });
    await page.goto(base);
    const result = await page.evaluate(async () => {
      const { viewer, point } = await import("./formats.mjs");
      const expected = [point.value, viewer.selection.value];
      viewer.dispose();
      const { first, last } = await import("./stream.mjs");
      const plugin = await import("./plugin.mjs");
      return [...expected, first, last, plugin.modalityValue, plugin.value, plugin.viewer.selection.value];
    });
    assert.deepEqual(result, [-60, -60, 144, 192, 1000, 1000, 1032]);
    await page.locator("#classic canvas").first().waitFor({ state: "attached", timeout: 5000 });
    assert.deepEqual(errors, []);
    console.log("MGH, cutaway, progressive and DICOM browser guides passed");
  } finally {
    await page.close();
  }
}
