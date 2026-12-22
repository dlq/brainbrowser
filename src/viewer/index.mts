// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Location, MeasurementReport, Position, ProgressiveHeader } from "../geometry/index.mjs";
import { copyLocation, copyPoint } from "../geometry/viewer.mjs";
import { defaultSliceDisplay, normalizeSliceDisplay, type SliceDisplay } from "./slices.mjs";
import { fitDisplay, layoutSlices } from "./slice-layout.mjs";
import { imageAccess, sampleTrace, traceReader } from "./image-access.mjs";
import { readImage, type ImageSource, type LoadedImage, type LoadOptions } from "./input.mjs";
import { playback, type PlaybackClock, type PlaybackMode } from "./playback.mjs";
import { PendingSliceContext, type PNGOptions } from "./png.mjs";
import { mountPanels } from "./panels.mjs";
import { createViewerLanguage, type ViewerMessages } from "./language.mjs";
import { viewerError, type ViewerErrorCode } from "./errors.mjs";
import {
  prepareOverlay,
  type PreparedOverlay,
  type SliceOverlay,
  type OverlaySource,
  type OverlaySample
} from "./overlay.mjs";
import type { SourceRef } from "../geometry/viewer-state.mjs";
import { captureFinding, verifyFinding, type Finding } from "../geometry/finding.mjs";
import {
  captureSelection,
  captureSession,
  restoreSession,
  prepareFindingRestore,
  prepareDisplayUpdate,
  type VolumeDisplay,
  type VolumeMode
} from "./state.mjs";
export type { Finding, SourceRef };
export { createViewerLanguage, type ViewerMessages, type ViewerErrorCode };
export type { ViewerLanguage } from "./language.mjs";
export { viewerErrorCode, viewerErrorMessage } from "./errors.mjs";
export type { Octant, SessionState, VolumeCamera, VolumeDisplay, VolumeMode } from "./state.mjs";
export type { OverlaySample, OverlaySource, OverlayState, OverlayStyle, SliceOverlay } from "./overlay.mjs";
export { createIndexedGzipReader, type GzipMember, type IndexedGzipOptions } from "./indexed-gzip.mjs";

export type { ImageSource, LoadOptions, PlaybackClock, PlaybackMode, PNGOptions, SliceDisplay };
export type { SlicePlane } from "./slices.mjs";
export type { MghImage, Point, Position } from "../geometry/index.mjs";
export { defaultSliceDisplay };
export { readScalarImage } from "./input.mjs";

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
export interface ViewerEvents {
  loading: { id: number };
  header: ProgressiveHeader & { id: number };
  selection: Selection;
  preview: Selection;
  ready: Selection;
  /** Settled Play/Pause state, including visibility changes and the end of a series. */
  playback: { readonly id: number; readonly playing: boolean };
  error: { id: number; stage: "load" | "playback" | "volume"; cause: unknown; code: ViewerErrorCode; message: string };
}
export interface ViewerOptions {
  locale?: string;
  messages?: ViewerMessages;
  display?: Partial<SliceDisplay>;
  clock?: PlaybackClock;
  /** Axis order for the initial and reset centre. Unoriented images use storage order. */
  centerSpace?: "storedVoxel" | "rasVoxel";
}

