// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Position, ScalarImage } from "../geometry/index.mjs";
import { createViewerLanguage, type ViewerLanguage } from "./language.mjs";
import { createStatus, describeVoxel, readVoxelMeasurement, type Measurement } from "./readout.mjs";
import type { VolumeTint } from "./overlay.mjs";
import type { ColorMap } from "./palette.mjs";
import type { Octant, VolumeCamera, VolumeDisplay } from "./state.mjs";
import { createVolumeRenderer, type VolumeFrame } from "./volume-renderer.mjs";
import { PendingSliceContext } from "./png.mjs";

export type { Octant, VolumeCamera, VolumeDisplay };
export const defaultVolumeDisplay: VolumeDisplay = Object.freeze({
  camera: Object.freeze({ yaw: 35, pitch: 25, zoom: 1 }),
  window: null,
  cutaway: null
});

const degrees = 180 / Math.PI;

/** Orient the camera towards the centre from one anatomical octant. */
export function faceOctant([x, y, z]: Octant, zoom = 1): VolumeCamera {
  return { yaw: degrees * Math.atan2(x, -y), pitch: degrees * Math.asin(z / Math.sqrt(3)), zoom };
}

interface Scene extends VolumeFrame {
  // Keep the measurement with the texture when a paged seek evicts its samples.
  measurement?: Measurement;
}

/** Orthographic RAS volume projection. Pointer and keyboard picks select the
 * sample contributing most to a ray. Press Enter to aim or select.
 * A paged host can defer pick announcements while the displayed frame is evicted. */
