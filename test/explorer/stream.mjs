// SPDX-License-Identifier: AGPL-3.0-or-later
import { readNiftiStream } from "./src/webview/niftiStream.js";
import { viewerFixture } from "./src/test/viewerFixture.js";
import { createViewer } from "./vendor/viewer/index.mjs";

// Independent NIfTI-2 header around the same little-endian synthetic samples.
function version2(input) {
  const output = new Uint8Array(input.length - 352 + 544);
  const header = new DataView(output.buffer);
  header.setInt32(0, 540, true);
  output.set([110, 43, 50, 0, 13, 10, 26, 10], 4);
  header.setInt16(12, 4, true);
  header.setInt16(14, 16, true);
  [4n,32n,40n,24n,8n,1n,1n,1n].forEach((n,i) => header.setBigInt64(16 + i * 8, n, true));
  [1,2,2.5,3,2,1,1,1].forEach((n,i) => header.setFloat64(104 + i * 8, n, true));
  header.setBigInt64(168, 544n, true);
  header.setFloat64(176, 1, true);
  header.setInt32(348, 1, true);
  [2,0,0,-32, 0,2.5,0,-50, 0,0,3,-36].forEach((n,i) => header.setFloat64(400 + i * 8, n, true));
  header.setInt32(500, 10, true);
  output.set(input.subarray(352), 544);
  return output;
}

// Give the host reader and the package the same delayed response. The
// extension supplies a separate 3D preview. The package keeps one load ID.
export async function compareReaders(host, version, truncated) {
  const original = new Uint8Array(viewerFixture(8));
  const data = version === 1 ? original : version2(original);
  const first = (version === 1 ? 352 : 544) + 32 * 40 * 24 * 2;
  let response;
  const body = new ReadableStream({ start(controller) {
    response = controller;
    controller.enqueue(data.slice(0, 73));
    controller.enqueue(data.slice(73, first));
  } });
  const mount = document.createElement("div");
  document.body.append(mount);
  const viewer = createViewer(mount, { display: { cursor: false, window: [0, 255] } });
  const timeout = setTimeout(() => response.error(new Error("Missing first frame")), 5000);
  const position = { space: "storedVoxel", xyz: [9, 17, 8] };
  const log = [];
  const pixel = () => mount.querySelector('canvas[data-plane="axial"]').getContext("2d").getImageData(198,284,1,1).data[0];
  function record(total) {
    viewer.setPosition(position);
    const { value, worldMM } = viewer.selection;
    log.push([total, value, worldMM, pixel()]);
    response.enqueue(data.slice(first, truncated ? -1 : undefined));
    response.close();
  }
  try {
    if (host) {
      const complete = await readNiftiStream(body, async (frame, total) => {
        await viewer.load(new Uint8Array(frame));
        record(total);
      });
      await viewer.load(new Uint8Array(complete));
      viewer.setPosition(position);
    } else {
      let frames;
      viewer.on("header", header => { frames = header.frames; });
      viewer.on("preview", () => record(frames));
      await viewer.load(body);
    }
    await viewer.setFrame(7);
    const { frames, value, timeSeconds, worldMM } = viewer.selection;
    log.push([frames, value, worldMM, pixel(), timeSeconds]);
  } catch (error) {
    if (!truncated || !/truncat|ended before/i.test(error.message)) throw error;
    // Explorer owns the separately mounted preview and must withdraw it.
    if (host) viewer.dispose();
    log.push(["rejected", mount.querySelectorAll("canvas").length]);
  } finally {
    clearTimeout(timeout);
    viewer.dispose();
    if (mount.childElementCount || body.locked) throw new Error("Unreleased image or stream");
    mount.remove();
  }
  return log;
}
