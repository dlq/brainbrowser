// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { gzipSync } from "node:zlib";
import niftiFixture from "./nifti1-fixture.js";

const source = ["lib/pako", "lib/utils", "lib/loader", "volume-viewer/lib/utils",
  "volume-viewer/volume-loaders/minc", "volume-viewer/volume-loaders/nifti1",
  "volume-viewer/volume-loaders/mgh"].map(path => "../src/brainbrowser/" + path + ".js");
const bundle = ["../build/brainbrowser-2.5.6/brainbrowser.volume-viewer.min.js"];
const nii = niftiFixture([2,1,1], [1,1,1], 1, [[1,0,0,0],[0,1,0,0],[0,0,1,0]], i => 17 - 38 * i);
const mgh = new DataView(new ArrayBuffer(288));
[1,2,1,1,1,4].forEach((n,i) => mgh.setInt32(4*i,n));
mgh.setInt16(284,17);
mgh.setInt16(286,-21);

for (const [name, files] of Object.entries({ source, bundle })) {
  test(name + " classic NIfTI and MGH URL gzip preserve samples and reject bad streams", () => {
    const context = createContext({
      document: { createElement: () => ({ getContext: () => null }), dispatchEvent() {} },
      CustomEvent: class {},
      BrainBrowser: { VolumeViewer: { volume_loaders: {} }, events: { triggerEvent() {} } },
      TextDecoder, TextEncoder
    });
    runInContext("this.window = this; delete Array.prototype.find;", context);
    for (const file of files) runInContext(readFileSync(new URL(file, import.meta.url), "utf8"), context);
    // Simulate an XHR transport, with the bytes still gzip compressed.
    runInContext(`
      XMLHttpRequest = function() {
        this.open = function() {};
        this.send = function() {
          this.status = 200;
          this.readyState = 4;
          this.response = Uint8Array.from(bytes).buffer;
          this.onreadystatechange();
        };
      };
    `, context);
    for (const [format, prefix, data] of [["nifti1", "nii_", nii], ["mgh", "", mgh.buffer]]) {
      const compressed = gzipSync(new Uint8Array(data));
      const corrupt = Buffer.from(compressed);
      corrupt[corrupt.length - 5] ^= 1;
      for (const [bytes, limit, expected] of [
        [new Uint8Array(data), data.byteLength, [17,-21]],
        [compressed, data.byteLength, [17,-21]],
        [compressed, data.byteLength - 1, null],
        [corrupt, data.byteLength, null],
        [compressed.subarray(0, compressed.length - 1), data.byteLength, null]
      ]) {
        context.bytes = bytes;
        context.format = format;
        context.prefix = prefix;
        context.limit = limit;
        const result = runInContext(`
          (() => {
            let calls = [], opts = { maxDecodedBytes: limit, onError: e => calls.push(e.message) };
            opts[prefix + "url"] = "https://example.invalid/private-token";
            BrainBrowser.VolumeViewer.volume_loaders[format](opts, volume => calls.push(Array.from(volume.data)));
            return JSON.stringify(calls);
          })()
        `, context);
        assert.deepEqual(JSON.parse(result), [expected ?? "Unable to process downloaded data."]);
      }
    }
  });
}
