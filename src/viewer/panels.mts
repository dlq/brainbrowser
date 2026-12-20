// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Position, ScalarImage } from "../geometry/index.mjs";
import type { ViewerLanguage } from "./language.mjs";
import type { PreparedOverlay } from "./overlay.mjs";
import { composePNG, PendingSliceContext, type PNGOptions } from "./png.mjs";
import { activeCanvas } from "./readout.mjs";
import { createSliceView, type SliceDisplay, type SliceView } from "./slices.mjs";
import { normalizeVolumeDisplay, type restoreSession, type VolumeDisplay, type VolumeMode } from "./state.mjs";
import type { createVolumeView } from "./volume3d.mjs";

type SavedScene = ReturnType<typeof restoreSession>["scene"];

// The viewer owns the scan and navigation. Panels own canvases, focus and
// the optional 3D renderer, including requests awaiting the lazy import.
interface PanelHost {
  requireImage(): void;
  readonly hasImage: boolean;
  readonly display: SliceDisplay;
  readonly pendingPosition?: Position;
  setPosition(position: Position): void;
  frameResident(): boolean;
  draw(mode: VolumeMode): void;
  redrawSlices(): void;
  fallback(cause: unknown): boolean;
}

export function mountPanels(element: HTMLElement, host: PanelHost, lang: ViewerLanguage) {
  const doc = element.ownerDocument;
  const { setPosition, frameResident, draw, redrawSlices, fallback } = host;
  const root = doc.createElement("div");
  root.className = "brainbrowser-viewer";
  const planes = root.appendChild(doc.createElement("div"));
  planes.className = "brainbrowser-planes";
  const scene = root.appendChild(doc.createElement("div"));
  scene.className = "brainbrowser-volume";
  scene.hidden = true;
  element.appendChild(root);

  let graphics = 0;
  let slices: SliceView | undefined;
  // A restore can outlive its paged seek while the 3D module is loading.
  let pendingScene: SavedScene;
  let volume: ReturnType<typeof createVolumeView> | undefined;
  let volumeDisplay: VolumeDisplay | undefined;
  let mode: VolumeMode = "off";
  let waiting: HTMLElement | undefined;
  let priorSlice: HTMLCanvasElement | null = null;

  function setLanguage(next: ViewerLanguage) {
    lang = next;
    root.lang = lang.locale;
    root.dir = lang.direction;
    if (waiting) waiting.textContent = lang.text("waitingForFrame");
    slices?.setLanguage(lang);
    volume?.setLanguage(lang);
  }
  setLanguage(lang);

  function showSlices(focus: boolean) {
    if (waiting) {
      focus ||= (waiting.getRootNode() as Document | ShadowRoot).activeElement === waiting;
      waiting.remove();
      waiting = undefined;
    }
    planes.hidden = false;
    if (focus) {
      const panel =
        priorSlice?.tabIndex === 0 && planes.contains(priorSlice)
          ? priorSlice
          : planes.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]');
      panel?.focus({ preventScroll: true });
    }
    priorSlice = null;
  }
  function releaseVolume() {
    graphics++;
    const returnFocus = host.hasImage && activeCanvas(scene);
    volume?.dispose();
    volume = undefined;
    volumeDisplay = undefined;
    mode = "off";
    scene.hidden = true;
    // In 3D-only mode the hidden slices can describe an older frame.
    // A lost context cannot wait for the paged read, but the slices can.
    if (planes.hidden && !frameResident()) {
      waiting = root.appendChild(doc.createElement("div"));
      waiting.setAttribute("role", "status");
      waiting.tabIndex = -1;
      waiting.textContent = lang.text("waitingForFrame");
      if (returnFocus) waiting.focus({ preventScroll: true });
    } else if (!waiting || !host.hasImage) showSlices(!!returnFocus);
  }

  function drawSlices(
    image: ScalarImage,
    position: Position,
    frame: number,
    display: SliceDisplay,
    layer?: PreparedOverlay
  ) {
    slices ??= createSliceView(
      planes,
      setPosition,
      () => host.pendingPosition,
      () => {
        if (mode !== "only") redrawSlices();
      },
      lang
    );
    slices.draw(image, position, frame, display, layer?.prepare(position, display, frame));
    if (waiting) showSlices(false);
  }

  function drawVolume(
    image: ScalarImage,
    position: Position,
    frame: number,
    display: SliceDisplay,
    layer?: PreparedOverlay
  ) {
    if (!volume || !volumeDisplay) return;
    const renderer = volume;
    try {
      renderer.draw(image, position, frame, volumeDisplay, display.colorMap, layer?.tint?.(frame));
    } catch (error) {
      if (volume === renderer && !fallback(error)) throw error;
    }
  }

  async function applyVolume(next: VolumeMode, overrides: Partial<VolumeDisplay>, restoring?: SavedScene) {
    host.requireImage();
    if (!["off", "only", "alongside"].includes(next)) throw new RangeError("Invalid volume mode");
    // Keep the displayed frame, its readout and keyboard focus together.
    const token = ++graphics;
    if (!frameResident()) return !!volume;
    if (!restoring) pendingScene = undefined;
    const active = () => token === graphics && (!restoring || pendingScene === restoring);
    if (next === "off") {
      // Unlike device loss, an explicit exit can keep a working 3D view
      // when the decoder refuses to read the current slices.
      if (planes.hidden) draw("off");
      if (token === graphics) releaseVolume();
      return false;
    }
    try {
      const { createVolumeView, defaultVolumeDisplay } = await import("./volume3d.mjs");
      if (!active() || !host.hasImage) return false;
      // Keep the previous renderer and focus until the linked slices
      // are ready. A borrowed decoder can supersede this request.
      if (next === "alongside") {
        draw("off");
        if (!active() || !host.hasImage) return false;
      }
      if (!frameResident()) return !!volume;
      scene.hidden = false;
      const settings = restoring?.settings ?? overrides;
      volumeDisplay = normalizeVolumeDisplay({
        ...defaultVolumeDisplay,
        window: host.display.window,
        ...volumeDisplay,
        ...settings
      });
      volume ??= createVolumeView(
        scene,
        setPosition,
        camera => {
          if (volumeDisplay) volumeDisplay = { ...volumeDisplay, camera };
        },
        fallback,
        frameResident,
        lang
      );
      // Keep keyboard focus in this mount only if its focused plane is
      // disappearing. A host toolbar or another viewer keeps its own focus.
      const focused = next === "only" && activeCanvas(planes);
      if (focused) priorSlice = focused;
      mode = next;
      if (next === "only") planes.hidden = true;
      draw("only");
      if (next === "alongside" && token === graphics) planes.hidden = false;
      if (focused) {
        if (volume) scene.querySelector("canvas")?.focus({ preventScroll: true });
        else focused.focus({ preventScroll: true });
      }
      return !!volume;
    } catch (cause) {
      if (cause instanceof PendingSliceContext) throw cause;
      if (active()) fallback(cause);
      return false;
    }
  }

  function capture(options: number | PNGOptions) {
    if (typeof options !== "number" && (!options || typeof options !== "object" || Array.isArray(options))) {
      throw new TypeError("Expected PNG options or a maximum edge");
    }
    const { maxSize, panels = "slices", caption } = typeof options === "number" ? { maxSize: options } : options;
    if (panels !== "slices" && panels !== "visible") throw new RangeError("Unknown PNG panel selection");
    let extra;
    if (panels === "visible" && volume) {
      try {
        extra = volume.captureCanvas();
      } catch (cause) {
        fallback(cause);
        throw cause;
      }
    }
    if (mode === "only" && extra) return composePNG([extra], 1, maxSize, caption);
    if (!slices || mode === "only") throw new Error("Show slices or export visible panels");
    return slices.exportPNG(maxSize, caption, extra);
  }

  return {
    root,
    setLanguage,
    drawSlices,
    drawVolume,
    capture,
    applyVolume,
    releaseVolume,
    get volume(): object | undefined {
      return volume;
    },
    get mode() {
      return mode;
    },
    get settings() {
      return volumeDisplay;
    },
    set settings(value: VolumeDisplay | undefined) {
      volumeDisplay = value;
    },
    get pending() {
      return pendingScene;
    },
    set pending(value: SavedScene) {
      pendingScene = value;
    },
    clear() {
      pendingScene = undefined;
      slices?.dispose();
      slices = undefined;
      releaseVolume();
    }
  };
}
