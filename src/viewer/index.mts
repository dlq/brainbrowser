// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Location, Position } from "../geometry/voxel-geometry.mjs";
import type { MeasurementReport } from "../geometry/measurement.mjs";
import type { ProgressiveHeader } from "../geometry/progressive.mjs";
import { createSliceView, defaultSliceDisplay, normalizeSliceDisplay,
  type SliceDisplay, type SliceView } from "./slices.mjs";
import type { VolumeDisplay, createVolumeView } from "./volume3d.mjs";
import { readImage, type ImageSource, type LoadedImage, type LoadOptions } from "./input.mjs";
import { playback, type PlaybackClock } from "./playback.mjs";
import type { SourceRef } from "../geometry/viewer-state.mjs";
import { captureSession, normalizeVolumeDisplay, restoreSession } from "./state.mjs";
export type { SessionState } from "./state.mjs";
export { createIndexedGzipReader, type GzipMember, type IndexedGzipOptions } from "./indexed-gzip.mjs";

export type { ImageSource, LoadOptions, PlaybackClock, SliceDisplay, VolumeDisplay };
export type { Octant, VolumeCamera } from "./volume3d.mjs";
export type { SlicePlane } from "./slices.mjs";
export type { Position, Point } from "../geometry/voxel-geometry.mjs";
export { defaultSliceDisplay };

export interface Selection extends Location {
  readonly id: number;
  readonly origin: "load" | "position" | "frame" | "reset" | "restore";
  readonly provisional: boolean;
  readonly frame: number;
  readonly frames: number;
  /** Position on the file's regular time axis, independent of playback speed. */
  readonly timeSeconds: number | null;
  readonly value: number | null;
}
export type VolumeMode = "off" | "alongside" | "only";
export interface ViewerEvents {
  loading: { id: number };
  header: ProgressiveHeader & { id: number };
  selection: Selection;
  preview: Selection;
  ready: Selection;
  error: { id: number; stage: "load" | "playback" | "volume"; cause: unknown };
}
export interface ViewerOptions {
  display?: Partial<SliceDisplay>;
  clock?: PlaybackClock;
}

const cancelled = () => new DOMException("Superseded viewer request", "AbortError");