export function createVolumeView(
  element: HTMLElement,
  select: (position: Position) => void,
  onCamera?: (camera: VolumeCamera) => void,
  onError?: (error: Error) => void,
  frameResident: () => boolean = () => true,
  lang: ViewerLanguage = createViewerLanguage()
) {
  const doc = element.ownerDocument;
  const panel = doc.createElement("div");
  Object.assign(panel.style, { position: "relative", width: "100%", height: "100%", overflow: "clip" });
  const canvas = panel.appendChild(doc.createElement("canvas"));
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.style.display = "block";
  canvas.style.outlineOffset = "-3px";
  canvas.style.width = canvas.style.height = "100%";
  // Size from the panel even when the host caps other canvases. Keep
  // the default 300:150 ratio for an auto height so changing the WebGL
  // buffer cannot feed a new intrinsic height back into ResizeObserver.
  canvas.style.maxWidth = canvas.style.maxHeight = "100%";
  canvas.style.aspectRatio = "2 / 1";
  canvas.style.touchAction = "none";
  const context = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    depth: false,
    preserveDrawingBuffer: true
  });
  if (!context) throw new Error("WebGL2 is unavailable. Use the slice viewer.");
  const gl = context;
  let gpu: ReturnType<typeof createVolumeRenderer> | undefined;
  try {
    gpu = createVolumeRenderer(gl);
  } catch (error) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
  let scene: Scene | undefined;
  let disposed = false;
  const lifetime = new AbortController();
  const listener = { signal: lifetime.signal };
  const status = createStatus(panel);
  const marker = panel.appendChild(doc.createElement("span"));
  marker.setAttribute("aria-hidden", "true");
  Object.assign(marker.style, {
    position: "absolute",
    pointerEvents: "none",
    width: "9px",
    height: "9px",
    border: "2px solid #60e9db",
    boxShadow: "0 0 0 1px black, inset 0 0 0 1px black",
    borderRadius: "50%",
    transform: "translate(-50%, -50%)"
  });

  // Keep the keyboard target in raster coordinates, independent of CSS size
  // and device scale. Its ring never changes the sampled WebGL image.
  let aim: { x: number; y: number } | undefined;
  const arrows = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
  const baseKeys = arrows.join(" ") + " Enter Space ";
  const aimKeys = "Home Escape " + arrows.map(key => "Shift+" + key).join(" ");
  function readout({ image, frame, tint }: Scene, point: Position) {
    const sample = readVoxelMeasurement(image, point, frame);
    if (tint && sample.xyz) sample.overlay = { frame: tint.index, value: tint.selected(sample.xyz) };
    return sample;
  }
  function location() {
    if (aim) {
      return lang.text("target", { column: aim.x + 1, width: canvas.width, row: aim.y + 1, height: canvas.height });
    }
    if (!scene) return "";
    const { camera } = scene.display;
    return lang.text("camera", {
      yaw: Math.round(camera.yaw),
      pitch: Math.round(camera.pitch),
      zoom: Math.round(100 * camera.zoom)
    });
  }
  function describe() {
    if (!scene?.measurement || !gpu) return;
    const {
      measurement,
      display: { cutaway, cutawaySpace }
    } = scene;
    const corner = cutaway
      ? lang.text(cutawaySpace === "rasVoxel" ? "nativeCutaway" : "cutaway", {
          side: lang.text(cutaway[0] > 0 ? "right" : "left"),
          front: lang.text(cutaway[1] > 0 ? "anterior" : "posterior"),
          height: lang.text(cutaway[2] > 0 ? "superior" : "inferior")
        })
      : lang.text("noCutaway");
    const info = [
      describeVoxel(measurement, lang),
      corner,
      location(),
      lang.text(aim ? "aiming" : "volumeControls")
    ].join(" ");
    if (canvas.getAttribute("aria-description") !== info) canvas.setAttribute("aria-description", info);
  }

  // Remember the meaning of the last keyboard response, never an old
  // translated string or a reference to an evicted image.
  type Response =
    | Measurement
    | "selectionUnchanged"
    | "noVisibleSample"
    | "waitingForFrame"
    | "volumeControls"
    | "aiming"
    | "location";
  let response: Response | undefined;
  function announce(next?: Response) {
    response = next;
    let message = "";
    if (typeof next === "object") message = describeVoxel(next, lang);
    else if (next === "aiming") message = location() + " " + lang.text("aiming");
    else if (next === "location") message = location();
    else if (next) message = lang.text(next);
    if (status.textContent !== message) status.textContent = message;
  }
  function setLanguage(next: ViewerLanguage) {
    if (disposed) return;
    lang = next;
    panel.lang = lang.locale;
    panel.dir = lang.direction;
    canvas.setAttribute("aria-label", lang.text("volume"));
    describe();
    announce(response);
  }
  setLanguage(lang);
  function setTarget(next?: typeof aim) {
    if (!next || !aim) {
      marker.hidden = !next;
      canvas.setAttribute("aria-keyshortcuts", baseKeys + (next ? aimKeys : "= -"));
    }
    aim = next;
    if (aim) {
      marker.style.left = ((aim.x + 0.5) * 100) / canvas.width + "%";
      marker.style.top = ((aim.y + 0.5) * 100) / canvas.height + "%";
    }
    describe();
  }
  setTarget();

  function discard() {
    scene = undefined;
    drag = undefined;
    stopAiming();
    canvas.removeAttribute("aria-description");
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  let requested: Scene | undefined;
  function paint(next: Scene) {
    if (!gpu || disposed || gl.isContextLost()) return;
    // A borrowed decoder may synchronously move the cursor while filling
    // a texture or reading a label. Finish using the shared upload buffer
    // before drawing the most recent request.
    if (requested) {
      requested = next;
      return;
    }
    scene = undefined;
    const width = element.clientWidth || 320,
      height = element.clientHeight || 320;
    const scale = Math.min(window.devicePixelRatio || 1, 1024 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)),
      h = Math.max(1, Math.round(height * scale));
    if (aim && (canvas.width !== w || canvas.height !== h)) stopAiming();
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    try {
      requested = next;
      while (!disposed && gpu) {
        next = requested;
        gpu.draw(next);
        if (disposed || next !== requested) continue;
        next.measurement ??= readout(next, next.position);
        if (disposed || next !== requested) continue;
        scene = next;
        describe();
        break;
      }
    } catch (error) {
      // Never leave stale anatomy visible after a refused frame.
      discard();
      throw error;
    } finally {
      requested = undefined;
    }
  }
  function draw(
    image: ScalarImage,
    position: Position,
    frame: number,
    display: VolumeDisplay,
    colorMap: ColorMap = "gray",
    tint?: VolumeTint
  ) {
    if (disposed) return;
    announce();
    const next = { image, position, frame, display, colorMap, tint };
    if (!gpu || gl.isContextLost()) {
      scene = next;
      throw new Error("WebGL2 context lost. Use slices until it recovers.");
    }
    paint(next);
  }

  // Event-driven redraws have no caller waiting for a thrown error.
  function redraw(next: Scene) {
    try {
      paint(next);
      return scene === next;
    } catch (error) {
      onError?.(error as Error);
      return false;
    }
  }
  function change(yaw: number, pitch: number, factor = 1) {
    if (!scene || !gpu) return;
    const { display } = scene;
    const camera = {
      yaw,
      pitch: Math.max(-90, Math.min(90, pitch)),
      zoom: Math.max(0.25, Math.min(8, display.camera.zoom * factor))
    };
    if (redraw({ ...scene, display: { ...display, camera } })) onCamera?.(camera);
  }
  function pick(x: number, y: number, keyboard: boolean) {
    if (
      !scene ||
      !gpu ||
      gl.isContextLost() ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      y < 0 ||
      x >= canvas.width ||
      y >= canvas.height
    )
      return;
    let point;
    try {
      point = gpu.pick(x, canvas.height - 1 - y);
    } catch (error) {
      discard();
      onError?.(error as Error);
      return;
    }
    const picked = scene;
    if (point) {
      try {
        select(point);
      } catch (error) {
        // A linked slice can reject an otherwise valid GPU pick before
        // changing the selection. Keep the scene and let the user retry.
        if (!(error instanceof PendingSliceContext)) throw error;
        announce("selectionUnchanged");
        return;
      }
    }
    if (keyboard && scene?.image === picked.image && scene.frame === picked.frame) {
      // Standalone callers can handle the pick without redrawing. The
      // embedded viewer redraws synchronously or queues it for a later frame.
      if (!point) announce("noVisibleSample");
      else if (!frameResident()) announce("waitingForFrame");
      else announce(scene === picked ? readout(scene, point) : scene.measurement);
    }
  }
  function stopAiming() {
    if (aim) setTarget();
    announce();
  }
  canvas.addEventListener("blur", stopAiming, listener);
  canvas.addEventListener(
    "keydown",
    event => {
      const key = event.key;
      if (
        !scene ||
        !gpu ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.shiftKey && key !== "+" && !(aim && arrows.includes(key)))
      )
        return;
      if (key === "Enter" || key === " ") {
        event.preventDefault();
        if (event.repeat) return;
        if (aim) {
          const { x, y } = aim;
          setTarget();
          pick(x, y, true);
        } else {
          setTarget({ x: Math.floor(canvas.width / 2), y: Math.floor(canvas.height / 2) });
          announce("aiming");
        }
        return;
      }
      if (aim) {
        if (key === "Escape") {
          setTarget();
          announce("volumeControls");
        } else if (key === "Home" || arrows.includes(key)) {
          const move = (n: number, size: number, delta: number) => {
            if (key === "Home") return Math.floor(size / 2);
            const step = event.shiftKey ? Math.max(1, Math.round(size / 10)) : 1;
            return Math.max(0, Math.min(size - 1, n + delta * step));
          };
          setTarget({
            x: move(aim.x, canvas.width, Number(key === "ArrowRight") - Number(key === "ArrowLeft")),
            y: move(aim.y, canvas.height, Number(key === "ArrowDown") - Number(key === "ArrowUp"))
          });
          announce("location");
        } else return;
        event.preventDefault();
        return;
      }
      const { yaw, pitch } = scene.display.camera;
      switch (key) {
        case "ArrowRight":
          change(yaw + 5, pitch);
          break;
        case "ArrowLeft":
          change(yaw - 5, pitch);
          break;
        case "ArrowUp":
          change(yaw, pitch + 5);
          break;
        case "ArrowDown":
          change(yaw, pitch - 5);
          break;
        case "+":
        case "=":
          change(yaw, pitch, 1.1);
          break;
        case "-":
          change(yaw, pitch, 1 / 1.1);
          break;
        default:
          return;
      }
      if (scene) announce("location");
      event.preventDefault();
    },
    listener
  );
  canvas.addEventListener(
    "wheel",
    event => {
      if (!scene || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      stopAiming();
      const { yaw, pitch } = scene.display.camera;
      change(yaw, pitch, Math.exp(-0.001 * event.deltaY));
    },
    { ...listener, passive: false }
  );
  let drag: { id: number; x: number; y: number; camera: VolumeCamera; moved: boolean } | undefined;
  canvas.addEventListener(
    "pointerdown",
    event => {
      if (!scene || !event.isPrimary || event.button !== 0) return;
      stopAiming();
      canvas.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, camera: scene.display.camera, moved: false };
    },
    listener
  );
  canvas.addEventListener(
    "pointermove",
    event => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x,
        dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      if (drag.moved) change(drag.camera.yaw - dx * 0.5, drag.camera.pitch + dy * 0.5);
    },
    listener
  );
  canvas.addEventListener(
    "pointerup",
    event => {
      if (drag?.id !== event.pointerId) return;
      const { moved } = drag;
      drag = undefined;
      if (!gpu || !scene || moved) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - rect.left) / rect.width) * canvas.width);
      const y = Math.floor(((event.clientY - rect.top) / rect.height) * canvas.height);
      pick(x, y, false);
    },
    listener
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      drag = undefined;
    },
    listener
  );
  canvas.addEventListener(
    "webglcontextlost",
    event => {
      event.preventDefault();
      stopAiming();
      canvas.removeAttribute("aria-description");
      gpu = undefined;
      onError?.(new Error("WebGL2 context lost. Slice viewing remains available."));
    },
    listener
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      try {
        gpu = createVolumeRenderer(gl);
        if (scene) paint(scene);
      } catch (error) {
        onError?.(error as Error);
      }
    },
    listener
  );
  const resize = new ResizeObserver(() => {
    if (scene) redraw(scene);
  });
  element.appendChild(panel);
  resize.observe(element);
  return {
    draw,
    setLanguage,
    /** Refresh at the current panel size and copy in the same task. */
    captureCanvas() {
      if (!scene || !gpu || disposed || gl.isContextLost()) throw new Error("No volume image to export");
      paint(scene);
      if (gl.isContextLost()) throw new Error("Lost volume image during export");
      return canvas;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      lifetime.abort();
      resize.disconnect();
      scene = undefined;
      response = undefined;
      gpu?.dispose();
      gpu = undefined;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      panel.remove();
    }
  };
}