// Swap the sampler, its public view and preview status together.
interface MountedImage extends LoadedImage {
  access: ReturnType<typeof imageAccess>;
  provisional: boolean;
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

function requestSignal(job: AbortController, parent?: AbortSignal) {
  return parent ? AbortSignal.any([job.signal, parent]) : job.signal;
}

/** Mount an independent viewer. The host retains ownership of the container. */
export function createViewer(element: HTMLElement, options: ViewerOptions = {}) {
  const doc = element.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error("A window is required to display images");
  let language = createViewerLanguage(options.locale, options.messages);
  const initial = normalizeSliceDisplay(options.display);
  const { centerSpace = "storedVoxel" } = options;
  if (centerSpace !== "storedVoxel" && centerSpace !== "rasVoxel") throw new RangeError("Invalid centre space");
  const listeners = new EventTarget();
  const lifetime = new AbortController();
  let display = initial;
  let current: MountedImage | undefined;
  let request: AbortController | undefined;
  let probe: AbortController | undefined;
  const traces = traceReader();
  let seek: { job: AbortController; target?: PendingView } | undefined;
  // The last published measurement can remain visible while a seek replaces pages.
  let visible: Selection | null = null;
  let pendingPosition: Position | undefined;
  let position: Position;
  let frame = 0;
  // The load ID tags events. The navigation revision invalidates older
  // seeks and restores within that same load, without changing event IDs.
  let id = 0;
  let navigationRevision = 0;
  let layer: PreparedOverlay | undefined;
  const panels = mountPanels(
    element,
    {
      requireImage: loaded,
      setPosition,
      frameResident,
      draw,
      redrawSlices,
      fallback,
      get hasImage() {
        return !!current;
      },
      get display() {
        return display;
      },
      get pendingPosition() {
        return pendingPosition;
      }
    },
    language
  );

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
      if (
        detail.id !== id ||
        (event === "selection" && detail !== visible) ||
        ((event === "loading" || event === "header") && !request) ||
        ("playing" in detail && detail.playing !== timer.active) ||
        ((event === "ready" || event === "preview") && !current)
      )
        return;
      // Readiness describes the mount. An earlier readiness listener may
      // have selected another voxel on this same image.
      receive(event === "ready" || event === "preview" ? (published() as ViewerEvents[K]) : detail);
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
    const { image, provisional } = loaded();
    const value = image.sample(position, frame);
    const active = layer?.prepare(position, display, frame);
    const overlay =
      active &&
      layer &&
      Object.freeze({
        source: layer.binding.source,
        frame: active.index,
        value: active.value
      });
    const timeSeconds = image.timing ? image.timing.offsetSeconds + frame * image.timing.stepSeconds : null;
    return Object.freeze({
      ...copyLocation(image.locate(position)),
      frame,
      frames: image.frames,
      id,
      origin,
      provisional,
      timeSeconds,
      value: Number.isFinite(value) ? value : null,
      ...(overlay ? { overlay } : {})
    });
  }
  function center(image = loaded().image): Position {
    const oriented = centerSpace === "rasVoxel" && image.rasDimensions;
    const [x, y, z] = oriented || image.dimensions;
    const xyz = [Math.floor(x / 2), Math.floor(y / 2), Math.floor(z / 2)] as const;
    // For even dimensions reflection swaps the two central voxels. Resolve
    // the tie once in the requested space, then keep all state in storage order.
    return {
      space: "storedVoxel",
      xyz: oriented ? copyPoint(image.locate({ space: "rasVoxel", xyz }).storedVoxel) : xyz
    };
  }

