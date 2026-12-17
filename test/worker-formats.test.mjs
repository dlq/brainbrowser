// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, Script } from "node:vm";
import { deflateSync, gzipSync } from "node:zlib";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const workers = ["../src/brainbrowser/workers/", `../build/brainbrowser-${version}/workers/`].map(path => {
  const directory = new URL(path, import.meta.url);
  const script = file => new Script(readFileSync(new URL(file, directory), "utf8"), { filename: file });
  return { gifti: script("gifti.worker.js"), mniobj: script("mniobj.worker.js"), reader: script("gifti-reader.js") };
});

// Require the checked-in browser workers and source to return identical data.
async function parse(format, data, options = {}) {
  const results = await Promise.all(workers.map(build => run(build, format, data, options)));
  assert.deepEqual(results[1], results[0]);
  return results[0];
}

// Run one worker message per context and exercise the actual transfer list.
async function run(build, format, data, options) {
  let receive, result;
  const port = createContext({
    atob, ReadableStream, DecompressionStream,
    addEventListener(name, callback) { assert.equal(name, "message"); receive = callback; },
    importScripts(path) {
      assert.equal(path, "workers/gifti-reader.js");
      build.reader.runInContext(port);
    },
    postMessage(message, transfer = []) {
      assert.equal(result, undefined);
      result = structuredClone(message, { transfer });
    }
  });
  port.self = port;
  build[format].runInContext(port);
  await receive({ data: { data, options, url: "workers/" } });
  assert.ok(result);
  return result;
}

const vertices = [0, 0, 0, 1.25, 0, 0, 0, -2, 0, 0, 0, .5];
const triangles = [2, 0, 1, 0, 3, 2];
const scalar = [-2.5, 0, .5, 12.25];

function array(intent, values, options = {}) {
  const integer = intent === "TRIANGLE";
  const scalar = intent === "SHAPE";
  const order = options.columns ? "ColumnMajorOrder" : "RowMajorOrder";
  const width = scalar ? 1 : 3;
  const dimensions = scalar ? 'Dimensionality="1"' : 'Dimensionality="2" Dim1="3"';
  const count = options.count ?? values.length / width;
  const encoding = options.encoding ?? "ASCII";
  const data = options.columns ? values.map((_, n) => values[(n % count) * width + Math.floor(n / count)]) : values;
  let text = data.join(" ");
  if (encoding !== "ASCII") {
    const bytes = Buffer.alloc(data.length * 4);
    const write = "write" + (integer ? "Int32" : "Float") + (options.big ? "BE" : "LE");
    data.forEach((value, index) => bytes[write](value, 4 * index));
    const pack = options.gzip ? gzipSync : deflateSync;
    const raw = encoding === "GZipBase64Binary" ? pack(bytes) : bytes;
    text = raw.toString("base64").match(/.{1,12}/g).join("\n");
  }
  return `<DataArray Intent="NIFTI_INTENT_${intent}" DataType="NIFTI_TYPE_${integer ? "INT32" : "FLOAT32"}"
    ArrayIndexingOrder="${order}" ${dimensions} Dim0="${count}" Encoding="${encoding}"
    Endian="${options.big ? "BigEndian" : "LittleEndian"}"><Data>${text}</Data></DataArray>`;
}

function xml(...arrays) {
  return `<GIFTI Version="1.0" NumberOfDataArrays="${arrays.length}">${arrays.join("")}</GIFTI>`;
}

function gifti(...arrays) {
  return parse("gifti", xml(...arrays));
}

for (const options of [{ encoding: "ASCII" }, { encoding: "GZipBase64Binary" },
  { encoding: "GZipBase64Binary", gzip: true, columns: true, big: true },
  { encoding: "Base64Binary", columns: true, big: true }]) {
  const name = options.gzip ? "gzip" : options.encoding;
  test("GIFTI " + name + " preserves point IDs and triangle winding", async () => {
    const result = await gifti(array("TRIANGLE", triangles, options), array("POINTSET", vertices, options));
    assert.equal(result.type, "polygon", result.error_message);
    assert.deepEqual([...result.vertices], vertices);
    assert.deepEqual([...result.shapes[0].indices], triangles);
  });
}

test("GIFTI shape data preserves scientific notation, zeros and compressed values", async () => {
  for (const input of [array("SHAPE", ["-2.5e0", "0", ".5", "1.225E1"]),
    array("SHAPE", scalar, { encoding: "GZipBase64Binary" })]) {
    const result = await gifti(input);
    assert.deepEqual([...result.values], scalar);
    assert.equal(result.min, -2.5);
    assert.equal(result.max, 12.25);
  }
});

