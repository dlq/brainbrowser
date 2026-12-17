// SPDX-License-Identifier: AGPL-3.0-or-later
// Test-only binding for the pinned native imaging sidebar. Its navigation
// and signal plot read synchronously, as in the web prototype.
import { navigation } from "./adapter.mjs";
import { faceOctant } from "../../vendor/viewer/volume3d.mjs";
import { resolveSignalTiming, type SignalTiming } from "../../src/webview/voxelSignal.js";
import { createViewer, type Octant, type SlicePlane } from "../../vendor/viewer/index.mjs";
import { VoxelInspection, goToPosition } from "../../src/webview/viewerState.js";
import type { ImageControl, ImageState, LightboxSettings } from "../../src/webview/imageViewTypes.js";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();

async function mount() {
  const container = document.querySelector<HTMLElement>(".image-renderer")!;
  const gzip = container.querySelector("canvas")!.dataset.gzip === "true";
  container.replaceChildren();
  const viewer = createViewer(container, { centerSpace: "rasVoxel", display: { cursor: true, window: [0, 255] } });
  const button = document.querySelector<HTMLButtonElement>("#save-screenshot")!;
  const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
  const status = document.getElementById("load-status")!;
  const state: ImageState = {
    status: "Loading", previewFrames: 0, loadedFrames: 0, navigationEnabled: false, information: [],
    playbackRate: 5, position: "", display: {
      layout: "multiplanar", colormap: "gray", minimum: 0, maximum: 255, crosshair: true, frame: 1,
      orientation: "neurological", volumeMode: "cutaway", cutawayCorner: ["right", "anterior", "superior"]
    }
  };
  const d = state.display;
  let recorded: SignalTiming = {};
  const inspection = new VoxelInspection(state, publish);
  const lifetime = new AbortController();
  const { signal } = lifetime;
  function close() {
    inspection.cancel();
    lifetime.abort();
    viewer.dispose();
  }
  window.addEventListener("pagehide", close, { once: true, signal });
  function publish() {
    const image = viewer.image, selected = viewer.selection;
    if (!selected || !image || signal.aborted) return;
    d.frame = selected.frame + 1;
    state.playing = viewer.playing;
    const timing = resolveSignalTiming(image.frames, recorded, {
      units: 8, step: image.timing?.stepSeconds ?? 0, offset: image.timing?.offsetSeconds ?? 0
    });
    // Only publish the series after validation. ImageView caches the last
    // trace when an incremental state message omits its signal.
    inspection.update(navigation(viewer), d.frame, image.frames, image.frames, timing);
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
    if (action === "cancel" && !state.loadedFrames) return lifetime.abort();
    if (action === "signalTiming") {
      if (!value || typeof value !== "object") return;
      const { step, starts, units } = value as SignalTiming;
      recorded = {
        step: step && Number.isFinite(step) && step > 0 ? step : undefined,
        starts: Array.isArray(starts) && starts.length <= 100000 && starts.length > 1 &&
          starts.every((t, i) => Number.isFinite(t) && (!i || t > starts[i - 1])) ? starts : undefined,
        units: typeof units === "string" ? units.slice(0, 80) : undefined
      };
      inspection.cancel();
      if (state.loadedFrames) publish();
      return;
    }
    if (!state.navigationEnabled || (!state.loadedFrames && action !== "position" && action !== "move")) return;
    const adapter = navigation(viewer);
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

  // The real host sends at most one chunk per request. Keep reads
  // demand-driven even when the decoder is waiting for a gzip block.
  let output: ReadableStreamDefaultController<Uint8Array> | undefined;
  const bytes = new ReadableStream<Uint8Array>({
    start(controller) { output = controller; },
    pull() { api.postMessage("readNiftiChunk"); },
    cancel() { output = undefined; api.postMessage("cancelNiftiRead"); }
  }, { highWaterMark: 0 });
  cancel.onclick = () => lifetime.abort();
  button.onclick = () => api.postMessage({ type: "saveScreenshot" });
  window.addEventListener("message", async ({ origin, data }) => {
    if (origin !== location.origin || !data) return;
    if (data.type === "niftiChunk" && data.bytes instanceof ArrayBuffer) output?.enqueue(new Uint8Array(data.bytes));
    if (data.type === "niftiEnd" || data.type === "niftiReadError") {
      if (data.type === "niftiEnd") output?.close();
      else output?.error(new Error("Read failed"));
      output = undefined;
    }
    if (data.type === "imageControl") await handle(data.control);
    if (!state.loadedFrames) return;
    if (data === "inspect") api.postMessage({ type: "session", state: viewer.capture({ id: "fixture", revision: "1" }) });
    if (data.type === "captureFinding") {
      api.postMessage({ type: "findingCaptured", finding: viewer.captureFinding(data.source, data.note) });
    }
    if (data.type === "captureScreenshot") {
      const blob = await viewer.exportPNG({ panels: "visible", caption: [data.imageName,
        d.layout + " · Volume " + d.frame] });
      api.postMessage({ type: "screenshotCaptured", request: data.request, bytes: await blob.arrayBuffer() });
    }
  }, { signal });
  viewer.on("preview", sample => {
    state.previewFrames = sample.frames;
    status.textContent = state.status = "Preview";
    state.navigationEnabled = true;
    publish();
  });
  viewer.on("selection", selected => {
    if (selected.origin === "load") return;
    publish();
  });
  viewer.on("playback", ({ playing }) => {
    if (state.playing !== playing) publish();
  });
  api.postMessage({ type: "imageReady" });
  try {
    await viewer.load(bytes, { signal, compression: gzip ? "gzip" : "none", chunkBytes: 65536 });
    await layout("quad");
    signal.throwIfAborted();
    const image = viewer.image!;
    state.information = [{ label: "Dimensions", value: image.dimensions.join(" × ") + " voxels" }];
    state.navigationEnabled = true;
    state.previewFrames = 0;
    state.loadedFrames = image.frames;
    button.disabled = false;
    status.textContent = state.status = "Ready";
    publish();
  } catch {
    const message = signal.aborted ? "Cancelled" : "Unable to load image";
    close();
    status.textContent = message;
    api.postMessage({ type: "imageState", status: message, display: d, position: "", information: [],
      previewFrames: 0, loadedFrames: 0, navigationEnabled: false } satisfies ImageState & { type: string });
  } finally {
    cancel.hidden = true;
  }
}

void mount();
