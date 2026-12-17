// SPDX-License-Identifier: AGPL-3.0-or-later
// The extension passes only a synthetic ArrayBuffer. No filesystem or Node API.
const host = acquireVsCodeApi();
let violations = 0;
document.addEventListener("securitypolicyviolation", () => { violations++; });
window.addEventListener("message", async event => {
  if (event.data?.type !== "image") return;
  let stage = "module";
  try {
    const { createViewer } = await import(document.querySelector('meta[name="viewer"]').content);
    const target = document.querySelector("main");
    const ref = { id: "fixture", revision: "1" };
    const bytes = new Uint8Array(event.data.data);
    stage = "mount";
    const viewer = createViewer(target);
    await viewer.load(bytes, { mode: "paged", maxBytes: 704, chunkBytes: 280 });
    stage = "selection";
    viewer.setPosition({ space: "worldMM", xyz: [4,22,42] });
    await viewer.setFrame(3);
    const selection = viewer.selection;
    const values = (await viewer.sampleSeries()).map(item => item.value);
    stage = "display";
    viewer.setDisplay({ convention: "radiological" });
    const png = (await viewer.exportPNG(512)).type;
    const gpu = await viewer.setVolume("alongside", { cutaway: [1,-1,1] });
    const panels = target.querySelectorAll("canvas").length;
    const record = JSON.parse(JSON.stringify(viewer.capture(ref)));
    viewer.dispose();
    stage = "remount";
    const second = createViewer(target);
    await second.load(bytes);
    const replayed = (await second.restore(ref, record)).value;
    second.dispose();
    await new Promise(resolve => setTimeout(resolve, 0));
    host.postMessage({ type: "done", values, png, replayed, gpu, panels, index: selection.storedVoxel,
      ras: selection.rasVoxel, remaining: target.children.length, violations });
  } catch (error) { host.postMessage({ type: "error", name: error.name, stage }); }
});
host.postMessage({ type: "ready" });
