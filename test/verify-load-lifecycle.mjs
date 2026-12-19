// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { reportFixture } from "./report.mjs";

export async function verifyLoadLifecycle(page) {
  const results = await page.evaluate(async raw => {
    const { createViewer } = await import("./lib/viewer/index.mjs");
    const { createScalarImage } = await import("./lib/geometry/index.mjs");
    const bytes = Uint8Array.from(raw);
    const scan = createScalarImage({ dimensions: [3, 3, 3], read: i => i,
      affineMM: [[1,0,0,0], [0,1,0,0], [0,0,1,0]] });
    const point = { space: "storedVoxel", xyz: [1, 2, 3] };
    const results = {};
    for (const action of ["replace", "dispose", "loading", "header", "preempt", "metadata", "centre",
      "replaceFile", "disposeFile", "clockFailure"]) {
      const node = document.body.appendChild(document.createElement("div"));
      const clock = action === "clockFailure" ? {
        now: () => 0, request: () => 1, cancel() { throw Error("Host clock closed"); }
      } : undefined;
      const viewer = createViewer(node, { clock, centerSpace: action === "centre" ? "rasVoxel" : "storedVoxel" });
      const stop = new AbortController();
      const events = [];
      const record = results[action] = { events };
      try {
        for (const event of ["loading", "header"]) {
          if (action === event) viewer.on(event, () => stop.abort());
          viewer.on(event, e => events.push([event, e.id]));
        }
        viewer.on("selection", e => events.push(["selection", e.id, e.value]));
        viewer.on("ready", e => events.push(["ready", e.id]));
        if (action === "clockFailure") {
          await viewer.load(bytes, { mode: "paged" });
          const sampler = viewer.image;
          events.length = 0;
          viewer.play();
          try { viewer.dispose(); } catch (error) { record.error = error.message; }
          record.detached = !viewer.image && !viewer.selection && !node.firstChild;
          try { sampler.sample(point); } catch (error) { record.sample = error.name; }
        } else if (action === "replaceFile" || action === "disposeFile") {
          // A native File read can outlive the mount. Stall only gzip
          // detection and finish the read after cancellation has settled.
          const started = Promise.withResolvers(), held = Promise.withResolvers();
          const file = new File([bytes], "fixture.nii");
          file.slice = (start, end) => {
            record.range = [start, end];
            const part = Blob.prototype.slice.call(file, start, end);
            part.arrayBuffer = () => { started.resolve(); return held.promise; };
            return part;
          };
          const pending = viewer.load(file).then(() => "unexpected success", error => error.name);
          await started.promise;
          if (action === "replaceFile") await viewer.load(scan);
          else viewer.dispose();
          record.result = await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve("stalled"), 0))]);
          held.resolve(bytes.slice(0, 2).buffer);
          await pending;
          record.value = viewer.selection?.value ?? null;
        } else if (action === "replace" || action === "dispose") {
          let sampler;
          const source = { size: bytes.length, async read(start, length, signal) {
            if (!start) signal.addEventListener("abort", () => {
              record.detached = !viewer.image && !viewer.selection && !node.querySelector("canvas");
              record.metadata = [viewer.timing, viewer.sliceCounts];
              try { record.sample = sampler.sample(point); } catch (error) { record.sample = error.name; }
              if (!viewer.disposed && viewer.image) viewer.setPosition(point);
            }, { once: true });
            return bytes.slice(start, start + length);
          } };
          await viewer.load(source, { maxPreviewBytes: 0 });
          sampler = viewer.image;
          record.initial = sampler.sample(point);
          events.length = 0;
          if (action === "replace") {
            await viewer.load(scan);
            record.replacement = [viewer.timing, viewer.sliceCounts];
          } else viewer.dispose();
        } else {
          if (action === "preempt") stop.abort();
          // Decoded images are borrowed. Even metadata access can run host code.
          const input = action === "metadata" ? {
            ...scan, get dimensions() { stop.abort(); return scan.dimensions; }
          } : action === "centre" ? {
            ...scan, locate(p) { stop.abort(); return scan.locate(p); }
          } : new Blob([bytes]);
          record.rejected = await viewer.load(input, { signal: stop.signal }).then(() => null, e => e.name);
          record.detached = !viewer.image && !viewer.selection && !node.querySelector("canvas");
        }
      } finally {
        viewer.dispose();
        node.remove();
      }
    }
    return results;
  }, [...reportFixture()]);
  const retired = { initial: 321, sample: "InvalidStateError", detached: true, metadata: [null, null] };
  const cancelled = { rejected: "AbortError", detached: true };
  const started = [["loading", 1]];
  assert.deepEqual(results, {
    clockFailure: { detached: true, error: "Host clock closed", sample: "InvalidStateError", events: [] },
    replace: { ...retired, replacement: [null, [3,3,3]], events: [["loading", 2], ["selection", 2, 13], ["ready", 2]] },
    dispose: { ...retired, events: [] },
    replaceFile: { range: [0, 2], result: "AbortError", value: 13,
      events: [...started, ["loading", 2], ["selection", 2, 13], ["ready", 2]] },
    disposeFile: { range: [0, 2], result: "AbortError", value: null, events: started },
    loading: { ...cancelled, events: [] },
    header: { ...cancelled, events: started },
    preempt: { ...cancelled, events: [] },
    metadata: { ...cancelled, events: started },
    centre: { ...cancelled, events: started }
  });
  console.log("Load replacement, disposal, subscriber cancellation and borrowed metadata checks passed");
}