test("GIFTI labels preserve sparse numeric IDs and RGBA entries", async () => {
  const labels = await parse("gifti", `<GIFTI Version="1.0" NumberOfDataArrays="1">
    <LabelTable><Label Key="7" Red="1" Green="0" Blue="0.5" Alpha="1">Seven</Label></LabelTable>
    <DataArray Intent="NIFTI_INTENT_LABEL" DataType="NIFTI_TYPE_UINT8" Dimensionality="1"
     Dim0="4" Encoding="ASCII"><Data>7 0 0 7</Data></DataArray></GIFTI>`);
  assert.deepEqual(labels.values, Uint8Array.of(7, 0, 0, 7));
  assert.equal(labels.colors, "7 1 0 0.5 1\n");
});

test("NiBabel GIFTI files preserve winding, scalars, sparse labels and RGBA", async () => {
  const load = kind => parse("gifti", readFileSync(new URL("./gifti-reference/patch." + kind + ".gii", import.meta.url), "utf8"));
  const mesh = await load("surf");
  assert.deepEqual(mesh.vertices, Float32Array.of(-2.5, -1, .25, 4, -1, .25, 4, 3, 1.25, -2.5, 3, 1.25));
  assert.deepEqual(mesh.shapes[0].indices, Int32Array.of(2, 0, 1, 2, 3, 0));
  assert.deepEqual(await load("shape"), { values: Float32Array.of(-2.5, 0, .125, 12.25), min: -2.5, max: 12.25 });
  assert.deepEqual(await load("label"), { values: Int32Array.of(7, 0, 42, 7), min: 0, max: 42,
    colors: "0 0 0 0 0\n7 1 0 0.5 1\n42 0.25 0.75 1 0.5\n" });
});

test("GIFTI XML accepts chunked text and CDATA while rejecting invalid structures privately", async () => {
  const shape = array("SHAPE", scalar);
  const text = shape.replace("<Data>", "<Data>" + " ".repeat(135000) + "<![CDATA[").replace("</Data>", "]]></Data>");
  assert.deepEqual([...(await gifti(text)).values], scalar);
  const valid = xml(shape);
  for (const invalid of [
    valid.replace("</Data>", "</PrivateSentinel>"),
    valid.replace("<Data>", "<Data/><Data>"),
    valid.replace("<Data>", "<Data><Name/>"),
    valid.replace('Arrays="1"', 'Arrays="2"'),
    valid.replace("<Data>", "<Data>&PrivateSentinel;"),
    '<!DOCTYPE GIFTI [<!ENTITY x "PrivateSentinel">]>' + valid,
    valid.replace("<Data>", "<DataArray><Data>"),
    xml("<MD>".repeat(64) + "</MD>".repeat(64) + shape)
  ]) {
    const result = await parse("gifti", invalid);
    rejected(result);
    assert.equal(result.error_message, "Invalid GIFTI XML.");
  }
});

function rejected(result) {
  assert.equal(result.error, true);
  assert.ok(result.error_message);
  assert.equal(result.vertices, undefined);
  assert.equal(result.values, undefined);
}

test("GIFTI refuses ambiguous layout and malformed label colours", async () => {
  const shape = array("SHAPE", [1], { big: true, encoding: "Base64Binary" });
  const labels = '<LabelTable><Label Key="1" Red="1" Green="0" Blue="0" Alpha="1">Test</Label></LabelTable>';
  for (const bad of [
    shape.replace("BigEndian", "bigendian"), shape.replace("RowMajorOrder", "row-major"),
    "<MetaData>" + labels + "</MetaData>" + shape,
    labels.replace('Red="1"', 'Red=""') + shape, labels.replace('Alpha="1"', 'Alpha=" "') + shape
  ]) rejected(await gifti(bad));
});

test("GIFTI budgets cover both arrays before geometry allocation", async () => {
  const points = array("POINTSET", vertices, { encoding: "GZipBase64Binary" });
  const faces = array("TRIANGLE", triangles);
  const exact = 4 * (vertices.length + triangles.length);
  const model = await parse("gifti", xml(points, faces), { maxDecodedBytes: exact });
  assert.deepEqual([...model.vertices], vertices);
  // A corrupt first array must not reach the decoder if the second exceeds the budget.
  const corrupt = points.replace(/<Data>.*<\/Data>/s, "<Data>AAAA</Data>");
  for (const maxDecodedBytes of [exact - 1, 0, -1, 1.5, Infinity, 512 * 1024 * 1024 + 1]) {
    const result = await parse("gifti", xml(corrupt, faces), { maxDecodedBytes });
    rejected(result);
    assert.match(result.error_message, /budget/);
  }
  const huge = await gifti(array("SHAPE", [0], { count: 134217729 }));
  rejected(huge);
  assert.match(huge.error_message, /budget/);
});

