// SPDX-License-Identifier: AGPL-3.0-or-later
// Test-only binding for the pinned native imaging sidebar. Its navigation
// and signal plot read synchronously, as in the web prototype.
import { openImage } from "./adapter.mjs";
import { faceOctant } from "../../vendor/viewer/volume3d.mjs";
import type { Octant, SlicePlane } from "../../vendor/viewer/index.mjs";
import { VoxelInspection, goToPosition } from "../../src/webview/viewerState.js";
import type { ImageControl, ImageState, LightboxSettings } from "../../src/webview/imageViewTypes.js";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();

async function mount(bytes: ArrayBuffer) {
  const container = document.querySelector<HTMLElement>(".image-renderer")!;
  container.replaceChildren();
  const { viewer, adapter, image } = await openImage(bytes, container);
  const button = document.querySelector<HTMLButtonElement>("#save-screenshot")!;
  const state: ImageState = {
    status: "Ready", previewFrames: 0, loadedFrames: image.frames, navigationEnabled: true,
    information: [{ label: "Dimensions", value: image.dimensions.join(" × ") + " voxels" }],
    playbackRate: 5, position: "", display: {
      layout: "quad", colormap: "gray", minimum: 0, maximum: 255, crosshair: true, frame: 1
    }
  };
  const d = state.display;
  const inspection = new VoxelInspection(state, publish);
  window.addEventListener("pagehide", () => inspection.cancel(), { once: true });
  function publish() {
    const selected = viewer.selection;
    if (!selected) return;
    d.frame = selected.frame + 1;
    state.playing = viewer.playing;
    const timing = image.timing;
    inspection.update(adapter, d.frame, image.frames, image.frames, timing ? {
      step: timing.stepSeconds, offset: timing.offsetSeconds, source: "Header", units: "s"
    } : {});
    state.position = "Voxel " + selected.rasVoxel?.join(", ");
    api.postMessage({ type: "imageState", ...state });
  }

  async function layout(next: string) {
    const axes = ["axial", "coronal", "sagittal"] as const;
    const plane = axes.find(plane => plane === next);
    if (next === "lightbox") lightbox(state.lightbox?.settings ?? { plane: "axial" });
    else viewer.setDisplay({ layout: plane ?? "three" });
    const show = next === "quad" || next === "volume";
    const [x, y, z] = d.cutawayCorner!;
    const signs: Octant = [x === "right" ? 1 : -1, y === "anterior" ? 1 : -1, z === "superior" ? 1 : -1];
    container.dataset.layout = next;
    const active = await viewer.setVolume(!show ? "off" : next === "quad" ? "alongside" : "only", {
      cutawaySpace: "rasVoxel", cutaway: d.volumeMode === "cutaway" ? signs : null,
      camera: { ...faceOctant(signs), pitch: 35 * signs[2] }
    });
    d.layout = container.dataset.layout = show && !active ? "multiplanar" : next;
  }

  function lightbox(input: { plane: SlicePlane } | LightboxSettings) {
    const { plane } = input;
    const lastIndex = viewer.sliceCounts![{ axial: 2, coronal: 1, sagittal: 0 }[plane]] - 1;
    const settings = "first" in input ? input :
      { plane, first: 0, last: lastIndex, step: Math.max(1, Math.ceil(lastIndex / 11)) };
    const { first, last, step } = settings;
    const count = Math.floor((last - first) / step) + 1;
    if (![first,last,step].every(Number.isSafeInteger) || first < 0 || last > lastIndex ||
        first > last || step < 1 || count > 24) {
      if (state.lightbox) state.lightbox.error = "Choose up to 24 slices in range.";
      return;
    }
    viewer.setDisplay({ layout: "lightbox", lightbox: { plane, first, count, step } });
    state.lightbox = { settings, count, lastIndex };
  }

  // Only the trusted sidebar in this offline fixture issues commands.
  async function handle({ action, value }: ImageControl) {
    switch (action) {
      case "position": state.positionError = goToPosition(adapter, value)?.error; break;
      case "move": {
        const { axis, step } = value as { axis: string; step: number };
        const xyz = [...adapter.coordinates().voxel];
        xyz["xyz".indexOf(axis)] += step;
        goToPosition(adapter, { space: "voxel", coordinates: xyz });
        break;
      }
      case "frame": viewer.pause(); await viewer.setFrame(Number(value) - 1); break;
      case "playbackRate": state.playbackRate = Number(value); if (viewer.playing) viewer.play(state.playbackRate); break;
      case "play": viewer.play(state.playbackRate); break;
      case "pause": viewer.pause(); break;
      case "crosshair": viewer.setDisplay({ cursor: d.crosshair = Boolean(value) }); break;
      case "orientation": viewer.setDisplay({ convention: d.orientation = value as "radiological" | "neurological" }); break;
      case "colormap": viewer.setDisplay({ colorMap: d.colormap = value as "gray" | "hot" | "viridis" }); break;
      case "window":
        [d.minimum, d.maximum] = value as [number, number];
        viewer.setDisplay({ window: [d.minimum, d.maximum] });
        break;
      case "layout": await layout(String(value)); break;
      case "lightbox": lightbox(value as LightboxSettings); break;
      case "volumeMode": d.volumeMode = value as "cutaway" | "full"; await layout(d.layout); break;
      case "cutawayCorner": d.cutawayCorner = value as ImageState["display"]["cutawayCorner"]; await layout(d.layout); break;
      case "reset":
        await viewer.reset();
        Object.assign(d, { minimum: 0, maximum: 255, orientation: "neurological", crosshair: true,
          colormap: "gray", volumeMode: "cutaway", cutawayCorner: ["right", "anterior", "superior"] });
        state.lightbox = state.positionError = undefined;
        viewer.setDisplay({ cursor: true, window: [0, 255] });
        await layout("quad");
        break;
      default: throw new Error("Unexpected sidebar action " + action);
    }
    publish();
  }

  await handle({ action: "reset" });
  viewer.on("selection", () => {
    publish();
    // A playback tick stops its clock just after publishing the last frame.
    if (viewer.playing && d.frame === image.frames) requestAnimationFrame(publish);
  });
  button.disabled = false;
  button.onclick = () => api.postMessage({ type: "saveScreenshot" });
  const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
  cancel.hidden = true;
  document.getElementById("load-status")!.textContent = state.status;
  window.addEventListener("message", async ({ origin, data }) => {
    if (origin !== location.origin) return;
    if (data === "inspect") api.postMessage({ type: "session", state: viewer.capture({ id: "fixture", revision: "1" }) });
    if (data.type === "imageControl") await handle(data.control);
    if (data.type === "captureScreenshot") {
      const blob = await viewer.exportPNG({ panels: "visible", caption: [data.imageName,
        d.layout + " · Volume " + d.frame] });
      api.postMessage({ type: "screenshotCaptured", request: data.request, bytes: await blob.arrayBuffer() });
    }
  });
}

// The host sends the complete synthetic file in one message. Delayed reads
// and preview withdrawal are covered separately in stream.mjs.
window.addEventListener("message", function receive(event) {
  if (event.origin !== location.origin || event.data.type !== "niftiChunk") return;
  window.removeEventListener("message", receive);
  void mount(event.data.bytes);
});
api.postMessage({ type: "imageReady" });
api.postMessage("readNiftiChunk");
