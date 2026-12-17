// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { reportFixture } from "./report.mjs";

// Keep the previous raster visible while the next frame has partly evicted
// its pages. Arrow keys must build on each other without reading that raster.
export async function verifyDeferredKeys(page) {
  const raw = [...reportFixture()];
  for (const action of ["seek", "pause", "failure", "lightbox", "manual", "replace", "paired"]) {
    const trial = await page.evaluateHandle(async ({ raw, action }) => {
      const { createViewer } = await import("./lib/viewer/index.mjs");
      const bytes = Uint8Array.from(raw);
      const host = document.body.appendChild(document.createElement("div"));
      let now = 0, tick;
      const viewer = createViewer(host, {
        display: action === "lightbox" ?
          { layout: "lightbox", lightbox: { plane: "axial", first: 0, count: 2, step: 2 } } :
          { layout: "axial", convention: action === "pause" ? "radiological" : "neurological" },
        clock: { now: () => now, request(fn) { tick = fn; return 1; }, cancel() { tick = undefined; } }
      });
      const second = action === "paired" ? document.body.appendChild(document.createElement("div")) : null;
      const other = second && createViewer(second, { display: { layout: "axial" } });
      const started = Promise.withResolvers(), release = Promise.withResolvers();
      const status = node => node.querySelector('[role="status"]').textContent;
      const messages = [];
      const observer = new MutationObserver(() => { if (status(host)) messages.push(status(host)); });
      function close() {
        release.resolve();
        observer.disconnect();
        viewer.dispose();
        other?.dispose();
        host.remove();
        second?.remove();
      }
      try {
        await other?.load(bytes);
        await viewer.load({ size: bytes.length, async read(offset, length) {
          if (offset === 772) {
            started.resolve();
            await release.promise;
            if (action === "failure") throw Error("failed page");
          }
          return bytes.slice(offset, offset + length);
        } }, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 0] });
        host.querySelector("canvas").focus();
        observer.observe(host.querySelector('[role="status"]'), { childList: true });
        if (action === "pause") {
          viewer.play(5);
          now = 220;
        }
        const seek = (action === "pause" ? tick() : viewer.setFrame(1)).then(
          () => "complete", error => error.name === "AbortError" ? "aborted" : error.message);
        await Promise.race([started.promise, seek.then(() => { throw Error("Expected a delayed page"); })]);
        return {
          close,
          pending: () => [viewer.selection.value, status(host), host.querySelector("canvas:focus")?.dataset.slice],
          switch: () => second.querySelector("canvas").focus(),
          async finish() {
            if (action === "pause") viewer.pause();
            if (action === "manual") viewer.setPosition({ space: "storedVoxel", xyz: [3, 2, 0] });
            if (action === "replace") await viewer.load(bytes);
            release.resolve();
            const outcome = await seek;
            const value = viewer.selection.value;
            await viewer.setFrame(2);
            return { outcome, value, messages, other: second && [status(second), second.contains(document.activeElement)] };
          }
        };
      } catch (error) {
        close();
        throw error;
      }
    }, { raw, action });
    try {
      const next = action === "pause" ? "ArrowLeft" : "ArrowRight";
      await page.keyboard.press(next);
      if (action === "lightbox") await page.keyboard.press("PageDown");
      await page.keyboard.press(next);
      if (action === "seek") {
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("PageDown");
      }
      assert.deepEqual(await trial.evaluate(t => t.pending()), [21, "", action === "lightbox" ? "2" : "0"], action);
      if (action === "paired") {
        await trial.evaluate(t => t.switch());
        await page.keyboard.press("ArrowLeft");
      }
      const result = await trial.evaluate(t => t.finish());
      assert.equal(result.outcome, ({ failure: "failed page", replace: "aborted" })[action] ?? "complete", action);
      const value = ({ seek: 1133, pause: 23, failure: 23, lightbox: 1223, replace: 232 })[action] ?? 1023;
      assert.equal(result.value, value, action);
      const xyz = action === "seek" ? "3, 3, 1" : action === "lightbox" ? "3, 2, 2" : "3, 2, 0";
      const expected = "Stored voxel " + xyz + ". Frame " + Math.floor(value / 1000) + ". Value " + value + ".";
      assert.deepEqual(result.messages, ["paired", "manual", "replace"].includes(action) ? [] : [expected], action);
      if (action === "paired") assert.deepEqual(result.other, ["Stored voxel 1, 3, 2. Frame 0. Value 231.", true]);
    } finally {
      await trial.evaluate(t => t.close());
      await trial.dispose();
    }
  }
  console.log("Deferred slice keys passed movement, recovery, Lightbox, manual override, replacement and focus isolation");
}