for (const [format, compress] of [["gzip", gzipSync], ["zlib", deflateSync]]) {
  test("GIFTI " + format + " checks expansion, declared bytes and the final trailer", async () => {
    const raw = Buffer.alloc(4 * 5000);
    for (let i = 0; i < 5000; i++) raw.writeFloatLE(i, 4 * i);
    const compressed = compress(raw);
    assert.ok(compressed.length > 3072); // exercise multiple Base64 input blocks
    function decode(bytes, count = 5000) {
      const template = array("SHAPE", [0], { encoding: "GZipBase64Binary", count });
      return gifti(template.replace(/<Data>.*<\/Data>/s, "<Data>" + bytes.toString("base64") + "</Data>"));
    }
    const values = await decode(compressed);
    assert.equal(values.values[4999], 4999);
    const damaged = Buffer.from(compressed);
    damaged[damaged.length - 1] ^= 1;
    for (const bad of [compressed.subarray(0, -1), damaged, Buffer.concat([compressed, Buffer.of(1)])]) {
      const error = await decode(bad);
      rejected(error);
      assert.match(error.error_message, /trailer/);
    }
    rejected(await decode(compressed, 5001));
    const overflow = await decode(compress(Buffer.alloc(4 * 1024 * 1024)), 1);
    rejected(overflow);
    assert.match(overflow.error_message, /exceeds declared byte count/);
  });
}

test("GIFTI malformed arrays report one worker error without partial geometry", async () => {
  const points = array("POINTSET", vertices);
  rejected(await gifti());
  rejected(await gifti(points));
  rejected(await gifti(array("SHAPE", scalar, { count: 5 })));
  rejected(await gifti(array("SHAPE", [1, "invalid", 2])));
  rejected(await gifti(array("SHAPE", scalar, { count: 3, encoding: "Base64Binary" })));
  rejected(await gifti(array("SHAPE", scalar, { encoding: "Base64Binary" }).replace("<Data>", "<Data>!")));
  rejected(await gifti(array("SHAPE", scalar, { encoding: "GZipBase64Binary" }).replace(/<Data>.*<\/Data>/s, "<Data>AAAA</Data>")));
  for (const indices of [[0, 1, -1], [0, 1, 4], [0, 1.5, 2], [0, 1]]) {
    rejected(await gifti(points, array("TRIANGLE", indices, { count: 1 })));
  }
});

const polygon = `P 0.3 0.3 0.4 10 1 4 ${vertices.join(" ")} 0 0 1 0 0 1 0 0 1 0 0 1 2`;
const mesh = `${polygon} 0 1 0 0 1 3 6 ${triangles.join(" ")}`;

test("MNI OBJ triangle IDs survive loading and hemisphere splitting", async () => {
  const whole = await parse("mniobj", mesh);
  assert.deepEqual([...whole.vertices], vertices);
  assert.deepEqual([...whole.shapes[0].indices], triangles);
  const parts = await parse("mniobj", mesh, { split: true });
  assert.deepEqual(parts.shapes.map(shape => [...shape.indices]), [[2, 0, 1], [0, 3, 2]]);
});

test("MNI OBJ polyline endpoints keep independent lines disconnected", async () => {
  const lines = await parse("mniobj", `L 0.5 4 ${vertices.join(" ")} 2 0 1 1 1 1 3 5 2 0 1 3 0`);
  assert.equal(lines.type, "line");
  assert.equal(lines.surface_properties.width, 0.5);
  assert.deepEqual([...lines.shapes[0].indices], [2, 0, 0, 1, 3, 0]);
});

test("MNI OBJ per-item colours map to original vertex IDs or reject an ambiguous assignment", async () => {
  const lines = `L 1 4 ${vertices.join(" ")} 2 1 1 0 0 1 0 1 0 1 2 4`;
  const result = await parse("mniobj", lines + " 3 0 1 2");
  assert.deepEqual([...result.shapes[0].indices], [3, 0, 1, 2]);
  assert.deepEqual([...result.colors], [1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1]);
  rejected(await parse("mniobj", lines + " 3 0 0 2"));
});

test("MNI OBJ invalid counts, indices and incomplete records return errors", async () => {
  for (const data of ["", "Q", "P 0.3 0.3 0.4 10 1 100000", mesh.slice(0, -2),
    mesh.replace("3 6", "4 6"), mesh.replace("1.25", "oops"), mesh + " 0",
    mesh.slice(0, -1) + "4", mesh.slice(0, -1) + "-1"]) {
    rejected(await parse("mniobj", data));
  }
});
