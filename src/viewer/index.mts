// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Location, Position } from "../geometry/voxel-geometry.mjs";
import { copyLocation, copyPoint } from "../geometry/sampling.mjs";
import type { MeasurementReport } from "../geometry/measurement.mjs";
import type { ProgressiveHeader } from "../geometry/progressive.mjs";
import { createSliceView, defaultSliceDisplay, normalizeSliceDisplay,
  type SliceDisplay, type SliceView } from "./slices.mjs";
import { fitDisplay, layoutSlices } from "./slice-layout.mjs";
import type { VolumeDisplay, createVolumeView } from "./volume3d.mjs";
import { imageAccess, sampleTrace, traceReader } from "./image-access.mjs";
import { readImage, type ImageSource, type LoadedImage, type LoadOptions } from "./input.mjs";
import { playback, type PlaybackClock, type PlaybackMode } from "./playback.mjs";
import { composePNG, PendingSliceContext, type PNGOptions } from "./png.mjs";
import { activeCanvas } from "./readout.mjs";
import { prepareOverlay, type PreparedOverlay, type SliceOverlay, type OverlaySource, type OverlaySample } from "./overlay.mjs";
import { restoreViewerState, type SourceRef } from "../geometry/viewer-state.mjs";
import { captureFinding, parseFinding, verifyFinding, type Finding } from "../geometry/finding.mjs";
import { captureSelection, captureSession, normalizeVolumeDisplay, restoreSession } from "./state.mjs";
export type { Finding, SourceRef };
export type { SessionState } from "./state.mjs";
export type { OverlaySample, OverlaySource, OverlayState, OverlayStyle, SliceOverlay } from "./overlay.mjs";
export { createIndexedGzipReader, type GzipMember, type IndexedGzipOptions } from "./indexed-gzip.mjs";

export type { ImageSource, LoadOptions, PlaybackClock, PlaybackMode, PNGOptions, SliceDisplay, VolumeDisplay };
export type { Octant, VolumeCamera } from "./volume3d.mjs";
export type { SlicePlane } from "./slices.mjs";
export type { Position, Point } from "../geometry/voxel-geometry.mjs";
export { defaultSliceDisplay };
export { readScalarImage } from "./input.mjs";
export type { MghImage } from "../geometry/mgh.mjs";

export interface Selection extends Location {
  readonly id: number;
  readonly origin: "load" | "position" | "frame" | "reset" | "restore" | "overlay";
  readonly overlay?: OverlaySample;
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
  /** Settled Play/Pause state, including visibility changes and the end of a series. */
  playback: { readonly id: number; readonly playing: boolean };
  error: { id: number; stage: "load" | "playback" | "volume"; cause: unknown };
}
export interface ViewerOptions {
  display?: Partial<SliceDisplay>;
  clock?: PlaybackClock;
  /** Axis order for the initial and reset centre. Unoriented images use storage order. */
  centerSpace?: "storedVoxel" | "rasVoxel";
}

interface PendingView {
  origin: "reset" | "restore";
  position: Position;
  display: SliceDisplay;
  scene?: ReturnType<typeof restoreSession>["scene"];
  layer?: PreparedOverlay;
  validate?(): void;
}

const cancelled = () => new DOMException("Superseded viewer request", "AbortError");