/** Mount an independent viewer. The host retains ownership of the container. */
export function createViewer(element: HTMLElement, options: ViewerOptions = {}) {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error("A window is required to display images");
  const initial = normalizeSliceDisplay(options.display);
  const root = doc.createElement("div");
  root.className = "brainbrowser-viewer";
  const planes = root.appendChild(doc.createElement("div"));
  planes.className = "brainbrowser-planes";
  const scene = root.appendChild(doc.createElement("div"));
  scene.className = "brainbrowser-volume";
  scene.hidden = true;
  element.appendChild(root);

  const listeners = new EventTarget();
  const lifetime = new AbortController();
  let display = initial;
  let current: LoadedImage | undefined;
  let request: AbortController | undefined;
  let probe: AbortController | undefined;
  let seek: AbortController | undefined;
  let position: Position;
  let origin: Selection["origin"] = "load";
  let frame = 0, id = 0, navigation = 0, graphics = 0;
  let provisional = false;
  let slices: SliceView | undefined;
  let volume: ReturnType<typeof createVolumeView> | undefined;
  let volumeDisplay: VolumeDisplay | undefined;
  let mode: VolumeMode = "off";
  let priorSlice: HTMLCanvasElement | null = null;

  function assertLive() {
    if (lifetime.signal.aborted) throw new Error("Viewer disposed");
  }
  function loaded() {
    assertLive();
    if (!current) throw new Error("No image loaded");
    return current;
  }
  function emit<K extends keyof ViewerEvents>(event: K, detail: ViewerEvents[K]) {
    listeners.dispatchEvent(new CustomEvent(event, { detail }));
  }
  function on<K extends keyof ViewerEvents>(event: K, receive: (value: ViewerEvents[K]) => void) {
    assertLive();
    const send = (e: Event) => receive((e as CustomEvent<ViewerEvents[K]>).detail);
    listeners.addEventListener(event, send, { signal: lifetime.signal });
    return () => listeners.removeEventListener(event, send);
  }
  function snapshot(): Selection {
    const { image } = loaded();
    const value = image.sample(position, frame);
    const timeSeconds = image.timing ? image.timing.offsetSeconds + frame * image.timing.stepSeconds : null;
    return Object.freeze({ ...image.locate(position), frame, frames: image.frames, id, origin,
      provisional, timeSeconds, value: Number.isFinite(value) ? value : null });
  }
  function center(): Position {
    const [x, y, z] = loaded().image.dimensions;
    return { space: "storedVoxel", xyz: [Math.floor(x / 2), Math.floor(y / 2), Math.floor(z / 2)] };
  }

  function releaseVolume() {
    graphics++;
    const returnFocus = current && scene.querySelector("canvas:focus");
    volume?.dispose();
    volume = undefined;
    volumeDisplay = undefined;
    mode = "off";
    scene.hidden = true;
    planes.hidden = false;
    if (returnFocus) {
      const panel = priorSlice?.tabIndex === 0 && planes.contains(priorSlice)
        ? priorSlice : planes.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]');
      panel?.focus({ preventScroll: true });
    }
    priorSlice = null;
  }
  function fallback(cause: unknown) {
    releaseVolume();
    draw();
    emit("error", { id, stage: "volume", cause });
  }
  function draw() {
    if (!current) return;
    if (mode !== "only") {
      slices ??= createSliceView(planes, setPosition);
      slices.draw(current.image, position, frame, display);
    }
    if (volume && volumeDisplay) {
      try {
        volume.draw(current.image, position, frame, volumeDisplay);
      } catch (error) {
        fallback(error);
      }
    }
  }
  function changed(reason: Selection["origin"]) {
    origin = reason;
    draw();
    if (current) emit("selection", snapshot());
  }
  function setPosition(input: Position) {
    const xyz = loaded().image.locate(input).nearestStoredVoxel;
    if (!xyz) throw new RangeError("Selection outside image");
    probe?.abort();
    position = { space: "storedVoxel", xyz };
    changed("position");
  }

  async function prepareFrame(series: NonNullable<LoadedImage["owned"]>, next: number) {
    seek?.abort();
    const job = seek = new AbortController();
    try {
      await series.loadFrame(next, job.signal);
    } finally {
      if (seek === job) seek = undefined;
    }
  }
  async function move(next: number, reason: "frame" | "reset" = "frame") {
    const item = loaded();
    if (!Number.isSafeInteger(next) || next < 0 || next >= item.image.frames) {
      throw new RangeError("Frame outside image");
    }
    const token = ++navigation;
    if (item.owned) await prepareFrame(item.owned, next);
    if (token !== navigation || item !== current) throw cancelled();
    frame = next;
    changed(reason);
  }
  const timer = playback(options.clock ?? {
    now: () => win.performance.now(),
    request: fn => win.requestAnimationFrame(fn),
    cancel: handle => win.cancelAnimationFrame(handle)
  }, move, cause => emit("error", { id, stage: "playback", cause }));
  function pause() { timer.pause(); }
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) pause(); }, { signal: lifetime.signal });
  win.addEventListener("pagehide", pause, { signal: lifetime.signal });

  function clear() {
    pause();
    navigation++;
    seek?.abort();
    seek = undefined;
    probe?.abort();
    probe = undefined;
    current?.owned?.dispose();
    current = undefined;
    slices?.dispose();
    slices = undefined;
    releaseVolume();
    frame = 0;
    provisional = false;
  }

  async function load(source: ImageSource, config: LoadOptions = {}) {
    assertLive();
    const ticket = ++id;
    request?.abort();
    clear();
    const job = request = new AbortController();
    const signal = config.signal ? AbortSignal.any([job.signal, config.signal]) : job.signal;
    function verify() {
      signal.throwIfAborted();
      if (id !== ticket) throw cancelled();
    }
    function show(item: LoadedImage, preview: boolean) {
      verify();
      const keepSelection = provisional;
      current = item;
      provisional = preview;
      if (!keepSelection) position = center();
      changed("load");
      verify();
      const result = snapshot();
      emit(preview ? "preview" : "ready", result);
      return result;
    }
    signal.addEventListener("abort", () => { if (id === ticket) clear(); }, { once: true });
    try {
      emit("loading", { id: ticket });
      const item = await readImage(source, config, signal, image => { show({ image }, true); },
        info => { verify(); emit("header", { ...info, id: ticket }); });
      return show(item, false);
    } catch (cause) {
      if (id === ticket && !signal.aborted) {
        clear();
        emit("error", { id: ticket, stage: "load", cause });
      }
      job.abort();
      throw signal.reason && id !== ticket ? cancelled() : cause;
    }
  }

  async function setVolume(next: VolumeMode, overrides: Partial<VolumeDisplay> = {}) {
    loaded();
    if (!["off", "only", "alongside"].includes(next)) throw new RangeError("Invalid volume mode");
    if (next === "off") {
      releaseVolume();
      draw();
      return false;
    }
    const token = ++graphics;
    try {
      const { createVolumeView, defaultVolumeDisplay } = await import("./volume3d.mjs");
      if (token !== graphics || !current) return false;
      scene.hidden = false;
      volumeDisplay = normalizeVolumeDisplay({ ...defaultVolumeDisplay, window: display.window, ...volumeDisplay, ...overrides });
      volume ??= createVolumeView(scene, setPosition, camera => {
        if (volumeDisplay) volumeDisplay = { ...volumeDisplay, camera };
      }, fallback);
      // Keep keyboard focus in this mount only if its focused plane is
      // disappearing. A host toolbar or another viewer keeps its own focus.
      const focused = next === "only" && planes.querySelector<HTMLCanvasElement>("canvas:focus");
      if (focused) priorSlice = focused;
      mode = next;
      planes.hidden = next === "only";
      draw();
      if (focused) {
        if (volume) scene.querySelector("canvas")?.focus({ preventScroll: true });
        else focused.focus({ preventScroll: true });
      }
      return !!volume;
    } catch (cause) {
      if (token === graphics) fallback(cause);
      return false;
    }
  }

  async function sampleSeries({ maxSamples = 4096, signal }: { maxSamples?: number; signal?: AbortSignal } = {})
    : Promise<MeasurementReport["samples"]> {
    const { image, owned } = loaded();
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) throw new RangeError("Invalid sample count");
    probe?.abort();
    probe = new AbortController();
    const stop = signal ? AbortSignal.any([probe.signal, signal]) : probe.signal;
    const point = position;
    stop.throwIfAborted();
    if (owned) return owned.sampleSignal(point, { maxSamples, signal: stop });
    const count = Math.min(maxSamples, image.frames);
    const values = [];
    for (let n = 0; n < count; n++) {
      if (n && n % 1024 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      stop.throwIfAborted();
      const frame = count === 1 ? 0 : Math.round(n * (image.frames - 1) / (count - 1));
      const value = image.sample(point, frame);
      values.push(Object.freeze({ frame, value: Number.isFinite(value) ? value : null }));
    }
    return Object.freeze(values);
  }

  return {
    on, load, setPosition, pause, sampleSeries, setVolume,
    get selection() { return current ? snapshot() : null; },
    /** Slice counts in display order, falling back to storage order for unorientable grids. */
    get timing() { return current?.image.timing ?? null; },
    get sliceCounts() { return current?.image.rasDimensions ?? current?.image.dimensions ?? null; },
    get display() { return display; },
    get volumeMode() { return mode; },
    get playing() { return timer.active; },
    get disposed() { return lifetime.signal.aborted; },
    capture(source: SourceRef) {
      const { image } = loaded();
      if (provisional) throw new Error("Wait for complete image before capturing");
      return captureSession(image, source, position, frame, display, mode, volumeDisplay);
    },
    async restore(source: SourceRef, input: unknown) {
      const item = loaded();
      if (provisional) throw new Error("Wait for complete image before restoring");
      const next = restoreSession(item.image, source, input);
      pause();
      const token = ++navigation;
      if (item.owned) await prepareFrame(item.owned, next.frame);
      if (token !== navigation || item !== current) throw cancelled();
      releaseVolume();
      probe?.abort();
      position = next.position;
      frame = next.frame;
      display = next.display;
      changed("restore");
      if (next.scene && token === navigation) await setVolume(next.scene.mode, next.scene.settings);
      if (token !== navigation || item !== current) throw cancelled();
      return snapshot();
    },
    setFrame(next: number) { pause(); return move(next); },
    play(fps = 5) {
      const { image } = loaded();
      if (!doc.hidden) timer.play(frame, image.frames, fps);
    },
    setDisplay(update: Partial<SliceDisplay>) {
      assertLive();
      const next = normalizeSliceDisplay({ ...display, ...update });
      const previous = display, previousVolume = volumeDisplay;
      if (volumeDisplay && "window" in update) volumeDisplay = { ...volumeDisplay, window: next.window };
      display = next;
      try {
        draw();
      } catch (error) {
        display = previous;
        volumeDisplay = previousVolume;
        throw error;
      }
    },
    async exportPNG(maxSize?: number) {
      loaded();
      if (!slices || mode === "only") throw new Error("Show slices before exporting");
      return slices.exportPNG(maxSize);
    },
    async reset() {
      loaded();
      pause();
      releaseVolume();
      display = initial;
      position = center();
      probe?.abort();
      await move(0, "reset");
    },
    dispose() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      id++;
      request?.abort();
      request = undefined;
      clear();
      root.remove();
    }
  };
}

export type Viewer = ReturnType<typeof createViewer>;