  function redrawSlices() {
    const item = current,
      renderer = panels.volume,
      before = visible;
    try {
      // A pending seek will repaint when its frame is resident.
      draw("off");
    } catch (error) {
      // Revoke the scan if the grid could only be partially restored.
      if (current === item && panels.volume === renderer && visible === before) failLoad(error);
      return false;
    }
    return current === item && panels.volume === renderer;
  }
  function fallback(cause: unknown) {
    const ticket = id;
    // Draw before showing or focusing a hidden grid. A host can export
    // from its focus handler as soon as the first canvas becomes active.
    if (!redrawSlices()) return false;
    panels.releaseVolume();
    emit("error", { id: ticket, stage: "volume", cause, ...viewerError("volume", cause, language) });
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
  function draw(mode = panels.mode) {
    if (!current || !frameResident()) return;
    if (mode !== "only") panels.drawSlices(current.image, position, frame, display, layer);
    if (mode !== "off" && panels.volume) panels.drawVolume(current.image, position, frame, display, layer);
    // A cursor queued during page eviction can outlive the seek if a
    // panel is lost. The first successful redraw may also be a layout
    // change that removes that panel, with no contextrestored event.
    if (!seek && pendingPosition) setPosition(pendingPosition);
  }
  // Publish only after a successful redraw and any final request checks.
  function redrawAndPublish(reason: Selection["origin"], slicesOnly = false, verify?: () => void) {
    const item = current,
      before = visible;
    draw(slicesOnly ? "off" : panels.mode);
    if (current !== item || visible !== before) return;
    const next = snapshot(reason);
    // The host can cancel during a decoder call. Keep verification inside
    // the rollback boundary so a cancelled draw restores the prior pixels.
    verify?.();
    // Keep the previous 3D view until the new slices and readout both work.
    if (slicesOnly) panels.releaseVolume();
    if (current !== item || visible !== before) return;
    visible = next;
    emit("selection", next);
  }
  // A borrowed decoder or a canvas can fail after part of a view has
  // changed. Restore pixels, readouts and capture state together, unless
  // a host callback already replaced the scan or published a newer point.
  function editViewWithRollback(change: () => void) {
    const item = current,
      before = visible,
      renderer = panels.volume;
    const target = seek?.target,
      staged = target?.layer;
    const previous = { frame, position, display, layer, volumeDisplay: panels.settings };
    try {
      change();
    } catch (cause) {
      if (current !== item || visible !== before) throw cause;
      ({ frame, position, display, layer } = previous);
      if (renderer === panels.volume) panels.settings = previous.volumeDisplay;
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
      throw cause;
    }
  }
  function commitSelection(
    reason: Selection["origin"],
    next: number,
    point: Position,
    target?: PendingView,
    verify?: () => void
  ) {
    editViewWithRollback(() => {
      frame = next;
      position = point;
      if (target) {
        display = target.display;
        layer = target.layer;
      }
      redrawAndPublish(reason, !!target, verify);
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
    commitSelection("position", frame, next);
    if (target && position === next) target.position = next;
  }

  function applyFrame(next: number, target: PendingView | undefined, verify: () => void) {
    const item = current,
      before = visible,
      settings = display;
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
      commitSelection(
        target?.origin ?? (point ? "position" : "frame"),
        next,
        target?.position ?? point ?? position,
        target,
        verify
      );
    } catch (error) {
      // A failed paint rolls back the frame. Carry its queued cursor to
      // recovery unless a host callback has already made a newer edit.
      if (point && current === item && visible === before && !pendingPosition) pendingPosition = point;
      throw error;
    }
  }

  // A cancelled request may have evicted the displayed frame. Only a newer
  // seek or closing the scan can cancel recovery of that frame and cursor.
  async function recover(series: NonNullable<LoadedImage["owned"]>, signal: AbortSignal) {
    let point: Position | undefined;
    try {
      await series.loadFrame(frame, signal);
      signal.throwIfAborted();
      point = pendingPosition;
      if (point) setPosition(point);
      else draw();
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof PendingSliceContext) {
        pendingPosition ??= point;
        return;
      }
      failLoad(error);
      throw error;
    }
  }

  async function navigate(nextFrame: number, target?: PendingView, operationSignal?: AbortSignal) {
    const item = loaded();
    if (!Number.isSafeInteger(nextFrame) || nextFrame < 0 || nextFrame >= item.image.frames) {
      throw new RangeError("Frame outside image");
    }
    const token = ++navigationRevision;
    panels.pending = target?.scene;
    function verify() {
      operationSignal?.throwIfAborted();
      if (token !== navigationRevision || item !== current) throw cancelled();
    }
    // A manual seek, reset or restore stops playback. An abort listener can
    // synchronously replace the scan or issue a newer navigation command.
    if (!operationSignal || target) {
      pause();
      verify();
    }
    if (!item.owned) {
      applyFrame(nextFrame, target, verify);
      return token;
    }

    // Aborting a provider can synchronously trigger another seek. Give
    // it this job to cancel before notifying the previous provider.
    const previous = seek;
    const job = new AbortController();
    seek = { job, target };
    traces.suspend();
    previous?.job.abort();
    const stop = requestSignal(job, operationSignal);
    let committed = false;
    try {
      // Cancelling the trace or prior seek can synchronously retire the
      // reader. Return the cancellation before touching that reader.
      stop.throwIfAborted();
      await item.owned.loadFrame(nextFrame, stop);
      stop.throwIfAborted();
      applyFrame(nextFrame, target, verify);
      committed = true;
      return token;
    } catch (cause) {
      if (seek?.job === job) {
        seek.target = undefined;
        if (pendingPosition || !frameResident()) await recover(item.owned, job.signal);
      }
      throw cause;
    } finally {
      if (seek?.job === job) {
        seek = undefined;
        traces.resume();
        // A speed change can abort the old playback read. Resume from
        // the recovered frame. A failed manual seek cancels queued Play.
        const interrupted = !target && operationSignal?.aborted;
        timer.seekSettled(committed || interrupted ? frame : null);
      }
    }
  }

  async function move(nextFrame: number, operationSignal?: AbortSignal) {
    await navigate(nextFrame, undefined, operationSignal);
  }
  const timer = playback(
    options.clock ?? {
      now: () => win.performance.now(),
      request: fn => win.requestAnimationFrame(fn),
      cancel: handle => win.cancelAnimationFrame(handle)
    },
    move,
    cause => emit("error", { id, stage: "playback", cause, ...viewerError("playback", cause, language) }),
    playing => emit("playback", Object.freeze({ id, playing }))
  );
  function pause() {
    timer.pause();
  }
  doc.addEventListener(
    "visibilitychange",
    () => {
      if (doc.hidden) pause();
    },
    { signal: lifetime.signal }
  );
  win.addEventListener("pagehide", pause, { signal: lifetime.signal });

  function clearImage() {
    navigationRevision++;
    const closing = current,
      pending = seek,
      sampling = probe,
      previous = request;
    request = undefined;
    current = undefined;
    seek = undefined;
    probe = undefined;
    traces.resume();
    closing?.access.release();
    layer = undefined;
    visible = null;
    pendingPosition = undefined;
    panels.clear();
    frame = 0;
    // Detach the old state before host cancellation callbacks run.
    try {
      pause();
    } finally {
      // A host playback clock can throw while cancelling its timer.
      pending?.job.abort();
      sampling?.abort();
      closing?.owned?.dispose();
      // A cancellation callback can start another load on this mount.
      previous?.abort();
    }
  }

  function failLoad(cause: unknown) {
    const failed = id;
    // A fatal draw can happen while a preview still awaits its tail.
    // Aborting clears the view and prevents that load publishing ready.
    request?.abort(cause);
    emit("error", { id: failed, stage: "load", cause, ...viewerError("load", cause, language) });
  }

  async function load(source: ImageSource, config: LoadOptions = {}) {
    assertLive();
    const ticket = ++id;
    clearImage();
    const parent = config.signal;
    if (id !== ticket) throw cancelled();
    parent?.throwIfAborted();
    const job = (request = new AbortController());
    const signal = requestSignal(job, parent);
    function verify() {
      signal.throwIfAborted();
      if (id !== ticket) throw cancelled();
    }
    function show(item: LoadedImage, preview: boolean) {
      verify();
      // Borrowed metadata and coordinate lookups can run host code. Prepare
      // the new view before committing any part of it to the live mount.
      const next = imageAccess(item.image);
      const point = current?.provisional ? position : center(next.image);
      const settings = current?.provisional ? display : fitDisplay(next.image, display);
      verify();
      current?.access.release();
      current = { ...item, access: next, provisional: preview };
      position = point;
      display = settings;
      redrawAndPublish("load");
      verify();
      emit(preview ? "preview" : "ready", published());
      verify();
      return published();
    }
    signal.addEventListener(
      "abort",
      () => {
        if (id === ticket) clearImage();
      },
      { once: true }
    );
    try {
      emit("loading", { id: ticket });
      const item = await readImage(
        source,
        config,
        signal,
        image => {
          show({ image }, true);
        },
        info => {
          verify();
          emit("header", { ...info, id: ticket });
        }
      );
      return show(item, false);
    } catch (cause) {
      if (id === ticket && !signal.aborted) failLoad(cause);
      job.abort();
      throw signal.reason && id !== ticket ? cancelled() : cause;
    }
  }

  function setVolume(next: VolumeMode, overrides: Partial<VolumeDisplay> = {}) {
    return panels.applyVolume(next, overrides);
  }

  async function sampleSeries({
    maxSamples = 4096,
    signal
  }: {
    maxSamples?: number;
    signal?: AbortSignal;
  } = {}): Promise<MeasurementReport["samples"]> {
    const item = loaded();
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) throw new RangeError("Invalid sample count");
    // A paged seek has already superseded the visible voxel. Do not queue
    // its stale trace ahead of the read that may need to restore this frame.
    if (pendingPosition) throw cancelled();
    const previous = probe;
    const job = (probe = new AbortController());
    previous?.abort();
    try {
      const stop = requestSignal(job, signal);
      stop.throwIfAborted();
      const samples = await sampleTrace(item, position, maxSamples, stop, traces);
      stop.throwIfAborted();
      return samples;
    } finally {
      if (probe === job) probe = undefined;
    }
  }

