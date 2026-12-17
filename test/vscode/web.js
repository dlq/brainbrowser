// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel can request byte ranges from a single synthetic snapshot.
const host = acquireVsCodeApi();
const streamURL = new URL("stream.mjs", document.currentScript.src);
function reader({ size, snapshot }) {
  let next = 0, pending = 0, delivered = 0;
  return { size, read(offset, length, signal) {
    signal.throwIfAborted();
    const id = ++next;
    pending++;
    return new Promise((resolve, reject) => {
      function cleanup() {
        pending--;
        signal.removeEventListener("abort", abort);
        window.removeEventListener("message", reply);
      }
      function abort() {
        cleanup();
        reject(signal.reason);
      }
      function reply({ data }) {
        if (data?.type !== "bytes" || data.snapshot !== snapshot || data.id !== id) return;
        cleanup();
        if (!(data.data instanceof ArrayBuffer) || data.data.byteLength !== length) {
          return reject(new Error("Unexpected snapshot reply"));
        }
        delivered += length;
        resolve(new Uint8Array(data.data));
      }
      signal.addEventListener("abort", abort, { once: true });
      window.addEventListener("message", reply);
      host.postMessage({ type: "read", snapshot, id, offset, length });
    });
  }, get delivered() { return delivered; }, get pending() { return pending; } };
}

let violations = 0;
document.addEventListener("securitypolicyviolation", () => { violations++; });
window.addEventListener("message", async event => {
  if (event.data?.type !== "image") return;
  let stage = "module";
  try {
    const { createViewer } = await import(document.querySelector('meta[name="viewer"]').content);
    const target = document.querySelector("main");
    const ref = { id: "fixture", revision: "1" };
    const source = reader(event.data);
    stage = "mount";
    const viewer = createViewer(target);
    await viewer.load(source, { mode: "paged", maxBytes: 704, chunkBytes: 280 });
    host.postMessage({ type: "mounted" });
    stage = "selection";
    viewer.setPosition({ space: "worldMM", xyz: [4,22,42] });
    await viewer.setFrame(3);
    const selection = viewer.selection;
    const values = (await viewer.sampleSeries()).map(item => item.value);
    stage = "display";
    viewer.setDisplay({ convention: "radiological", window: [3000,3400], cursor: false });
    const blob = await viewer.exportPNG(768);
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const png = [blob.type, canvas.width, canvas.height,
      ...ctx.getImageData(96, 149, 1, 1).data, ...ctx.getImageData(160, 149, 1, 1).data];
    const gpu = await viewer.setVolume("alongside", { cutaway: [1,-1,1] });
    const panels = target.querySelectorAll("canvas").length;
    stage = "visible export";
    viewer.setDisplay({ colorMap: "hot" });
    const visible = await createImageBitmap(await viewer.exportPNG({
      panels: "visible", maxSize: 768, caption: ["Frame 4"]
    }));
    const size = [visible.width, visible.height];
    visible.close();
    const record = JSON.parse(JSON.stringify(viewer.capture(ref)));
    viewer.dispose();
    stage = "remount";
    const second = createViewer(target);
    await second.load(source, { chunkBytes: 280 });
    const replayed = (await second.restore(ref, record)).value;
    const colorMap = second.display.colorMap;
    second.dispose();
    stage = "HTTPS";
    const stream = event.data.inputs &&
      await (await import(streamURL.href)).verifyStream(host, createViewer, reader, event.data.inputs);
    await new Promise(resolve => setTimeout(resolve, 0));
    host.postMessage({ type: "done", stream, values, png, size, colorMap, replayed, gpu, panels, index: selection.storedVoxel,
      ras: selection.rasVoxel, remaining: target.children.length, violations });
  } catch (error) { host.postMessage({ type: "error", name: error.name, stage }); }
});
host.postMessage({ type: "ready" });
