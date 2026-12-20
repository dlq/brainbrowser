// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { readScalarImage, viewerErrorCode, viewerErrorMessage } from "../build/viewer/index.mjs";
import { viewerError } from "../build/viewer/errors.mjs";
import { readImage } from "../build/viewer/input.mjs";
import { createViewerLanguage } from "../build/viewer/language.mjs";
import { enCA, frCA } from "../build/viewer/locales.mjs";
import { reportFixture } from "./report.mjs";

async function failure(source, options) {
  return readScalarImage(source, options).then(() => assert.fail("Unexpected read success"), error => error);
}

test("input codes preserve decoder errors and distinguish limits from invalid data", async () => {
  const short = new Uint8Array(12);
  for (const [options, code] of [
    [{}, "image-read"],
    [{ format: "mgh" }, "image-read"],
    [{ format: "unsupported" }, "invalid-options"],
    [{ maxBytes: 0 }, "invalid-options"],
    [{ maxBytes: 1 }, "input-limit"],
    [{ compression: "gzip", maxCompressedBytes: 1 }, "input-limit"]
  ]) {
    const error = await failure(short, options);
    assert.ok(error instanceof RangeError);
    assert.equal(viewerErrorCode(error), code);
    assert.equal(viewerErrorCode(new RangeError(error.message)), "load-failed");
  }
  const options = { format: "mgh", maxBytes: 512, chunkBytes: 16 };
  const truncated = await failure(new Blob([short]), options);
  const tooLarge = await failure(new Blob([new Uint8Array(513)]), options);
  assert.equal(truncated.message, tooLarge.message);
  assert.equal(viewerErrorCode(truncated), "image-read");
  assert.equal(viewerErrorCode(tooLarge), "input-limit");
});

test("decoder failures stay distinct from callback failures and cancellation", async t => {
  for (const bytes of [new Uint8Array(12), new Uint8Array(400), new Uint8Array([31, 139, 0])]) {
    const encoding = bytes[0] === 31 ? "gzip" : "none";
    for (const input of [bytes, new Blob([bytes]), new Response(bytes).body]) {
      const error = await failure(input, { compression: encoding });
      assert.equal(viewerErrorCode(error), "image-read");
    }
  }
  const bytes = reportFixture();
  // The streaming decoder cannot distinguish truncation from a decoded limit.
  for (const input of [new Blob([bytes]), new Response(bytes).body]) {
    const error = await failure(input, { maxBytes: 800, chunkBytes: 64 });
    assert.equal(viewerErrorCode(error), "image-read");
  }
  const host = new RangeError("render");
  const stop = () => { throw host; };
  await assert.rejects(readImage(new Blob([bytes]), {}, t.signal, stop), cause => cause === host);
  assert.equal(viewerErrorCode(host), "load-failed");
  const controller = new AbortController();
  const pending = failure(new ReadableStream(), { signal: controller.signal });
  controller.abort(host);
  assert.equal(await pending, host);
  assert.equal(viewerErrorCode(host), "load-failed");
});

test("each stage has safe translated recovery text and hosts can translate saved codes", async () => {
  const cause = await failure(new Uint8Array(12));
  for (const [locale, messages] of [["en-CA", enCA], ["fr-CA", frCA]]) {
    const language = createViewerLanguage(locale, messages);
    for (const [stage, code, key] of [
      ["load", "image-read", "errorImageRead"],
      ["volume", "volume-failed", "errorVolume"],
      ["playback", "playback-failed", "errorPlayback"]
    ]) {
      assert.deepEqual(viewerError(stage, cause, language), { code, message: messages[key] });
      assert.equal(viewerErrorMessage(code, messages), messages[key]);
      assert.notEqual(enCA[key], frCA[key]);
    }
  }
  assert.equal(viewerErrorMessage(viewerErrorCode(cause), { ...enCA, errorImageRead: "Retry" }), "Retry");
  assert.throws(() => viewerErrorMessage("constructor", enCA), RangeError);
  assert.throws(() => viewerErrorMessage("image-read", {}), TypeError);
});

test("host failures keep their identity without exposing paths or invoking getters", async () => {
  const privateError = Object.freeze(Object.assign(new RangeError("/private/scan.nii"), { code: "input-limit" }));
  const language = createViewerLanguage("fr-CA", frCA);
  const opaque = new Proxy({}, { get: () => assert.fail("Inspected an untrusted property") });
  for (const input of [privateError, opaque, null, "token=secret"]) {
    // Wrap the rejection so Promise resolution does not access input.then.
    const { cause } = await readScalarImage(() => { throw input; }).then(assert.fail, error => ({ cause: error }));
    assert.equal(cause, input);
    assert.deepEqual(viewerError("load", cause, language), { code: "load-failed", message: frCA.errorLoad });
  }
  const reason = new DOMException("Cancelled by host", "AbortError");
  assert.equal(await failure(new Uint8Array(1), { signal: AbortSignal.abort(reason) }), reason);
});
