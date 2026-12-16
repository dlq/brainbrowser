// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadProgressiveNifti, measureVoxel, openNiftiSeries } from "./geometry/index.mjs";

// Only this host knows the URL and immutable length of the synthetic source.
const size = 1472;
async function read(offset, length, signal) {
  const end = offset + length - 1;
  const response = await fetch("./sample.nii", {
    headers: { Range: "bytes=" + offset + "-" + end }, signal
  });
  if (response.status !== 206 || response.headers.get("Content-Range") !== "bytes " + offset + "-" + end + "/" + size ||
      Number(response.headers.get("Content-Length")) !== length || response.headers.has("Content-Encoding")) {
    await response.body?.cancel();
    throw new Error("Unexpected range response");
  }
  return new Uint8Array(await response.arrayBuffer());
}

export function mountRemote(section) {
  const byId = id => section.querySelector("#remote-" + id);
  const column = byId("i"), frame = byId("frame"), strategy = byId("strategy");
  const cancel = section.querySelector("#cancel-remote");
  const details = section.querySelector("details");
  const preview = section.querySelector(".preview");
  const canvas = byId("slice");
  const ctx = canvas.getContext("2d");
  let controller, image;

  function update() {
    if (!image) return;
    const i = Number(column.value), t = Number(frame.value);
    if (image.isResident && !image.isResident(t, 3)) return;
    const point = { space: "storedVoxel", xyz: [i, 2, 3] };
    const pixels = ctx.createImageData(5, 7);
    for (let n = 0; n < 35; n++) {
      const value = image.sample({ space: "storedVoxel", xyz: [n % 5, 6 - Math.floor(n / 5), 3] }, t);
      const level = (value - t * 1000) / 2;
      pixels.data.set([level, level, level, 255], n * 4);
    }
    ctx.putImageData(pixels, 0, 0);
    preview.querySelector("i").style.left = i * 20 + "%";
    byId("value").textContent = image.sample(point, t);
    byId("point").textContent = "Voxel (" + point.xyz.join(", ") + ") · t = " + t;
    const frames = image.isResident || image.frames === 1 ? [t] : [0, 3];
    byId("report").textContent = JSON.stringify(measureVoxel(image, point, frames), null, 2);
    details.hidden = preview.hidden = false;
    frame.disabled = image.frames === 1;
  }

  function reset(stage) {
    controller?.abort();
    controller = image = undefined;
    byId("memory").textContent = "";
    cancel.disabled = preview.hidden = details.hidden = true;
    frame.value = 0;
    byId("stage").textContent = stage;
  }

  async function loadSelected() {
    const series = image;
    const selected = Number(frame.value);
    frame.disabled = true;
    byId("stage").textContent = "Reading";
    preview.hidden = details.hidden = true;
    try {
      await series.loadFrame(selected);
      if (series !== image) return;
      update();
      byId("memory").textContent = series.cachedBytes + " bytes cached · " + series.capacityBytes + " byte limit";
      byId("stage").textContent = "Frame " + selected;
    } catch (error) {
      if (series === image) reset(error.message);
    }
  }

  section.querySelector("#load-remote").onclick = async () => {
    reset("Loading");
    controller = new AbortController();
    const { signal } = controller;
    let received = 0;
    cancel.disabled = false;
    byId("bytes").textContent = "0 / " + size + " bytes";
    try {
      const paged = strategy.value === "paged";
      const reader = {
        size,
        async read(offset, length, signal) {
          const bytes = await read(offset, length, signal);
          if (!signal.aborted) {
            received += bytes.byteLength;
            byId("bytes").textContent = paged ? received + " bytes read" : received + " / " + size + " bytes";
          }
          return bytes;
        }
      };
      if (paged) {
        const series = await openNiftiSeries(reader, { signal, maxBytes: 704, chunkBytes: 352 });
        if (signal.aborted) return;
        image = series;
        return loadSelected();
      }
      const full = await loadProgressiveNifti(reader, {
        signal, maxBytes: 4096, maxPreviewBytes: 1024, chunkBytes: 352,
        onHeader() { byId("stage").textContent = "Header"; },
        onPreview(first) {
          image = first;
          update();
          byId("stage").textContent = "Preview";
        }
      });
      if (signal.aborted) return;
      image = full;
      update();
      byId("stage").textContent = "Complete";
      cancel.disabled = true;
    } catch (error) {
      if (!signal.aborted) reset(error.message);
    }
  };
  strategy.onchange = () => {
    reset("Ready");
    byId("bytes").textContent = "0 / " + size + " bytes";
  };
  column.oninput = update;
  frame.oninput = () => image?.isResident ? loadSelected() : update();
  cancel.onclick = () => reset("Cancelled");
  window.addEventListener("pagehide", () => reset("Ready"));
}
