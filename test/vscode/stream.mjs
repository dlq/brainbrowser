// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise cancellation and the complete pinned diffusion series through
// the actual extension bridge. The panel has no network permission.
export async function verifyStream(host, createViewer, reader, inputs) {
  const target = document.querySelector("main");
  const check = (ok, step) => {
    if (!ok) throw Object.assign(new Error(), { name: "Failed " + step });
  };
  const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const pixel = () => target.querySelector('[data-plane="axial"]')
    ?.getContext("2d").getImageData(290, 226, 1, 1).data[0];
  const results = [];
  for (const [index, input] of inputs.entries()) {
    const viewer = createViewer(target, { display: { layout: "axial", cursor: false, window: [0,255] } });
    const source = reader(input);
    const stop = new AbortController();
    const start = performance.now();
    const elapsed = () => performance.now() - start;
    const record = {};
    let previewOK, visible;
    viewer.on("header", () => { record.headerMS = elapsed(); });
    viewer.on("preview", () => {
      record.previewMS = elapsed();
      viewer.setPosition({ space: "storedVoxel", xyz: [47,63,34] });
      record.previewBytes = source.delivered;
      previewOK = viewer.selection?.provisional && viewer.selection.value === 108 && pixel() === 108;
      if (index === 0) {
        host.postMessage({ type: "cancel", snapshot: input.snapshot });
        stop.abort();
      } else visible = paint().then(() => {
        record.visibleMS = elapsed();
        record.visibleBytes = source.delivered;
        return viewer.selection?.provisional && pixel() === 108;
      });
    });
    try {
      const load = viewer.load(source, { compression: "gzip", chunkBytes: input.chunkBytes,
        maxCompressedBytes: input.size, maxBytes: 128 * 1024 ** 2, signal: stop.signal });
      if (index === 0) {
        const reason = await load.then(() => null, error => error.name);
        record.cancelMS = elapsed() - record.previewMS;
        check(reason === "AbortError" && !viewer.selection && !target.querySelector("canvas"), "cancellation");
      } else {
        await load;
        record.readyMS = elapsed();
        check(await visible && record.visibleBytes < input.size && source.delivered === input.size, "Visible preview");
        const selected = viewer.selection;
        check(selected.frames === 72 && !selected.provisional && selected.storedVoxel.join() === "47,63,34" &&
          [17.92401123,23.25366211,-6.62703705].every((v,i) => Math.abs(v-selected.worldMM[i]) < 1e-5),
          "Lost coordinates");
        const series = await viewer.sampleSeries();
        check(series.length === 72, "Trace length");
        const bytes = new DataView(new ArrayBuffer(144));
        series.forEach(({ frame, value }, i) => {
          check(frame === i && Number.isInteger(value) && Math.abs(value) < 32768, "Trace value");
          bytes.setInt16(2*i, value, true);
        });
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        record.traceSHA256 = Array.from(hash, v => v.toString(16).padStart(2, "0")).join("");
        check(record.traceSHA256 === "45ce41fd7c09e7be4425117cf251ba94d5df5ba70f3ef45a83189eefa9bd9f65",
          "NiBabel trace");
        // Sample the beginning, middle and end of the series, keeping
        // frame zero separate from the steady-state frame changes.
        record.seekMS = [];
        for (let j = 0; j < 24; j++) {
          const frame = 71 - j * 3;
          const from = performance.now();
          await viewer.setFrame(frame);
          await paint();
          const value = series[frame].value;
          check(viewer.selection.frame === frame && viewer.selection.value === value &&
            pixel() === Math.max(0, Math.min(255, value)), "Seek pixel");
          record.seekMS.push(performance.now() - from);
        }
      }
      check(previewOK && record.previewBytes < input.size && record.headerMS <= record.previewMS, "Preview");
    } finally {
      viewer.dispose();
      check(!target.childElementCount && source.pending === 0, "Disposal");
    }
    results.push(record);
  }
  return results;
}
