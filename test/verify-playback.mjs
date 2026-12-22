// SPDX-License-Identifier: AGPL-3.0-or-later
import { reportFixture } from "./report.mjs";

export async function verifyPlayback(page) {
  await page.evaluate(async raw => {
    const { createViewer } = await import("./lib/viewer/index.mjs");
    const { createScalarImage } = await import("./lib/geometry/index.mjs");
    const bytes = Uint8Array.from(raw);
    const ref = { id: "phantom", revision: "1" };
    // A restored 2D context starts with a blank backing store.
    function losePanel(canvas) {
      canvas.dispatchEvent(new Event("contextlost"));
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    }
    async function checkRecoveredGrid(viewer, node, colors, description) {
      const bitmap = await createImageBitmap(await viewer.exportPNG(384));
      const output = document.createElement("canvas");
      output.width = bitmap.width;
      output.height = bitmap.height;
      const png = output.getContext("2d");
      png.drawImage(bitmap, 0, 0);
      bitmap.close();
      const panels = node.querySelectorAll("canvas");
      if (panels.length !== 3 || output.width !== 384 || output.height !== 128) throw Error("Incomplete grid");
      panels.forEach((panel, i) => {
        const live = panel.getContext("2d").getImageData(256, 256, 1, 1).data.join();
        const saved = png.getImageData(128 * i + 64, 64, 1, 1).data.join();
        if (!panel.getAttribute("aria-description").includes(description) || live !== colors[i] || saved !== colors[i]) {
          throw Error("Recovered " + panel.dataset.plane + " expected " + colors[i] + ", live " + live + ", PNG " + saved);
        }
      });
    }
    async function shorterStack() {
      const node = document.body.appendChild(document.createElement("div"));
      const lightbox = { plane: "axial", first: 4, count: 2, step: 2 };
      const viewer = createViewer(node, { display: { layout: "lightbox", colorMap: "hot", lightbox } });
      // Stored i, not k, supplies the axial slice index on this grid.
      const scan = depth => createScalarImage({ dimensions: [depth, 3, 7], frames: 2, read: i => i,
        affineMM: [[0,1,0,0],[0,0,1,0],[1,0,0,0]] });
      const check = (first, last) => {
        const tiles = [...node.querySelectorAll("canvas")].map(c => c.dataset.slice).join();
        const saved = viewer.capture(ref);
        if (tiles !== [first, last].join() || saved.lightbox.first !== first ||
            saved.colorMap !== "hot" || saved.lightbox.step !== 2 || saved.lightbox.count !== 2) {
          throw Error("Carried Lightbox settings did not fit the new stack");
        }
      };
      try {
        await viewer.load(scan(7));
        await viewer.load(scan(8));
        check(4, 6);
        await viewer.load(scan(3));
        check(0, 2);
        const saved = viewer.capture(ref);
        for (const edit of [() => viewer.setDisplay({ lightbox }), () => viewer.restore(ref, { ...saved, lightbox })]) {
          const err = await Promise.resolve().then(edit).then(() => null, e => e);
          if (!(err instanceof RangeError)) throw Error("Accepted explicit invalid Lightbox settings");
          check(0, 2);
        }
        viewer.setDisplay({ layout: "axial" });
        await viewer.setFrame(1);
        await viewer.reset();
        check(0, 2);
        if (viewer.selection.frame !== 0 || viewer.selection.value !== 31) throw Error("Incorrect reset voxel");
        await viewer.load(scan(7));
        await viewer.reset();
        check(4, 6);
        viewer.setDisplay({ layout: "axial" });
        await viewer.load(scan(3));
        viewer.setDisplay({ layout: "lightbox" });
        check(0, 2);
      } finally {
        viewer.dispose();
        node.remove();
      }
    }
    async function failedDraw() {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node, { display: { layout: "axial", window: [0,54] } });
      let fault, onRead, reads = 0, failAt = -1;
      const scan = createScalarImage({ dimensions: [3,3,3], frames: 2,
        affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]], read(i) {
          onRead?.();
          if (++reads === failAt || i === fault || fault === "all") throw Error("decoder fault");
          return i;
        } });
      try {
        await viewer.load(scan);
        const canvas = node.querySelector("canvas");
        const gray = () => canvas.getContext("2d").getImageData(231, 231, 1, 1).data[0];
        const pixels = canvas.toDataURL(), state = viewer.capture(ref);
        const edited = structuredClone(state);
        edited.selection.frame = 1;
        edited.selection.display.zoom = 2;
        const point = { space: "storedVoxel", xyz: [1,1,2] };
        const selections = [];
        viewer.on("selection", s => selections.push(s.value));
        // An off-cursor decoder failure must not change the saved measurement.
        for (const [index, action] of [[36, () => viewer.setFrame(1)], [18, () => viewer.setPosition(point)],
          [36, () => viewer.restore(ref, edited)]]) {
          fault = index;
          const error = await Promise.resolve().then(action).then(() => null, e => e.message);
          if (error !== "decoder fault" || selections.length || viewer.selection.value !== 13 ||
              JSON.stringify(viewer.capture(ref)) !== JSON.stringify(state) || canvas.toDataURL() !== pixels ||
              gray() !== Math.round(255 * 13 / 54) ||
              !canvas.getAttribute("aria-description").includes("Frame 0. Value 13.")) {
            throw Error("A failed draw changed the visible or captured measurement");
          }
        }
        fault = undefined;
        // A transient failure during the second panel's readout or the final
        // selection snapshot must leave all three panels on the old view.
        reads = 0;
        viewer.setDisplay({ layout: "three", cursor: false });
        const drawReads = reads;
        const panels = () => Array.from(node.querySelectorAll("canvas"), c =>
          [c.toDataURL(), c.getAttribute("aria-description")]);
        const stateBeforeLoss = viewer.capture(ref), originalPanels = panels();
        const baseline = JSON.stringify([stateBeforeLoss, originalPanels]);
        const overlay = { image: createScalarImage({ dimensions: scan.dimensions, read: () => 1,
          affineMM: scan.transform.affineMM }), source: { id: "mask", revision: "1" }, registration: "same-world",
          frame: 0, style: { kind: "labels", color: [255,0,0] }, opacity: 1 };
        for (const [offset, change] of [
          [-1, () => viewer.setDisplay({ colorMap: "hot" })],
          [-1, () => viewer.setOverlay(overlay)],
          [1, () => viewer.setOverlay(overlay)]
        ]) {
          failAt = reads + drawReads + offset;
          const error = await Promise.resolve().then(change).then(() => null, e => e.message);
          if (error !== "decoder fault" || viewer.selection.overlay || selections.length ||
              JSON.stringify([viewer.capture(ref), panels()]) !== baseline) {
            throw Error("A failed display or overlay edit changed the measurement, readout or pixels");
          }
        }
        // Fail the second paint after the first canvas has already changed.
        const second = node.querySelectorAll("canvas")[1].getContext("2d");
        const paint = second.putImageData;
        second.putImageData = () => {
          second.putImageData = paint;
          throw Error("paint interrupted");
        };
        const interruption = await Promise.resolve().then(() => viewer.setDisplay({ window: [0,27] }))
          .then(() => null, e => e.message);
        if (interruption !== "paint interrupted" || JSON.stringify([viewer.capture(ref), panels()]) !== baseline) {
          throw Error("A partial paint left mismatched panels");
        }
        // A lost context can ignore drawing calls without throwing. Simulate
        // loss during the second paint and recovery by the rollback draw.
        second.putImageData = () => {
          second.putImageData = paint;
          second.isContextLost = () => { delete second.isContextLost; return true; };
        };
        const lost = await viewer.setFrame(1).then(() => false, () => true);
        if (!lost || selections.length || JSON.stringify([viewer.capture(ref), panels()]) !== baseline) {
          throw Error("Silent loss published an unpainted frame");
        }
        // Some engines report loss only via non-bubbling events. The grid
        // must wait for every panel, then repaint without changing focus.
        const damaged = [canvas, second.canvas];
        canvas.focus();
        damaged.forEach(losePanel);
        canvas.dispatchEvent(new Event("contextrestored"));
        if (await viewer.exportPNG().then(() => true, () => false)) throw Error("Exported an unrestored panel");
        let blocked;
        onRead = () => {
          onRead = undefined;
          blocked = viewer.exportPNG().then(() => false, () => true);
        };
        second.canvas.dispatchEvent(new Event("contextrestored"));
        if (!await blocked) throw Error("Exported a blank grid during restoration");
        if (document.activeElement !== canvas || selections.length ||
            JSON.stringify([viewer.capture(ref), panels()]) !== baseline) {
          throw Error("Idle context restoration lost the displayed measurement or focus");
        }
        await viewer.exportPNG(256);
        // A host can change the layer from its decoder during the final
        // repaint. The interrupted, unlayered draw must not overwrite it.
        damaged.forEach(losePanel);
        onRead = () => {
          onRead = undefined;
          viewer.setOverlay(overlay);
        };
        second.canvas.dispatchEvent(new Event("contextrestored"));
        if (selections.length || viewer.selection.overlay) throw Error("Redrew before all panels recovered");
        canvas.dispatchEvent(new Event("contextrestored"));
        if (selections.join() !== "13" || viewer.selection.overlay?.value !== 1 ||
            viewer.capture(ref).overlay?.value !== 1 || document.activeElement !== canvas) {
          throw Error("A stale redraw replaced the new layer or focus");
        }
        await checkRecoveredGrid(viewer, node, Array(3).fill("255,0,0,255"), "Overlay frame 0. Value 1.");
        viewer.setOverlay(null);
        if (JSON.stringify([viewer.capture(ref), panels()]) !== baseline) throw Error("Could not remove recovered layer");
        selections.length = 0;
        // One context is still lost. Refuse the edit without attempting a
        // partial paint or revoking the scan. Retry on the same live viewer.
        const errors = [];
        viewer.on("error", e => errors.push(e.stage));
        for (const change of ["setOverlay", "setFrame"]) {
          const mask = change === "setOverlay";
          const edit = () => mask ? viewer.setOverlay(overlay) : viewer.setFrame(1);
          const prior = viewer.selection;
          damaged.forEach(losePanel);
          canvas.dispatchEvent(new Event("contextrestored"));
          // Restored canvases are blank until the full grid can repaint.
          canvas.click();
          canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
          if (mask) {
            try {
              viewer.setDisplay({ layout: "lightbox", lightbox: { plane: "axial", first: 12, count: 2, step: 1 } });
              throw Error("Accepted an out-of-range Lightbox");
            } catch (error) {
              if (!(error instanceof RangeError)) throw error;
            }
            const linked = await viewer.setVolume("alongside").then(() => "accepted", error => error.message);
            if (linked !== "Canvas 2D unavailable" || viewer.volumeMode !== "off" ||
                node.querySelector(".brainbrowser-volume canvas")) throw Error("Linked a partial grid");
          }
          const rejected = await Promise.resolve().then(edit).then(() => false, () => true);
          if (!rejected) throw Error(change + " accepted while a panel was lost");
          if (errors.length) throw Error(change + " during partial recovery emitted " + errors.join());
          if (selections.length || viewer.selection !== prior ||
              JSON.stringify(viewer.capture(ref)) !== JSON.stringify(stateBeforeLoss) ||
              JSON.stringify(panels()[2]) !== JSON.stringify(originalPanels[2])) {
            throw Error(change + " changed the session or the undamaged panel during partial recovery");
          }
          if (await viewer.exportPNG().then(() => true, () => false)) throw Error("Exported a partially restored edit");
          second.canvas.dispatchEvent(new Event("contextrestored"));
          if (errors.length || selections.length || document.activeElement !== canvas ||
              JSON.stringify([viewer.capture(ref), panels()]) !== baseline) throw Error(change + " lost the prior frame");
          await checkRecoveredGrid(viewer, node, Array(3).fill("61,61,61,255"), "Frame 0. Value 13.");
          await edit();
          if (errors.length || selections.join() !== (mask ? "13" : "40") ||
              (mask ? viewer.selection.overlay?.value !== 1 : viewer.selection.frame !== 1)) {
            throw Error(change + " failed after both panels recovered");
          }
          await checkRecoveredGrid(viewer, node, Array(3).fill(mask ? "255,0,0,255" : "189,189,189,255"),
            mask ? "Overlay frame 0. Value 1." : "Frame 1. Value 40.");
          if (mask) viewer.setOverlay(null);
          else await viewer.setFrame(0);
          selections.length = 0;
        }
        // A host can cancel the linked view while its decoder reads
        // the restored slices. The older request must leave 3D off.
        onRead = () => {
          onRead = undefined;
          void viewer.setVolume("off");
        };
        if (await viewer.setVolume("alongside") || onRead || errors.length ||
            viewer.volumeMode !== "off" || JSON.stringify([viewer.capture(ref), panels()]) !== baseline) {
          throw Error("A superseded volume request changed the restored view");
        }
        second.canvas.dispatchEvent(new Event("contextlost"));
        viewer.setDisplay({ layout: "axial", cursor: true });
        await viewer.setFrame(1);
        viewer.setPosition(point);
        if (selections.join() !== "40,49" || gray() !== Math.round(255 * 49 / 54) ||
            !canvas.getAttribute("aria-description").includes("Frame 1. Value 49.")) {
          throw Error("Cannot retry after a failed draw");
        }
        fault = "all";
        const failed = await viewer.setFrame(0).then(() => false, () => true);
        if (!failed || viewer.selection || node.querySelector("canvas") || errors.join() !== "load") {
          throw Error("Retained an unreadable image after recovery failed");
        }
        fault = undefined;
        if ((await viewer.load(scan)).value !== 13) throw Error("Cannot reload after decoder failure");
        const ctx = node.querySelector("canvas").getContext("2d");
        ctx.isContextLost = () => true;
        errors.length = selections.length = 0;
        if (await viewer.setFrame(1).then(() => true, () => false) || viewer.selection ||
            node.querySelector("canvas") || selections.length || errors.join() !== "load") {
          throw Error("Persistent context loss retained an unpaintable image");
        }
        if ((await viewer.load(scan)).value !== 13) throw Error("Cannot reload after context loss");
      } finally {
        viewer.dispose();
        node.remove();
      }
    }
    // A provider can start another read synchronously when it receives an
    // abort. The newest operation must still be reachable for cancellation.
    async function reenter(action) {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node);
      const first = Promise.withResolvers(), retry = Promise.withResolvers(), release = Promise.withResolvers();
      const loads = [];
      viewer.on("loading", event => loads.push(event.id));
      let stall = false, attempts = 0, restarted;
      const source = { size: bytes.length, async read(offset, length, signal) {
        if (stall) {
          if (++attempts === 1) {
            signal.addEventListener("abort", () => {
              if (action === "dispose") viewer.dispose();
              else restarted = start(3);
            }, { once: true });
            first.resolve(signal);
          } else retry.resolve(signal);
          await release.promise;
        }
        return bytes.slice(offset, offset + length);
      } };
      function start(frame) {
        const pending = action === "seek" ? viewer.setFrame(frame) :
          action === "probe" ? viewer.sampleSeries() : viewer.load(source);
        return pending.then(() => "published", error => error.name);
      }
      try {
        if (action === "seek" || action === "probe") await viewer.load(source, { mode: "paged" });
        stall = true;
        const a = start(1);
        const old = await first.promise;
        const b = start(2);
        if (!old.aborted) throw Error("First operation still active");
        if (action === "dispose") {
          if (!viewer.disposed || attempts !== 1) throw Error("Read started after disposal");
        } else {
          const latest = await retry.promise;
          if (action === "seek") await viewer.setFrame(0);
          else if (action === "probe") viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 3] });
          else viewer.dispose();
          if (!latest.aborted || attempts !== 2) throw Error("Lost the latest controller");
          if (action === "load" && loads.join() !== "1,3") throw Error("Published an obsolete load");
          if (await restarted !== "AbortError") throw Error("Restart escaped cancellation");
        }
        if (await a !== "AbortError" || await b !== "AbortError") throw Error("Superseded read succeeded");
      } finally {
        release.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function subscribers() {
      const node = document.body.appendChild(document.createElement("div"));
      let onCancel;
      const viewer = createViewer(node, { clock: {
        now: () => 0, request: () => 1, cancel() { onCancel?.(); }
      } });
      try {
        const samples = [], ready = [], lifetime = new AbortController();
        let replacement;
        viewer.on("selection", event => {
          if (event.id === 2 && event.origin === "load") {
            viewer.setPosition({ space: "storedVoxel", xyz: [1,2,3] });
          }
        });
        viewer.on("selection", event => samples.push(event.value));
        viewer.on("ready", event => {
          if (event.id === 1) replacement = viewer.load(bytes);
          if (event.id === 3) lifetime.abort();
        });
        viewer.on("ready", event => ready.push(event.id));
        const first = await viewer.load(bytes).catch(error => error.name);
        await replacement;
        if (first !== "AbortError" || samples.join() !== "232,321" || viewer.selection.value !== 321) {
          throw Error("Superseded selection reached a later subscriber");
        }
        const third = await viewer.load(bytes, { signal: lifetime.signal }).catch(error => error.name);
        if (third !== "AbortError" || ready.join() !== "2" || viewer.selection) {
          throw Error("Delivered readiness for a replaced or cancelled image");
        }
        let reads = 0;
        const scan = createScalarImage({ dimensions: [3,3,3], read(i) { reads++; return i; },
          affineMM: [[1,0,0,0],[0,1,0,0],[0,0,1,0]] });
        let last;
        viewer.on("ready", () => viewer.setPosition({ space: "storedVoxel", xyz: [2,2,2] }));
        viewer.on("ready", event => { last = event; });
        const result = await viewer.load(scan);
        const count = reads;
        if (last.value !== 26 || result !== last || viewer.selection !== result || reads !== count) {
          throw Error("Readiness and selection must share the last published measurement without resampling");
        }
        // A manual seek cancels the playback clock synchronously. The
        // host can select a different frame while releasing that callback.
        await viewer.load(bytes);
        onCancel = () => { replacement = viewer.setFrame(3); };
        viewer.play(5);
        const superseded = await viewer.setFrame(1).catch(error => error.name);
        await replacement;
        if (superseded !== "AbortError" || viewer.selection.value !== 3222 || viewer.playing) {
          throw Error("A superseded seek overwrote the frame selected during pause");
        }
      } finally {
        viewer.dispose();
        node.remove();
      }
    }
    async function edits(action, offset) {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node);
      const started = Promise.withResolvers(), release = Promise.withResolvers();
      let waiting = false;
      const source = { size: bytes.length, async read(start, length) {
        if (waiting && start === offset) {
          started.resolve();
          await release.promise;
          if (action === "failed") throw Error("failed reset");
        }
        return bytes.slice(start, start + length);
      } };
      try {
        await viewer.load(source, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        viewer.setDisplay({ colorMap: "viridis" });
        if (action === "restore" && offset === 492) await viewer.setVolume("alongside", { window: [0, 1000] });
        const state = viewer.capture(ref);
        if (state.volume) await viewer.setVolume("off");
        await viewer.setFrame(1);
        viewer.setDisplay({ colorMap: "hot", cursor: false });
        waiting = true;
        const pending = action === "restore" ? viewer.restore(ref, state) : viewer.reset();
        await started.promise;
        viewer.setDisplay({ zoom: 2 });
        viewer.setPosition({ space: "storedVoxel", xyz: [2, 2, 0] });
        viewer.setDisplay({ window: [0, 500] });
        release.resolve();
        const error = await pending.then(() => null, e => e.message);
        const failed = action === "failed";
        const map = { reset: "gray", restore: "viridis", failed: "hot" }[action];
        if (error !== (failed ? "failed reset" : null) || viewer.selection.value !== (failed ? 1022 : 22) ||
            viewer.display.zoom !== 2 || viewer.display.window?.join() !== "0,500" ||
            viewer.display.colorMap !== map || viewer.display.cursor !== !failed) {
          throw Error(action + " lost edits while waiting at " + offset);
        }
        if (state.volume && viewer.capture(ref).volume?.settings.window?.join() !== "0,500") {
          throw Error("Restored volume lost the later window edit");
        }
        waiting = false;
        await viewer.reset();
        if (viewer.selection.value !== 232 || viewer.display.zoom !== 1 || viewer.display.window !== null) {
          throw Error(action + " retained edits after navigation");
        }
      } finally {
        release.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function disposeDuringDisplayPreparation() {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node);
      const started = Promise.withResolvers(), release = Promise.withResolvers();
      let waiting = false;
      const source = { size: bytes.length, async read(start, length) {
        if (waiting && start === 352) {
          started.resolve();
          await release.promise;
        }
        return bytes.slice(start, start + length);
      } };
      try {
        await viewer.load(source, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        await viewer.setFrame(1);
        waiting = true;
        const pending = viewer.reset().then(() => null, error => error);
        await started.promise;
        let count = 0, failure;
        try {
          viewer.setDisplay({
            get zoom() {
              if (++count === 2) viewer.dispose();
              return 2;
            }
          });
        } catch (error) {
          failure = error;
        }
        release.resolve();
        const cancelled = await pending;
        if (count !== 2 || failure?.message !== "Viewer disposed" || !cancelled || node.children.length) {
          throw Error("Pending display validation used a retired image instead of the live viewer");
        }
      } finally {
        release.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function exercise(action) {
      const check = (ok, detail) => { if (!ok) throw Error(action + " " + detail); };
      const node = document.body.appendChild(document.createElement("div"));
      let tick, now = 0;
      const viewer = createViewer(node, { clock: {
        now: () => now,
        request(fn) { tick = fn; return 1; },
        cancel() { tick = undefined; }
      } });
      const errors = [], requests = [], selections = [], transitions = [];
      viewer.on("playback", event => transitions.push(event.playing));
      viewer.on("error", event => errors.push(event.stage));
      const started = Promise.withResolvers(), release = Promise.withResolvers();
      const lifetime = new AbortController();
      let failRecovery = false;
      let failPage = action === "read-error";
      // 280 bytes per frame. With five 70-byte slots, the third page of
      // frame one stalls after only the first page of frame zero was evicted.
      const whole = action === "pause";
      const source = { size: bytes.length, async read(offset, length, signal) {
        requests.push(offset);
        if (offset === (whole ? 632 : 772)) {
          started.resolve(signal);
          await release.promise;
          if (action === "restore") throw Error("failed restore");
          if (failPage) {
            failPage = false;
            throw Error("failed playback page");
          }
        } else if (failRecovery && offset === 352) {
          throw Error("failed recovery");
        }
        return bytes.slice(offset, offset + length);
      } };
      try {
        await viewer.load(source, { mode: "paged", signal: lifetime.signal,
          maxBytes: whole ? 704 : 422, chunkBytes: whole ? 280 : 70 });
        if (action === "recover-grid") viewer.setDisplay({ window: [1000,1255], cursor: false });
        viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 0] });
        const pixels = () => [...node.querySelectorAll("canvas")].map(canvas => canvas.toDataURL()).join();
        const before = pixels();
        viewer.on("selection", event => selections.push(event.frame));
        let pending;
        if (action === "restore") {
          const state = structuredClone(viewer.capture(ref));
          state.selection.frame = 1;
          state.selection.display.zoom = 2;
          pending = viewer.restore(ref, state).catch(error => error.message);
        } else {
          viewer.play(5);
          now = 220;
          pending = tick();
          tick = undefined;
        }
        const signal = await started.promise;
        requests.length = 0;
        failRecovery = action === "failure";
        check(viewer.selection.frame === 0 && viewer.selection.value === 21, "retain visible scalar");
        if (action === "hidden") {
          const slice = node.querySelector("canvas");
          slice.focus();
          check(!await viewer.setVolume("only") && viewer.volumeMode === "off" &&
            document.activeElement === slice && pixels() === before, "retain slices during page eviction");
          let rejected = false;
          try { viewer.capture(ref); } catch { rejected = true; }
          check(rejected, "no partial session");
          check(await viewer.exportPNG().then(() => false, () => true), "no partial PNG");
          const lightbox = { ...viewer.display.lightbox, first: 99 };
          try { viewer.setDisplay({ layout: "lightbox", lightbox }); } catch { /* invalid slice */ }
          check(viewer.display.layout === "three", "reject invalid layout during page replacement");
          viewer.setPosition({ space: "storedVoxel", xyz: [2, 2, 0] });
          check(selections.length === 0 && pixels() === before, "no partial render or selection");
          Object.defineProperty(document, "hidden", { value: true, configurable: true });
          try {
            document.dispatchEvent(new Event("visibilitychange"));
            viewer.play(5);
            check(!viewer.playing, "ignore play while hidden");
          }
          finally { delete document.hidden; }
        } else if (action === "pagehide") window.dispatchEvent(new Event("pagehide"));
        else if (action === "abort") lifetime.abort();
        else if (action === "dispose") viewer.dispose();
        else if (action === "manual") await viewer.setFrame(3);
        else if (action === "replace") await viewer.load(bytes);
        else if (action === "read-error" || action === "recover-grid" || action === "lost-grid") {
          const [first, second] = node.querySelectorAll("canvas");
          first.focus();
          losePanel(first);
          losePanel(second);
          first.dispatchEvent(new Event("contextrestored"));
          if (action !== "lost-grid") second.dispatchEvent(new Event("contextrestored"));
          check(!errors.length && pixels() !== before && await viewer.exportPNG().then(() => false, () => true),
            "defer restoration until the displayed frame is resident");
          release.resolve();
          await pending;
          if (action === "recover-grid") {
            check(!errors.length && selections.join() === "1" && viewer.selection.value === 1021 &&
              viewer.capture(ref).selection.frame === 1 && document.activeElement === first, "commit replacement once");
            // The centres sample (2,3,0), (2,2,1) and (1,3,1). The window
            // removes frame one's 1000 offset, leaving 100*k + 10*j + i.
            const colors = [32, 122, 131].map(v => [v,v,v,255].join());
            await checkRecoveredGrid(viewer, node, colors, "Frame 1. Value 1021.");
            return;
          }
          check(!viewer.playing && !tick && transitions.join() === "true,false", "pause after failed page");
          check(errors.join() === "playback" && !selections.length, "report once without publishing the failed frame");
          if (action === "lost-grid") {
            check(requests.includes(352) && viewer.selection.value === 21 &&
              viewer.capture(ref).selection.frame === 0, "recover evicted pages while the second panel is lost");
            check(await viewer.exportPNG().then(() => false, () => true), "block export until the last repaint");
            second.dispatchEvent(new Event("contextrestored"));
          }
          check(viewer.selection.value === 21 && pixels() === before &&
            viewer.capture(ref).selection.frame === 0, "restore prior measurement and pixels");
          await viewer.setFrame(1);
          check(viewer.selection.value === 1021 && selections.join() === "1" && errors.length === 1, "retry failed page");
          return;
        } else if (action === "restore") {
          viewer.pause();
          check(!signal.aborted, "pause must not interrupt manual navigation");
          release.resolve();
          check(await pending === "failed restore" && viewer.display.zoom === 1, "reject failed restore");
        } else viewer.pause();

        // An uncooperative provider must not delay cancellation or publish
        // the old frame when its promise eventually resolves.
        if (action !== "restore") check(signal.aborted, "cancel range");
        await pending;
        release.resolve();
        await new Promise(resolve => setTimeout(resolve, 0));
        check(!viewer.playing && !tick && !selections.includes(1), "ignore stale frame");
        if (action === "hidden" || action === "pagehide") {
          check(transitions.join() === "true,false", "notify the host when hidden");
        }
        const expected = { manual: "1192,1262,1332,1402", pause: "", replace: "", abort: "", dispose: "" };
        check(requests.join() === (expected[action] ?? "352"), "unexpected reads " + requests);
        if (["failure", "abort", "dispose"].includes(action)) {
          const expectedError = action === "failure" ? "load" : "";
          check(errors.join() === expectedError && !viewer.selection && !node.querySelector("canvas"), "clear session");
        } else {
          const value = { manual: 3021, replace: 232, hidden: 22 }[action] ?? 21;
          check(!errors.length && viewer.selection.value === value, "final value " + viewer.selection?.value);
          check(viewer.capture(ref).selection.frame === (action === "manual" ? 3 : 0), "settled session");
        }
      } finally {
        release.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function traceDuringSeek(outcome) {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node);
      const blocked = Promise.withResolvers(), release = Promise.withResolvers(), finish = Promise.withResolvers();
      const reads = [];
      let active = false, held, reload;
      try {
        await viewer.load({ size: bytes.length, async read(offset, length, signal) {
          if (active && length === 2) {
            reads.push(offset);
            // A host can ignore abort. Its late reply must never enter the trace.
            if (outcome !== "recovery" && offset === 934 && !held) {
              held = signal;
              if (outcome === "dispose" || outcome === "reload") {
                signal.addEventListener("abort", () => {
                  if (outcome === "dispose") viewer.dispose();
                  else reload = viewer.load(bytes);
                }, { once: true });
              }
              blocked.resolve();
              await release.promise;
              return new Uint8Array(2);
            }
          }
          if (active && offset === 772 && outcome === "recovery") {
            blocked.resolve();
            await finish.promise;
            throw Error("failed frame");
          }
          return bytes.slice(offset, offset + length);
        } }, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        const point = { space: "storedVoxel", xyz: [1, 2, 0] };
        viewer.setPosition(point);
        active = true;
        const sample = () => viewer.sampleSeries().then(rows => rows.map(r => r.value).join(), e => e.name);
        if (outcome === "recovery") {
          const failed = viewer.setFrame(1).then(() => null, error => error.message);
          await blocked.promise;
          const stop = new AbortController();
          const cancelled = viewer.sampleSeries({ signal: stop.signal }).then(() => null, e => e);
          const reason = Error("trace closed");
          stop.abort(reason);
          if (await cancelled !== reason) throw Error("Queued trace did not stop with the caller's reason");
          const old = sample();
          const close = new AbortController();
          let trace;
          close.signal.addEventListener("abort", () => { trace = sample(); }, { once: true });
          const replaced = viewer.sampleSeries({ signal: close.signal }).then(() => "settled", e => e.name);
          close.abort();
          if (await replaced !== "AbortError" || !trace) throw Error("Lost the replacement trace");
          if (await old !== "AbortError" || reads.length) throw Error("Queued trace survived replacement");
          finish.resolve();
          if (await failed !== "failed frame" || viewer.image.sample(point, 0) !== 21) {
            throw Error("Trace blocked recovery of the displayed voxel");
          }
          // Frame zero's first page was evicted. It must be resident again
          // before the trace starts, so there is no scalar read at 374.
          if (await trace !== "21,1021,2021,3021" || reads.join() !== "654,934,1214") {
            throw Error("Probed before recovery at offsets " + reads);
          }
        } else {
          const trace = sample();
          await blocked.promise; // Completed frames 0 and 1, stalled on frame 2.
          const moved = viewer.setFrame(3).then(() => "settled", error => error.name);
          if (!held.aborted) throw Error("A stalled scalar read still owns the queue during a seek");
          if (outcome === "dispose" || outcome === "reload") {
            const result = await moved;
            if (await trace !== "AbortError" || result !== "AbortError") {
              throw Error("Stale seek after trace cancellation and " + outcome + ": " + result);
            }
            await reload;
            if (outcome === "dispose" ? !viewer.disposed || node.firstChild : viewer.selection?.value !== 232) {
              throw Error("Lost the replacement during scalar cancellation");
            }
            return;
          }
          if (outcome === "cursor") viewer.setPosition({ space: "storedVoxel", xyz: [2, 2, 0] });
          if (await moved !== "settled") throw Error("Interrupted frame navigation");
          if (viewer.selection.value !== (outcome === "cursor" ? 3022 : 3021)) throw Error("Wrong frame after seek");
          const result = await trace;
          if (outcome === "cursor" ? result !== "AbortError" || reads.join() !== "654,934" :
              result !== "21,1021,2021,3021" || reads.join() !== "654,934,934") {
            throw Error("Stale trace or repeated completed reads: " + result + " at " + reads);
          }
        }
      } finally {
        release.resolve();
        finish.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function pendingCursor(outcome) {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node);
      const started = Promise.withResolvers(), release = Promise.withResolvers();
      const recovery = Promise.withResolvers(), late = Promise.withResolvers();
      let recovering = false, probeReads = 0;
      try {
        await viewer.load({ size: bytes.length, async read(offset, length, signal) {
          if (length === 2) probeReads++;
          if (offset === 772) {
            started.resolve();
            await release.promise;
            if (["recovered", "failure", "superseded"].includes(outcome)) {
              recovering = true;
              throw Error("seek failed");
            }
          }
          if (recovering && offset === 352) {
            if (outcome === "failure") throw Error("recovery failed");
            if (outcome === "superseded") {
              recovery.resolve(signal);
              await late.promise;
            }
          }
          return bytes.slice(offset, offset + length);
        } }, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        viewer.setPosition({ space: "storedVoxel", xyz: [1, 2, 0] });
        const finding = viewer.captureFinding(ref);
        const seen = [];
        viewer.on("selection", s => seen.push(s.value));
        const pending = viewer.setFrame(1).then(() => "ready", e => e.name === "AbortError" ? e.name : e.message);
        await started.promise;
        probeReads = 0; // Exclude the short final header read.
        viewer.setPosition({ space: "storedVoxel", xyz: [2, 2, 0] });
        if (viewer.selection.value !== 21) throw Error("Partial frame changed selection");
        // The old voxel is still displayed. A probe must not publish its
        // signal for the new cursor or hold up any frame recovery.
        const stale = viewer.sampleSeries().then(() => "published", e => e.name);
        if (outcome === "paint" || outcome === "edit") {
          // Reject the draw after the frame has loaded. A newer host edit
          // during that draw must still take precedence over the queued one.
          const ctx = node.querySelector("canvas").getContext("2d");
          const paint = ctx.putImageData;
          ctx.putImageData = () => {
            ctx.putImageData = paint;
            if (outcome === "edit") viewer.setPosition({ space: "storedVoxel", xyz: [3, 2, 0] });
            throw Error("paint failed");
          };
        }
        // A replacement may have reloaded the whole prior frame before
        // discovering that the saved finding no longer matches its voxel.
        const panel = node.querySelectorAll("canvas")[1];
        const lost = outcome === "lost" || outcome === "trim";
        if (lost) losePanel(panel);
        const rejection = outcome === "finding" && viewer.restoreFinding(ref, { ...finding, value: 99 })
          .then(() => "accepted", error => error.name);
        release.resolve();
        if (outcome === "superseded") {
          // The failed seek evicted frame zero's first page. Seek again
          // while the host is still holding that page for recovery.
          const signal = await recovery.promise;
          await viewer.setFrame(3);
          if (!signal.aborted) throw Error("New seek left the recovery read active");
          late.resolve();
        }
        const result = await pending;
        if (await stale !== "AbortError" || probeReads) throw Error("Read a stale cursor trace");
        if (rejection && await rejection !== "RangeError") throw Error("Restored a changed finding");
        if (outcome === "failure") {
          if (result !== "recovery failed" || viewer.selection) throw Error("Retained failed frame");
          return;
        }
        if (lost) {
          if (result !== "Canvas 2D unavailable" || viewer.selection?.value !== 21 || seen.length) {
            throw Error("Unexpected measurement during context loss");
          }
          if (outcome === "trim") viewer.setDisplay({ layout: "axial" });
          else panel.dispatchEvent(new Event("contextrestored"));
        }
        const frame = { success: 1, edit: 1, superseded: 3 }[outcome] ?? 0;
        const expected = { success: "ready", recovered: "seek failed", superseded: "AbortError", paint: "paint failed",
          edit: "paint failed", finding: "AbortError", lost: "Canvas 2D unavailable", trim: "Canvas 2D unavailable" };
        const values = outcome === "edit" ? [23, 1023, 2023, 3023] : [22, 1022, 2022, 3022];
        const trace = await viewer.sampleSeries();
        if (result !== expected[outcome] || viewer.selection.frame !== frame || seen.join() !== String(values[frame]) ||
            viewer.selection.value !== trace[frame].value || trace.map(sample => sample.value).join() !== values.join()) {
          throw Error("Trace does not match the settled cursor after " + outcome);
        }
      } finally {
        release.resolve();
        late.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function lostContext(moveFocus) {
      const node = document.body.appendChild(document.createElement("div"));
      const viewer = createViewer(node);
      const started = Promise.withResolvers(), release = Promise.withResolvers();
      try {
        await viewer.load({ size: bytes.length, async read(offset, length) {
          if (offset === 1052) {
            started.resolve();
            await release.promise;
          }
          return bytes.slice(offset, offset + length);
        } }, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        const planes = node.querySelector(".brainbrowser-planes");
        const slice = planes.querySelector("canvas");
        slice.focus();
        if (!await viewer.setVolume("only")) return; // Headless fallback without WebGL2.
        const canvas = node.querySelector(".brainbrowser-volume canvas");
        await viewer.setFrame(1);
        // Hidden planes should repaint only when needed for the fallback.
        const ctx = slice.getContext("2d");
        slice.dispatchEvent(new Event("contextlost"));
        ctx.clearRect(0, 0, slice.width, slice.height);
        const linked = await viewer.setVolume("alongside").then(() => "accepted", error => error.message);
        if (linked !== "Canvas 2D unavailable" || viewer.volumeMode !== "only" ||
            !planes.hidden || document.activeElement !== canvas || viewer.selection.frame !== 1) {
          throw Error("A failed switch to linked slices disrupted the active volume");
        }
        slice.dispatchEvent(new Event("contextrestored"));
        if (ctx.getImageData(0, 0, 1, 1).data[3] !== 0 || viewer.volumeMode !== "only" ||
            !planes.hidden || document.activeElement !== canvas || viewer.selection.frame !== 1) {
          throw Error("A hidden slice restoration redrew the grid or disrupted the active volume");
        }
        // The first page will be gone while frame 2 is in flight.
        viewer.setPosition({ space: "storedVoxel", xyz: [2, 3, 0] });
        const pending = viewer.setFrame(2);
        await started.promise;
        const press = key => canvas.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        press("ArrowRight");
        press("Enter");
        if (!canvas.getAttribute("aria-description")?.includes("Frame 1. Value 1032.")) {
          throw Error("Aiming lost the visible measurement during a seek");
        }
        press("Enter");
        if (node.querySelector(".brainbrowser-volume [role=status]").textContent !== "Waiting for the image frame" ||
            viewer.selection.value !== 1032) throw Error("Announced a pick before its frame was displayed");
        viewer.setPosition({ space: "storedVoxel", xyz: [2, 3, 2] });
        if (!await viewer.setVolume("off") || viewer.volumeMode !== "only" || !planes.hidden ||
            document.activeElement !== canvas || viewer.selection.frame !== 1) {
          throw Error("Revealed frame zero while replacing frame one");
        }
        canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        if (!planes.hidden || viewer.volumeMode !== "off" || viewer.selection.frame !== 1 ||
            !node.contains(document.activeElement) || document.activeElement.getAttribute("role") !== "status") {
          throw Error("Context loss exposed stale slices or lost keyboard focus");
        }
        if (moveFocus) {
          node.tabIndex = -1;
          node.focus();
        }
        release.resolve();
        await pending;
        if (planes.hidden || ctx.getImageData(0, 0, 1, 1).data[3] !== 255 ||
            document.activeElement !== (moveFocus ? node : slice) || viewer.selection.value !== 2232 ||
            !slice.getAttribute("aria-description")?.includes("Frame 2. Value 2232.")) {
          throw Error("Did not restore the new frame on WebGL fallback");
        }
      } finally {
        release.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    async function timed(action, run) {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("Timed out during " + action)), 3000);
      });
      try { await Promise.race([run(), timeout]); }
      finally { clearTimeout(timer); }
    }
    for (const action of ["pause", "hidden", "pagehide", "manual", "replace", "abort", "dispose", "restore", "failure",
      "read-error", "recover-grid", "lost-grid"]) {
      await timed(action, () => exercise(action));
    }
    for (const action of ["load", "dispose", "seek", "probe"]) {
      await timed("reentrant " + action, () => reenter(action));
    }
    await timed("reentrant subscriptions", subscribers);
    await timed("disposal during pending display preparation", disposeDuringDisplayPreparation);
    await timed("shorter Lightbox stack", shorterStack);
    await timed("decoder failure during navigation", failedDraw);
    for (const outcome of ["resume", "cursor", "recovery", "dispose", "reload"]) {
      await timed("trace during seek " + outcome, () => traceDuringSeek(outcome));
    }
    for (const outcome of ["success", "recovered", "failure", "superseded", "paint", "edit", "finding", "lost", "trim"]) {
      await timed("pending cursor " + outcome, () => pendingCursor(outcome));
    }
    for (const moveFocus of [false, true]) {
      await timed("context loss during page eviction", () => lostContext(moveFocus));
    }
    // Stall before the first eviction and again once the visible frame is incomplete.
    for (const action of ["reset", "restore", "failed"]) {
      for (const offset of [352, 492]) await timed(action, () => edits(action, offset));
    }
  }, [...reportFixture()]);
  console.log("Playback passed pause, visibility, replacement, cancellation, reset, restore edits, mode switches and two-panel recovery");
}