/** Mount an independent viewer. The host retains ownership of the container. */
export function createViewer(element: HTMLElement, options: ViewerOptions = {}) {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error("A window is required to display images");
  const initial = normalizeSliceDisplay(options.display);
  const { centerSpace = "storedVoxel" } = options;
  if (centerSpace !== "storedVoxel" && centerSpace !== "rasVoxel") throw new RangeError("Invalid centre space");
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
  let access: ReturnType<typeof imageAccess> | undefined;
  let request: AbortController | undefined;
  let probe: AbortController | undefined;
  const traces = traceReader();
  let seek: { job: AbortController; target?: PendingView } | undefined;
  let visible: Selection | null = null;
  let pendingPosition: Position | undefined;
  // A restore can outlive its paged seek while the 3D module is loading.
  let pendingScene: PendingView["scene"];
  let position: Position;
  let frame = 0, id = 0, navigation = 0, graphics = 0;
  let provisional = false;
  let slices: SliceView | undefined;
  let layer: PreparedOverlay | undefined;
  let volume: ReturnType<typeof createVolumeView> | undefined;
  let volumeDisplay: VolumeDisplay | undefined;
  let mode: VolumeMode = "off";
  let waiting: HTMLElement | undefined;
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
    const subscription = new AbortController();
    const signal = AbortSignal.any([lifetime.signal, subscription.signal]);
    const send = (e: Event) => {
      const detail = (e as CustomEvent<ViewerEvents[K]>).detail;
      // An earlier subscriber may have synchronously replaced this image
      // or moved the cursor and published a newer selection.
      if (detail.id !== id || (event === "selection" && detail !== visible) ||
          ((event === "loading" || event === "header") && !request) ||
          ("playing" in detail && detail.playing !== timer.active) ||
          ((event === "ready" || event === "preview") && !current)) return;
      // Readiness describes the mount. An earlier readiness listener may
      // have selected another voxel on this same image.
      receive(event === "ready" || event === "preview" ? published() as ViewerEvents[K] : detail);
    };
    listeners.addEventListener(event, send, { signal });
    // A retained cleanup handle must not close over the callback or viewer.
    return subscription.abort.bind(subscription, undefined);
  }
  function published() {
    if (!visible) throw cancelled();
    return visible;
  }
  function snapshot(origin: Selection["origin"]): Selection {
    const { image } = loaded();
    const value = image.sample(position, frame);
    const active = layer?.prepare(position, display, frame);
    const overlay = active && layer && Object.freeze({
      source: layer.binding.source, frame: active.index, value: active.value
    });
    const timeSeconds = image.timing ? image.timing.offsetSeconds + frame * image.timing.stepSeconds : null;
    return Object.freeze({ ...copyLocation(image.locate(position)), frame, frames: image.frames, id, origin,
      provisional, timeSeconds, value: Number.isFinite(value) ? value : null, ...(overlay ? { overlay } : {}) });
  }
  function center(image = loaded().image): Position {
    const oriented = centerSpace === "rasVoxel" && image.rasDimensions;
    const [x, y, z] = oriented || image.dimensions;
    const xyz = [Math.floor(x / 2), Math.floor(y / 2), Math.floor(z / 2)] as const;
    // For even dimensions reflection swaps the two central voxels. Resolve
    // the tie once in the requested space, then keep all state in storage order.
    return { space: "storedVoxel", xyz: oriented ? copyPoint(image.locate({ space: "rasVoxel", xyz }).storedVoxel) : xyz };
  }

  function showSlices(focus: boolean) {
    if (waiting) {
      focus ||= (waiting.getRootNode() as Document | ShadowRoot).activeElement === waiting;
      waiting.remove();
      waiting = undefined;
    }
    planes.hidden = false;
    if (focus) {
      const panel = priorSlice?.tabIndex === 0 && planes.contains(priorSlice)
        ? priorSlice : planes.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]');
      panel?.focus({ preventScroll: true });
    }
    priorSlice = null;
  }
  function releaseVolume() {
    graphics++;
    const returnFocus = current && activeCanvas(scene);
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
      waiting.textContent = "Waiting for the image frame";
      if (returnFocus) waiting.focus({ preventScroll: true });
    } else if (!waiting || !current) showSlices(!!returnFocus);
  }
  function redrawSlices() {
    const item = current, renderer = volume, before = visible;
    try {
      // A pending seek will repaint when its frame is resident.
      draw("off");
    } catch (error) {
      // Revoke the scan if the grid could only be partially restored.
      if (current === item && volume === renderer && visible === before) failLoad(error);
      return false;
    }
    return current === item && volume === renderer;
  }
  function fallback(cause: unknown) {
    const ticket = id;
    // Draw before showing or focusing a hidden grid. A host can export
    // from its focus handler as soon as the first canvas becomes active.
    if (!redrawSlices()) return false;
    releaseVolume();
    emit("error", { id: ticket, stage: "volume", cause });
    return true;
  }
  // A one-frame cache may reuse some visible pages during navigation.
  // Keep the existing pixels and readout until a whole frame is available.
  function frameResident() {
    const series = current?.owned;
    if (!series || !seek) return true;
    const nz = series.dimensions[2];
    const depth = series.pageBytes / (series.header.info.frameBytes / nz);
    for (let k = 0; k < nz; k += depth) if (!series.isResident(frame, k)) return false;
    return true;
  }
  function draw(panels: VolumeMode = mode) {
    if (!current || !frameResident()) return;
    if (panels !== "only") {
      slices ??= createSliceView(planes, setPosition, () => pendingPosition, () => {
        if (mode !== "only") redrawSlices();
      });
      slices.draw(current.image, position, frame, display, layer?.prepare(position, display, frame));
      if (waiting) showSlices(false);
    }
    if (panels !== "off" && volume && volumeDisplay) {
      const renderer = volume;
      try {
        renderer.draw(current.image, position, frame, volumeDisplay, display.colorMap, layer?.tint?.(frame));
      } catch (error) {
        if (volume === renderer && !fallback(error)) throw error;
      }
    }
    // A cursor queued during page eviction can outlive the seek if a
    // panel is lost. The first successful redraw may also be a layout
    // change that removes that panel, with no contextrestored event.
    if (!seek && pendingPosition) setPosition(pendingPosition);
  }
  function changed(reason: Selection["origin"], slicesOnly = false, verify?: () => void) {
    const item = current, before = visible;
    draw(slicesOnly ? "off" : mode);
    if (current !== item || visible !== before) return;
    const next = snapshot(reason);
    // The host can cancel during a decoder call. Keep this inside editView
    // so a cancelled draw restores the prior pixels before reporting failure.
    verify?.();
    // Keep the previous 3D view until the new slices and readout both work.
    if (slicesOnly) releaseVolume();
    if (current !== item || visible !== before) return;
    visible = next;
    emit("selection", next);
  }
  // A borrowed decoder or a canvas can fail after part of a view has
  // changed. Restore pixels, readouts and capture state together, unless
  // a host callback already replaced the scan or published a newer point.
  function editView(change: () => void) {
    const item = current, before = visible, renderer = volume;
    const target = seek?.target, staged = target?.layer;
    const previous = { frame, position, display, layer, volumeDisplay };
    try {
      change();
    } catch (cause) {
      if (current === item && visible === before) {
        ({ frame, position, display, layer } = previous);
        if (renderer === volume) volumeDisplay = previous.volumeDisplay;
        if (target && target === seek?.target) target.layer = staged;
        // The grid rejected this edit before touching any panel. A second
        // draw would encounter the same lost context and revoke the scan.
        if (cause instanceof PendingSliceContext) throw cause;
        try {
          draw(); // If pages were evicted, navigate recovers them first.
        } catch (error) {
          // An invalid request (for example an out-of-range Lightbox)
          // can fail validation before the grid checks its contexts.
          if (!(error instanceof PendingSliceContext) && current === item && visible === before) failLoad(error);
        }
      }
      throw cause;
    }
  }
  function commit(reason: Selection["origin"], next: number, point: Position, target?: PendingView, verify?: () => void) {
    editView(() => {
      frame = next;
      position = point;
      if (target) {
        display = target.display;
        layer = target.layer;
      }
      changed(reason, !!target, verify);
    });
  }
  function setPosition(input: Position) {
    const xyz = loaded().image.locate(input).nearestStoredVoxel;
    if (!xyz) throw new RangeError("Selection outside image");
    // Recovery reuses the pending keyboard selection. A new host edit,
    // even at the same coordinates, supersedes that selection.
    const next: Position = input === pendingPosition ? input : { space: "storedVoxel", xyz: copyPoint(xyz) };
    layer?.prepare(next, display, frame);
    pendingPosition = next;
    probe?.abort();
    if (pendingPosition !== next) return;
    if (!frameResident()) {
      if (seek?.target) seek.target.position = next;
      return;
    }
    pendingPosition = undefined;
    const target = seek?.target;
    commit("position", frame, next);
    if (target && position === next) target.position = next;
  }

  async function navigate(next: number, target?: PendingView, run?: AbortSignal) {
    const item = loaded();
    if (!Number.isSafeInteger(next) || next < 0 || next >= item.image.frames) {
      throw new RangeError("Frame outside image");
    }
    const token = ++navigation;
    pendingScene = target?.scene;
    function verify() {
      run?.throwIfAborted();
      if (token !== navigation || item !== current) throw cancelled();
    }
    // A manual seek, reset or restore stops playback. An abort listener can
    // synchronously replace the scan or issue a newer navigation command.
    if (!run || target) {
      pause();
      verify();
    }
    function applyView() {
      const before = visible, settings = display;
      target?.validate?.();
      if (target) target.layer?.prepare(target.position, target.display, next);
      else layer?.prepare(pendingPosition ?? position, display, next);
      verify();
      if (target) {
        probe?.abort();
        verify();
        if (target.validate && (visible !== before || display !== settings)) throw cancelled();
      }
      const point = pendingPosition;
      pendingPosition = undefined;
      try {
        commit(target?.origin ?? (point ? "position" : "frame"), next, target?.position ?? point ?? position, target, verify);
      } catch (error) {
        // A failed paint rolls back the frame. Carry its queued cursor to
        // recovery unless a host callback has already made a newer edit.
        if (point && current === item && visible === before && !pendingPosition) pendingPosition = point;
        throw error;
      }
    }
    if (item.owned) {
      // Aborting a provider can synchronously trigger another seek. Give
      // it this job to cancel before notifying the previous provider.
      const previous = seek;
      const job = new AbortController();
      seek = { job, target };
      traces.suspend();
      previous?.job.abort();
      const stop = run ? AbortSignal.any([job.signal, run]) : job.signal;
      let committed = false;
      try {
        // Cancelling the trace or prior seek can synchronously retire the
        // reader. Return the cancellation before touching that reader.
        stop.throwIfAborted();
        await item.owned.loadFrame(next, stop);
        stop.throwIfAborted();
        applyView();
        committed = true;
      } catch (cause) {
        if (seek?.job === job) seek.target = undefined;
        // A superseding seek owns the cache now. A failed restore may
        // have reloaded every page but still owe the user a cursor edit.
        if (!job.signal.aborted && (pendingPosition || !frameResident())) {
          let point: Position | undefined;
          try {
            await item.owned.loadFrame(frame, job.signal);
            job.signal.throwIfAborted();
            point = pendingPosition;
            if (point) setPosition(point);
            else draw();
          } catch (error) {
            if (error instanceof PendingSliceContext && !job.signal.aborted) {
              pendingPosition ??= point;
              throw cause;
            }
            if (!job.signal.aborted) failLoad(error);
            throw error;
          }
        }
        throw cause;
      } finally {
        if (seek?.job === job) {
          seek = undefined;
          traces.resume();
          // A speed change can abort the old playback read. Resume from
          // the recovered frame. A failed manual seek cancels queued Play.
          const interrupted = !target && run?.aborted;
          timer.seekSettled(committed || interrupted ? frame : null);
        }
      }
    } else applyView();
    return token;
  }
  async function move(next: number, run?: AbortSignal) { await navigate(next, undefined, run); }
  const timer = playback(options.clock ?? {
    now: () => win.performance.now(),
    request: fn => win.requestAnimationFrame(fn),
    cancel: handle => win.cancelAnimationFrame(handle)
  }, move, cause => emit("error", { id, stage: "playback", cause }),
  playing => emit("playback", Object.freeze({ id, playing })));
  function pause() { timer.pause(); }
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) pause(); }, { signal: lifetime.signal });
  win.addEventListener("pagehide", pause, { signal: lifetime.signal });

  function clear() {
    navigation++;
    const closing = current, pending = seek, sampling = probe, previous = request;
    request = undefined;
    current = undefined;
    seek = undefined;
    probe = undefined;
    traces.resume();
    access?.release();
    access = undefined;
    layer = undefined;
    visible = null;
    pendingPosition = undefined;
    pendingScene = undefined;
    slices?.dispose();
    slices = undefined;
    releaseVolume();
    frame = 0;
    provisional = false;
    // Detach the old state before host cancellation callbacks run.
    try {
      pause();
      pending?.job.abort();
      sampling?.abort();
      closing?.owned?.dispose();
    } finally {
      // A cancellation callback can start another load on this mount.
      previous?.abort();
    }
  }

  function failLoad(cause: unknown) {
    const failed = id;
    // A fatal draw can happen while a preview still awaits its tail.
    // Aborting clears the view and prevents that load publishing ready.
    request?.abort(cause);
    emit("error", { id: failed, stage: "load", cause });
  }

  async function load(source: ImageSource, config: LoadOptions = {}) {
    assertLive();
    const ticket = ++id;
    clear();
    const parent = config.signal;
    if (id !== ticket) throw cancelled();
    parent?.throwIfAborted();
    const job = request = new AbortController();
    const signal = parent ? AbortSignal.any([job.signal, parent]) : job.signal;
    function verify() {
      signal.throwIfAborted();
      if (id !== ticket) throw cancelled();
    }
    function show(item: LoadedImage, preview: boolean) {
      verify();
      // Borrowed metadata and coordinate lookups can run host code. Prepare
      // the new view before committing any part of it to the live mount.
      const next = imageAccess(item.image);
      const point = provisional ? position : center(next.image);
      const settings = provisional ? display : fitDisplay(next.image, display);
      verify();
      access?.release();
      access = next;
      current = item;
      provisional = preview;
      position = point;
      display = settings;
      changed("load");
      verify();
      emit(preview ? "preview" : "ready", published());
      verify();
      return published();
    }
    signal.addEventListener("abort", () => {
      if (id === ticket) clear();
    }, { once: true });
    try {
      emit("loading", { id: ticket });
      const item = await readImage(source, config, signal, image => { show({ image }, true); },
        info => { verify(); emit("header", { ...info, id: ticket }); });
      return show(item, false);
    } catch (cause) {
      if (id === ticket && !signal.aborted) failLoad(cause);
      job.abort();
      throw signal.reason && id !== ticket ? cancelled() : cause;
    }
  }

  function setVolume(next: VolumeMode, overrides: Partial<VolumeDisplay> = {}) {
    return applyVolume(next, overrides);
  }

  async function applyVolume(next: VolumeMode, overrides: Partial<VolumeDisplay>, restoring?: PendingView["scene"]) {
    loaded();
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
      if (!active() || !current) return false;
      // Keep the previous renderer and focus until the linked slices
      // are ready. A borrowed decoder can supersede this request.
      if (next === "alongside") {
        draw("off");
        if (!active() || !current) return false;
      }
      if (!frameResident()) return !!volume;
      scene.hidden = false;
      const settings = restoring?.settings ?? overrides;
      volumeDisplay = normalizeVolumeDisplay({ ...defaultVolumeDisplay, window: display.window, ...volumeDisplay, ...settings });
      volume ??= createVolumeView(scene, setPosition, camera => {
        if (volumeDisplay) volumeDisplay = { ...volumeDisplay, camera };
      }, fallback, frameResident);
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

  async function sampleSeries({ maxSamples = 4096, signal }: { maxSamples?: number; signal?: AbortSignal } = {})
    : Promise<MeasurementReport["samples"]> {
    const item = loaded();
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) throw new RangeError("Invalid sample count");
    // A paged seek has already superseded the visible voxel. Do not queue
    // its stale trace ahead of the read that may need to restore this frame.
    if (pendingPosition) throw cancelled();
    const previous = probe;
    const job = probe = new AbortController();
    previous?.abort();
    try {
      const stop = signal ? AbortSignal.any([job.signal, signal]) : job.signal;
      stop.throwIfAborted();
      const samples = await sampleTrace(item, position, maxSamples, stop, traces);
      stop.throwIfAborted();
      return samples;
    } finally {
      if (probe === job) probe = undefined;
    }
  }

  function settledImage() {
    const { image } = loaded();
    if (provisional) throw new Error("Wait for complete image before capturing");
    if (!frameResident()) throw new Error("Wait for the current frame before capturing");
    return image;
  }

  return {
    on, load, setPosition, pause, sampleSeries, setVolume,
    /** Synchronous, read-only sampling of resident data. Preview promotion, replacement,
     * failure and disposal revoke this view. Acquire it again on each new load event. */
    get image() { return access?.image ?? null; },
    get selection() { return visible; },
    get timing() { return access?.image.timing ?? null; },
    /** Slice counts in display order, falling back to storage order for unorientable grids. */
    get sliceCounts() { return access?.image.rasDimensions ?? access?.image.dimensions ?? null; },
    get display() { return display; },
    get volumeMode() { return mode; },
    get playing() { return timer.active; },
    get disposed() { return lifetime.signal.aborted; },
    capture(source: SourceRef) {
      return captureSession(settledImage(), source, position, frame, display, mode, volumeDisplay, layer);
    },
    /** Save the base voxel and its slice display. The host controls note storage. */
    captureFinding(source: SourceRef, note = ""): Finding {
      const image = settledImage();
      return captureFinding(image, source, captureSelection(image, source, position, frame, display), note);
    },
    /** Reopen a base measurement only after checking its source, grid and sampled value. */
    async restoreFinding(source: SourceRef, input: unknown, { signal }: { signal?: AbortSignal } = {}): Promise<Finding> {
      signal?.throwIfAborted();
      const item = loaded();
      if (provisional) throw new Error("Wait for complete image before restoring");
      const saved = parseFinding(input);
      // Reject a wrong revision or grid before any remote frame requests.
      const state = restoreViewerState(item.image, source, saved.state);
      const point = { space: "storedVoxel" as const, xyz: state.storedVoxel };
      const settings = normalizeSliceDisplay(state.display);
      layoutSlices(item.image, point, settings);
      const next: PendingView = {
        origin: "restore", position: point, display: settings,
        validate() {
          // Unlike session edits, a change of point during a seek must
          // never associate the note with the edited view. Reject before
          // drawing so the normal failed-seek path recovers evicted pages.
          if (next.position !== point || next.display !== settings || next.layer) throw cancelled();
          verifyFinding(item.image, source, saved);
        }
      };
      const token = await navigate(state.frame, next, signal);
      if (token !== navigation || item !== current || position !== point || display !== settings || layer) throw cancelled();
      return saved;
    },
    async restore(source: SourceRef, input: unknown, overlay?: OverlaySource) {
      const item = loaded();
      if (provisional) throw new Error("Wait for complete image before restoring");
      const next = { ...restoreSession(item.image, source, input, overlay ?? layer?.binding), origin: "restore" as const };
      try {
        const token = await navigate(next.frame, next);
        if (next.scene && pendingScene === next.scene) {
          await applyVolume(next.scene.mode, next.scene.settings, next.scene);
        }
        if (token !== navigation || item !== current) throw cancelled();
        return published();
      } finally {
        if (pendingScene === next.scene) pendingScene = undefined;
      }
    },
    setFrame(next: number) { return move(next); },
    /** Borrow a registered layer. Tinting the volume never changes base measurements. */
    setOverlay(input: SliceOverlay | null) {
      const { image } = loaded();
      if (provisional || !frameResident()) throw new Error("Wait for the current frame before changing overlays");
      const next = input === null ? undefined : prepareOverlay(image, input);
      next?.prepare(position, display, frame);
      editView(() => {
        // A selection listener can start a different restore with its own layer.
        if (seek?.target) seek.target.layer = next;
        layer = next;
        changed("overlay");
      });
    },
    /** Default elapsed playback can skip late frames. Use "every-frame" for sequential review. */
    play(fps = 5, mode: PlaybackMode = "elapsed") {
      const { image } = loaded();
      if (!doc.hidden) timer.play(seek ? null : frame, image.frames, fps, mode);
    },
    setDisplay(update: Partial<SliceDisplay>) {
      assertLive();
      const next = normalizeSliceDisplay({ ...display, ...update });
      layer?.prepare(pendingPosition ?? position, next, frame);
      // Apply only the edited fields to a pending reset or restore. The live
      // view keeps the same edits if the new frame fails to load.
      const target = seek?.target, restoring = pendingScene;
      const staged = target && normalizeSliceDisplay({ ...target.display, ...update });
      if (target && staged) layoutSlices(loaded().image, target.position, staged);
      // Hidden slices must be ready to draw on a mode switch or WebGL fallback.
      if (current && (mode === "only" || !frameResident())) layoutSlices(current.image, position, next);
      editView(() => {
        if (volumeDisplay && "window" in update) volumeDisplay = { ...volumeDisplay, window: next.window };
        display = next;
        draw();
        if (target && staged) target.display = staged;
        if (restoring && "window" in update) {
          restoring.settings = { ...restoring.settings, window: next.window };
        }
      });
    },
    async exportPNG(options: number | PNGOptions = {}) {
      loaded();
      if (!frameResident()) throw new Error("Wait for the current frame before exporting");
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
    },
    async reset() {
      const { image } = loaded();
      await navigate(0, { origin: "reset", display: fitDisplay(image, initial), position: center() });
    },
    dispose() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      id++;
      clear();
      root.remove();
    }
  };
}

export type Viewer = ReturnType<typeof createViewer>;
