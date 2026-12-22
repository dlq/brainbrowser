// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, Script } from "node:vm";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const workers = ["../src/brainbrowser/workers/", `../build/brainbrowser-${version}/workers/`].map(path => {
  const directory = new URL(path, import.meta.url);
  const script = file => new Script(readFileSync(new URL(file, directory), "utf8"), { filename: file });
  return {
    deindex: script("deindex.worker.js"),
    freesurferasc: script("freesurferasc.worker.js"),
    ascIntensity: script("freesurferasc.intensity.worker.js"),
    textIntensity: script("text.intensity.worker.js"),
    json: script("json.worker.js"), wavefrontobj: script("wavefrontobj.worker.js"),
    freesurferbin: script("freesurferbin.worker.js"),
    thickness: script("freesurferbin.intensity.worker.js"),
    gifti: script("gifti.worker.js"), mniobj: script("mniobj.worker.js"), reader: script("gifti-reader.js")
  };
});

// Require the checked-in browser workers and source to return identical data.
export async function parse(format, data, options = {}) {
  const results = await Promise.all(workers.map(build => run(build, format, data, options)));
  assert.deepEqual(results[1], results[0]);
  return results[0];
}

// Run one worker message per context and exercise the actual transfer list.
async function run(build, format, data, options) {
  let receive, result;
  const port = createContext({
    __coverage__: globalThis.__coverage__,
    atob, ReadableStream, DecompressionStream,
    addEventListener(name, callback) { assert.equal(name, "message"); receive = callback; },
    importScripts(path) {
      assert.equal(path, "gifti-reader.js");
      build.reader.runInContext(port);
    },
    postMessage(message, transfer = []) {
      assert.equal(result, undefined);
      result = structuredClone(message, { transfer });
    }
  });
  port.self = port;
  build[format].runInContext(port);
  // The second worker receives the parsed model directly and transfers
  // its buffers back. Each build must own an independent copy.
  await receive({ data: format === "deindex" ? structuredClone(data) : { data, options, url: "https://untrusted.invalid/" } });
  assert.ok(result);
  return result;
}