  function completeImage(action: "capturing" | "restoring") {
    const item = loaded();
    if (item.provisional) throw new Error("Wait for complete image before " + action);
    if (action === "capturing" && !frameResident()) throw new Error("Wait for the current frame before capturing");
    return item;
  }

  return {
    on,
    load,
    setPosition,
    pause,
    sampleSeries,
    setVolume,
    get locale() {
      return language.locale;
    },
    setLocale(locale: string, messages?: ViewerMessages) {
      assertLive();
      const next = createViewerLanguage(locale, messages);
      panels.setLanguage(next);
      language = next;
    },
    /** Synchronous, read-only sampling of resident data. Preview promotion, replacement,
     * failure and disposal revoke this view. Acquire it again on each new load event. */
    get image() {
      return current?.access.image ?? null;
    },
    get selection() {
      return visible;
    },
    get timing() {
      return current?.access.image.timing ?? null;
    },
    /** Slice counts in display order, falling back to storage order for unorientable grids. */
    get sliceCounts() {
      const image = current?.access.image;
      return image?.rasDimensions ?? image?.dimensions ?? null;
    },
    get display() {
      return display;
    },
    get volumeMode() {
      return panels.mode;
    },
    get playing() {
      return timer.active;
    },
    get disposed() {
      return lifetime.signal.aborted;
    },
    capture(source: SourceRef) {
      return captureSession(
        completeImage("capturing").image,
        source,
        position,
        frame,
        display,
        panels.mode,
        panels.settings,
        layer
      );
    },
    /** Save the base voxel and its slice display. The host controls note storage. */
    captureFinding(source: SourceRef, note = ""): Finding {
      const image = completeImage("capturing").image;
      return captureFinding(image, source, captureSelection(image, source, position, frame, display), note);
    },
    /** Reopen a base measurement only after checking its source, grid and sampled value. */
    async restoreFinding(
      source: SourceRef,
      input: unknown,
      { signal }: { signal?: AbortSignal } = {}
    ): Promise<Finding> {
      signal?.throwIfAborted();
      const item = completeImage("restoring");
      // Reject a wrong revision or grid before any remote frame requests.
      const { saved, point, settings, frame: requestedFrame } = prepareFindingRestore(item.image, source, input);
      const next: PendingView = {
        origin: "restore",
        position: point,
        display: settings,
        validate() {
          // Unlike session edits, a change of point during a seek must
          // never associate the note with the edited view. Reject before
          // drawing so the normal failed-seek path recovers evicted pages.
          if (next.position !== point || next.display !== settings || next.layer) throw cancelled();
          verifyFinding(item.image, source, saved);
        }
      };
      const token = await navigate(requestedFrame, next, signal);
      if (token !== navigationRevision || item !== current || position !== point || display !== settings || layer)
        throw cancelled();
      return saved;
    },
    async restore(source: SourceRef, input: unknown, overlay?: OverlaySource) {
      const item = completeImage("restoring");
      const next = {
        ...restoreSession(item.image, source, input, overlay ?? layer?.binding),
        origin: "restore" as const
      };
      try {
        const token = await navigate(next.frame, next);
        if (next.scene && panels.pending === next.scene) {
          await panels.applyVolume(next.scene.mode, next.scene.settings, next.scene);
        }
        if (token !== navigationRevision || item !== current) throw cancelled();
        return published();
      } finally {
        if (panels.pending === next.scene) panels.pending = undefined;
      }
    },
    setFrame(next: number) {
      return move(next);
    },
    /** Borrow a registered layer. Tinting the volume never changes base measurements. */
    setOverlay(input: SliceOverlay | null) {
      const { image, provisional } = loaded();
      if (provisional || !frameResident()) throw new Error("Wait for the current frame before changing overlays");
      const next = input === null ? undefined : prepareOverlay(image, input);
      next?.prepare(position, display, frame);
      editViewWithRollback(() => {
        // A selection listener can start a different restore with its own layer.
        if (seek?.target) seek.target.layer = next;
        layer = next;
        redrawAndPublish("overlay");
      });
    },
    /** Default elapsed playback can skip late frames. Use "every-frame" for sequential review. */
    play(fps = 5, mode: PlaybackMode = "elapsed") {
      const { image } = loaded();
      if (!doc.hidden) timer.play(seek ? null : frame, image.frames, fps, mode);
    },
    setDisplay(update: Partial<SliceDisplay>) {
      assertLive();
      const next = prepareDisplayUpdate(display, update);
      layer?.prepare(pendingPosition ?? position, next, frame);
      // Apply only the edited fields to a pending reset or restore. The live
      // view keeps the same edits if the new frame fails to load.
      const target = seek?.target,
        restoring = panels.pending;
      const staged =
        target &&
        prepareDisplayUpdate(target.display, update, () => ({ image: loaded().image, position: target.position }));
      // Hidden slices must be ready to draw on a mode switch or WebGL fallback.
      if (current && (panels.mode === "only" || !frameResident())) layoutSlices(current.image, position, next);
      editViewWithRollback(() => {
        if (panels.settings && "window" in update) panels.settings = { ...panels.settings, window: next.window };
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
      return panels.capture(options);
    },
    async reset() {
      const { image } = loaded();
      await navigate(0, { origin: "reset", display: fitDisplay(image, initial), position: center() });
    },
    dispose() {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      id++;
      try {
        clearImage();
      } finally {
        panels.root.remove();
      }
    }
  };
}

export type Viewer = ReturnType<typeof createViewer>;
