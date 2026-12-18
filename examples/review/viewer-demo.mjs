// SPDX-License-Identifier: AGPL-3.0-or-later
import { createScalarImage, parseFinding } from "./geometry/index.mjs";
import { createViewer, defaultSliceDisplay, readScalarImage } from "./viewer/index.mjs";
import { faceOctant } from "./viewer/volume3d.mjs";

const el = id => document.getElementById(id);
const viewer = createViewer(el("mount"));
const hint = el("hint").textContent;
let previousHint;
function status(text) {
  previousHint = undefined;
  el("hint").textContent = text;
}
function frameWarning(text) {
  // A retry should not erase an unrelated warning, such as a 3D fallback.
  previousHint ??= el("hint").textContent;
  el("hint").textContent = text;
}
let generation = 0;
const octants = new Map();
let probe;
for (const x of [1, -1]) for (const y of [-1, 1]) for (const z of [1, -1]) {
  const label = (x > 0 ? "R" : "L") + (y > 0 ? "A" : "P") + (z > 0 ? "S" : "I");
  octants.set(label, [x, y, z]);
  el("cut").add(new Option(label, label));
}

// An asymmetric analytic shell, two cavities and a moving high-intensity sphere.
const grid = { dimensions: [80, 96, 72], frames: 12, affineMM: [[1, 0, 0, -40], [0, 1, 0, -48], [0, 0, 1, -36]] };
function sphere(i, j, k, t) {
  return (i - 56) ** 2 + (j - 36 - 2 * t) ** 2 + (k - 36) ** 2 < 28;
}
function sampleVolume() {
  return new Uint8Array(window.niftiFixture(grid.dimensions, [1, 1, 1], grid.frames,
    grid.affineMM, (i, j, k, t) => {
      const x = i - 40, y = j - 48, z = k - 36;
      const r = (x / 35) ** 2 + (y / 43) ** 2 + (z / 31) ** 2;
      if (r > 1) return 0;
      if (r > 0.92) return 30;
      if (r > 0.86) return 178;
      if (r > 0.81) return 22;
      const wave = Math.sin((x + y) / 3) * Math.cos((z - y) / 4) * Math.sin((x + z) / 4);
      if (r + 0.2 * wave > 0.6) return 95 + wave * 32;
      if (sphere(i, j, k, t)) return 240;
      if (((Math.abs(x) - 7) / 4) ** 2 + (y / 14) ** 2 + (z / 5) ** 2 < 1) return 18;
      return 136 + 10 * wave + t;
    }));
}

let mask, maskRead;
let maskRevision = 0;
function maskControls(error) {
  const ready = viewer.selection?.worldMM && !viewer.selection.provisional;
  const chosen = el("mask-local").files.length > 0;
  el("mask-confirm").hidden = !chosen;
  el("mask-sample").hidden = !el("phantom").hidden;
  el("mask-sample").disabled = el("mask-open").disabled = el("mask-apply").disabled = !ready;
  el("mask-mode").disabled = el("mask-opacity").disabled = !mask;
  el("mask-mode").value = mask?.style.kind ?? "labels";
  el("mask-opacity").value = mask?.opacity ?? 0.75;
  el("mask-tint").disabled = !mask || viewer.volumeMode === "off";
  el("mask-tint").checked = mask?.volume === "tint";
  el("mask-remove").disabled = !mask && !maskRead;
  el("mask-remove").textContent = maskRead ? "Cancel load" : "Remove";
  const name = mask?.frame === "linked" ? "Moving sphere" : "Local labels";
  el("mask-status").textContent = error || (maskRead ? "Checking labels…" :
    !ready ? "A volume with RAS coordinates in mm is required." :
    mask ? name + (mask.volume && viewer.volumeMode !== "off" ? " · 3D tint on" : " · Slices only") :
    "Label 0 is transparent");
}
function stopMaskRead() {
  maskRead?.abort();
  maskRead = undefined;
  el("mask-local").value = "";
}
function applyMask(binding) {
  const next = binding && { ...binding, opacity: Number(el("mask-opacity").value),
    volume: el("mask-tint").checked ? "tint" : undefined,
    style: { kind: el("mask-mode").value, color: [255, 90, 50] } };
  viewer.setOverlay(next);
  mask = next;
}

// Validate even off-screen labels before publishing. Yield between batches
// so a replacement volume or cancellation can interrupt a large file.
async function checkLabels(image, signal) {
  const [nx, ny, nz] = image.dimensions;
  if (image.frames !== 1 || !image.transform.affineMM || nx * ny * nz > 256 ** 3) throw new RangeError();
  const xyz = [0, 0, 0];
  const point = { space: "storedVoxel", xyz };
  for (let i = 0; i < nx * ny * nz; i++) {
    if (i && i % 131072 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    xyz[0] = i % nx;
    xyz[1] = Math.floor(i / nx) % ny;
    xyz[2] = Math.floor(i / (nx * ny));
    const value = image.sample(point);
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError();
  }
}
async function loadMask(file) {
  stopMaskRead();
  maskRead = new AbortController();
  const { signal } = maskRead;
  maskControls();
  try {
    let image;
    if (file) {
      image = await readScalarImage(file, {
        format: /\.mg[hz]$/i.test(file.name) ? "mgh" : "nifti", signal, maxBytes: 64 * 1024 ** 2
      });
      await checkLabels(image, signal);
    } else {
      const [nx, ny, nz] = grid.dimensions;
      image = createScalarImage({ ...grid, read: i => Number(sphere(i % nx, Math.floor(i / nx) % ny,
        Math.floor(i / (nx * ny)) % nz, Math.floor(i / (nx * ny * nz)))) });
    }
    signal.throwIfAborted();
    applyMask({ image, frame: file ? 0 : "linked", source: { id: "mask", revision: String(++maskRevision) },
      registration: "same-world" });
    maskRead = undefined;
    maskControls();
  } catch {
    if (signal.aborted) return;
    maskRead = undefined;
    maskControls("Choose one frame of nonnegative integer labels with RAS coordinates in mm (64 MiB, up to 256³ voxels).");
  }
}
el("mask-toggle").onclick = () => {
  el("mask-panel").hidden = !el("mask-panel").hidden;
  el("mask-toggle").setAttribute("aria-expanded", String(!el("mask-panel").hidden));
};
el("mask-open").onclick = () => el("mask-local").click();
el("mask-local").onchange = () => {
  maskRead?.abort();
  maskRead = undefined;
  maskControls();
  el("mask-apply").focus();
};
el("mask-apply").onclick = () => {
  const file = el("mask-local").files[0];
  if (file) void loadMask(file);
  el("mask-open").focus();
};
el("mask-cancel").onclick = () => {
  stopMaskRead();
  maskControls();
  el("mask-open").focus();
};
el("mask-sample").onclick = () => loadMask();
function changeMask(next) {
  try {
    applyMask(next);
    maskControls();
  } catch { maskControls("Wait for the current frame to load and try again."); }
}
el("mask-tint").onchange = el("mask-mode").onchange = el("mask-opacity").onchange = () => changeMask(mask);
el("mask-remove").onclick = () => {
  const cancel = !!maskRead;
  stopMaskRead();
  if (cancel) maskControls();
  else changeMask(null);
};

viewer.on("playback", ({ playing }) => {
  el("play").textContent = playing ? "Pause" : "Play";
});
function controls() {
  const ready = !!viewer.selection;
  maskControls();
  for (const id of ["space", "point", "go", "reset", "layout", "volume"]) el(id).disabled = !ready;
  el("cut").disabled = !ready || el("volume").value === "off";
  el("cut-space").disabled = el("cut").disabled || !el("cut").value;
  el("finding-toggle").disabled = el("snapshot").disabled = !ready || viewer.selection.provisional;
  el("tiles").hidden = el("layout").value !== "lightbox";
  for (const id of ["time", "play", "speed", "every-frame", "trace"]) el(id).disabled = !(viewer.selection?.frames > 1);
  if (!ready) {
    el("point").value = el("world").textContent = el("scalar").textContent = el("frame-number").textContent = "";
    el("time").max = 1;
    el("time").removeAttribute("aria-valuetext");
    el("time").style.setProperty("--progress", "0%");
  }
}

function closeSignal() {
  probe?.abort();
  probe = undefined;
  el("trace").setAttribute("aria-expanded", "false");
  el("signal-panel").hidden = true;
  el("curve").removeAttribute("d");
  el("summary").textContent = "";
}

async function showSignal() {
  probe?.abort();
  probe = new AbortController();
  const { signal } = probe;
  const { frames, storedVoxel } = viewer.selection;
  el("curve").removeAttribute("d");
  el("summary").textContent = "Sampling frames…";
  try {
    const samples = await viewer.sampleSeries({ maxSamples: 512, signal });
    if (signal.aborted) return;
    const values = samples.map(point => point.value).filter(Number.isFinite);
    if (!values.length) { el("summary").textContent = "No finite samples"; return; }
    const low = Math.min(...values), high = Math.max(...values);
    const count = samples.length < frames ? samples.length + " sampled frames of " + frames : frames + " frames";
    const step = viewer.timing?.stepSeconds;
    const interval = step ? " · " + Number(step.toPrecision(6)) + " s per frame" : "";
    el("summary").textContent = "Voxel " + storedVoxel.join(", ") + " · " + count + interval + " · " +
      Number(low.toPrecision(5)) + " to " + Number(high.toPrecision(5));
    let path = "", move = "M";
    for (const { frame, value } of samples) {
      if (value === null) { move = "M"; continue; }
      const y = low === high ? 50 : 95 - 90 * (value - low) / (high - low);
      path += move + (1000 * frame / (frames - 1)) + " " + y;
      move = "L";
    }
    el("curve").setAttribute("d", path);
  } catch (error) {
    if (!signal.aborted && error.name !== "AbortError") el("summary").textContent = "Signal unavailable";
  }
}
el("trace").onclick = () => {
  if (!el("signal-panel").hidden) return closeSignal();
  el("trace").setAttribute("aria-expanded", "true");
  el("signal-panel").hidden = false;
  void showSignal();
};
function seek(frame) {
  el("time").value = frame;
  el("time").dispatchEvent(new Event("input"));
}
el("signal").onclick = event => {
  const box = el("signal").getBoundingClientRect();
  seek(1 + Math.round((event.clientX - box.left) / box.width * (Number(el("time").max) - 1)));
};
el("signal").onkeydown = event => {
  const current = el("time").valueAsNumber;
  const next = {
    ArrowLeft: current - 1, ArrowDown: current - 1, ArrowRight: current + 1, ArrowUp: current + 1,
    Home: 1, End: Number(el("time").max)
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  seek(next);
};

function clearPointError() {
  el("point").removeAttribute("aria-invalid");
  el("point-error").textContent = "";
  el("point-error").hidden = true;
}
function showCoordinates(selection) {
  const selector = el("space");
  for (const option of selector.options) option.disabled = selection[option.value] === null;
  if (!selection[selector.value]) selector.value = "storedVoxel";
  const space = selector.value;
  el("point").setAttribute("aria-label", {
    storedVoxel: "Stored voxel i, j, k", rasVoxel: "RAS voxel x, y, z", worldMM: "RAS x, y, z in millimetres"
  }[space]);
  el("point").value = selection[space].join(", ");
  clearPointError();
  el("world").textContent = space === "worldMM" ? "Stored voxel " + selection.storedVoxel.join(", ") :
    selection.worldMM ? "RAS " + selection.worldMM.map(x => x.toFixed(1)).join(", ") + " mm" : "World position unavailable";
}
el("point").oninput = clearPointError;
el("space").onchange = () => showCoordinates(viewer.selection);

viewer.on("selection", selection => {
  const { value, frame, frames, timeSeconds, origin } = selection;
  if (previousHint !== undefined && origin === "frame") status(previousHint);
  const moved = origin !== "frame" && origin !== "overlay";
  if (moved) showCoordinates(selection);
  el("scalar").textContent = "Value " + (value === null ? "—" : Number(value.toPrecision(6)));
  el("mask-value").hidden = !selection.overlay;
  el("mask-value").textContent = selection.overlay ? "Label " + (selection.overlay.value ?? "—") : "";
  el("frame-number").textContent = (frame + 1) + " / " + frames;
  // Keep the native range and signal slider in the same units even when
  // the platform exposes numeric values without the custom value text.
  el("time").max = frames;
  el("time").value = frame + 1;
  const time = timeSeconds === null ? "" : ", " + Number(timeSeconds.toPrecision(6)) + (timeSeconds === 1 ? " second" : " seconds");
  const label = "Frame " + (frame + 1) + " of " + frames + time;
  el("time").setAttribute("aria-valuetext", label);
  el("signal").setAttribute("aria-valuemax", frames);
  el("signal").setAttribute("aria-valuenow", frame + 1);
  el("signal").setAttribute("aria-valuetext", label + ", " + el("scalar").textContent);
  el("time").style.setProperty("--progress", (100 * frame / Math.max(1, frames - 1)) + "%");
  const x = 1000 * frame / Math.max(1, frames - 1);
  el("mark").setAttribute("x1", x);
  el("mark").setAttribute("x2", x);
  if (!el("signal-panel").hidden && moved) void showSignal();
});
viewer.on("error", ({ stage }) => {
  if (stage === "load") {
    stopMaskRead();
    closeSignal();
    mask = undefined;
    el("mask-value").hidden = true;
    el("phantom").hidden = false;
    status("Could not display this image. Reopen it or choose another file.");
  } else if (stage === "volume") {
    el("volume").value = "off";
    status("3D is unavailable for this image or browser. The slices are still interactive.");
  } else if (stage === "playback" && viewer.selection) frameWarning("Playback stopped. The requested frame was unavailable.");
  controls();
});

async function volume() {
  if (!viewer.selection) return;
  const cutaway = octants.get(el("cut").value) ?? null;
  await viewer.setVolume(el("volume").value, {
    cutaway, cutawaySpace: el("cut-space").value, camera: faceOctant(cutaway ?? [1, -1, 1], 1.4)
  });
  controls();
}
function settings(display = defaultSliceDisplay) {
  mask = undefined;
  el("mask-value").hidden = true;
  el("mask-value").textContent = "";
  el("layout").value = display.layout;
  el("convention").value = display.convention;
  el("palette").value = display.colorMap;
  el("magnification").value = String(display.zoom);
  el("crosshair").checked = display.cursor;
  el("low").value = display.window?.[0] ?? "";
  el("high").value = display.window?.[1] ?? "";
  el("cut").value = "RPS";
  el("cut-space").value = "worldMM";
  el("volume").value = "alongside";
  el("plane").value = "axial";
  el("first").value = 0;
  el("step").value = 1;
  el("count").value = 12;
  el("display-error").textContent = "";
  for (const id of ["first", "step", "count", "low", "high"]) el(id).removeAttribute("aria-invalid");
  status(hint);
}
async function open(file) {
  const ticket = ++generation;
  resetFinding(file);
  stopMaskRead();
  closeSignal();
  clearPointError();
  settings();
  el("phantom").hidden = !file;
  const mgh = file && /\.mg[hz]$/i.test(file.name);
  el("dataset").textContent = mgh ? "Local MGH" : file ? "Local NIfTI" : "Synthetic NIfTI";
  const loading = viewer.load(file ?? sampleVolume(), mgh ? { format: "mgh" } :
    { mode: file && /\.nii$/i.test(file.name) ? "paged" : "sequential" });
  viewer.setDisplay(defaultSliceDisplay);
  controls();
  status("Loading volume…");
  try {
    await loading;
    if (ticket !== generation) return;
    status(hint);
    await volume();
  } catch {
    if (ticket !== generation) return;
    status("Cannot load this file. Choose a supported scalar NIfTI, MGH or MGZ within the size limit.");
    controls();
  }
}

function display() {
  if (!viewer.selection) return;
  const layout = el("layout").value;
  const plane = el("plane").value;
  const slices = viewer.sliceCounts[{ axial: 2, coronal: 1, sagittal: 0 }[plane]];
  el("first").max = slices - 1;
  // Keep incomplete numeric edits local to their control. A bad tile count
  // must not block leaving Lightbox or applying a new orientation.
  const errors = [];
  const lightbox = { ...viewer.display.lightbox, plane };
  for (const id of ["first", "step", "count"]) {
    const field = el(id);
    field.removeAttribute("aria-invalid");
    if (layout !== "lightbox") continue;
    if (field.validity.valid && Number.isSafeInteger(field.valueAsNumber)) lightbox[id] = field.valueAsNumber;
    else {
      field.setAttribute("aria-invalid", "true");
      errors.push({ first: "First slice must be 0 to " + (slices - 1) + ".",
        step: "Step must be a positive integer.", count: "Choose 1 to 24 tiles." }[id]);
    }
  }
  const low = el("low"), high = el("high");
  const auto = !low.value && !high.value && low.validity.valid && high.validity.valid;
  const valid = auto || low.valueAsNumber < high.valueAsNumber;
  for (const field of [low, high]) {
    if (valid) field.removeAttribute("aria-invalid");
    else field.setAttribute("aria-invalid", "true");
  }
  if (!valid) errors.push("Enter both window limits, minimum below maximum, or select Auto.");
  el("display-error").textContent = errors.join(" ");
  try {
    viewer.setDisplay({
      layout, convention: el("convention").value,
      colorMap: el("palette").value, zoom: Number(el("magnification").value), cursor: el("crosshair").checked,
      ...(valid && { window: auto ? null : [low.valueAsNumber, high.valueAsNumber] }),
      ...(layout === "lightbox" && { lightbox })
    });
    status(hint);
    controls();
  } catch { status("Could not update the display. Try again or reset the view."); }
}
for (const id of ["convention", "palette", "magnification", "crosshair", "low", "high", "first", "count", "step"]) {
  el(id).onchange = display;
}
el("plane").onchange = () => { el("first").value = 0; display(); };
el("layout").onchange = () => {
  if (el("layout").value === "lightbox") {
    const step = Math.max(1, Math.floor(viewer.sliceCounts[2] / 12));
    el("first").value = Math.floor(step / 2);
    el("step").value = step;
    el("count").value = viewer.display.lightbox.count;
    el("plane").value = "axial";
  }
  display();
  if (viewer.volumeMode === "only") { el("volume").value = "alongside"; void volume(); }
};
el("volume").onchange = el("cut").onchange = volume;
el("cut-space").onchange = () => viewer.setVolume(el("volume").value, { cutawaySpace: el("cut-space").value });
el("auto").onclick = () => { el("low").value = el("high").value = ""; display(); };
el("jump").onsubmit = event => {
  event.preventDefault();
  if (!viewer.selection) return;
  const space = el("space").value;
  try {
    const parts = el("point").value.trim().split(/\s*,\s*|\s+/);
    const xyz = parts.map(Number);
    if (parts.length !== 3 || parts.includes("") || !xyz.every(space === "worldMM" ? Number.isFinite : Number.isSafeInteger)) {
      throw new RangeError();
    }
    viewer.setPosition({ space, xyz });
    status(hint);
  } catch {
    el("point").setAttribute("aria-invalid", "true");
    el("point-error").hidden = false;
    el("point-error").textContent = space === "worldMM" ? "Enter three RAS coordinates in mm inside this volume." :
      "Enter three zero-based voxel indices within this volume.";
  }
};
el("open").onclick = () => el("local").click();
el("local").onchange = event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (file) void open(file);
};
el("phantom").onclick = () => open();
el("reset").onclick = async () => {
  const ticket = generation;
  stopMaskRead();
  closeSignal();
  try {
    await viewer.reset();
    if (ticket !== generation) return;
    settings();
    await volume();
  } catch (error) { if (error.name !== "AbortError") status("Could not reset this image."); }
};
function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// This host has no trusted dataset catalogue. Identify the exact local file
// on demand, keeping only one block and 32 bytes per block in memory.
async function scanSource(file, signal) {
  if (!file) return { id: "brainbrowser-phantom", revision: "1" };
  const size = 1024 ** 2;
  const hashes = new Uint8Array(Math.ceil(file.size / size) * 32);
  for (let i = 0; i < file.size; i += size) {
    signal.throwIfAborted();
    const bytes = await file.slice(i, i + size).arrayBuffer();
    hashes.set(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), i / size * 32);
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", hashes));
  return { id: "local", revision: "blocks-v1." + Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") };
}

let scanFile, source, findingRead, restoredNote;
const note = el("finding-note");
const message = el("finding-status");
function findingBusy(busy) {
  el("finding-cancel").hidden = !busy;
  note.disabled = el("finding-save").disabled = el("finding-open").disabled = busy;
}
function cancelFinding() {
  findingRead?.abort();
  findingRead = undefined;
  findingBusy(false);
}
function resetFinding(file) {
  cancelFinding();
  restoredNote = undefined;
  scanFile = file;
  source = undefined;
  note.value = message.textContent = "";
  el("finding-panel").hidden = true;
  el("finding-toggle").setAttribute("aria-expanded", "false");
}
async function transferFinding(file) {
  viewer.pause();
  const settingsAtStart = viewer.display;
  findingRead = new AbortController();
  const { signal } = findingRead;
  findingBusy(true);
  message.textContent = "Checking scan…";
  try {
    let saved;
    if (file) {
      if (file.size > 32768) throw new RangeError();
      saved = parseFinding(JSON.parse(await file.text()));
      signal.throwIfAborted();
      if (!Array.from(el("magnification").options).some(o => Number(o.value) === saved.state.display.zoom)) {
        throw new RangeError();
      }
    }
    const ref = source ?? await scanSource(scanFile, signal);
    signal.throwIfAborted();
    source = ref;
    if (settingsAtStart !== viewer.display) throw new RangeError();
    if (saved) {
      const verified = await viewer.restoreFinding(ref, saved, { signal });
      signal.throwIfAborted();
      stopMaskRead();
      closeSignal();
      settings(viewer.display);
      el("volume").value = "off";
      el("cut").value = "";
      controls();
      note.value = restoredNote = verified.note;
      message.textContent = "Verified voxel and frame. Restored the base slices.";
    } else {
      const record = viewer.captureFinding(ref, note.value);
      download(new Blob([JSON.stringify(record)], { type: "application/json" }), "brainbrowser-finding.json");
      message.textContent = "Finding ready for download.";
    }
  } catch {
    if (!signal.aborted) message.textContent = file ?
      "Cannot verify this finding. Check the scan and JSON file." :
      "Cannot save this finding. Check the selected value and try again.";
  } finally {
    if (!signal.aborted) cancelFinding();
  }
}
el("finding-toggle").onclick = () => {
  const panel = el("finding-panel");
  panel.hidden = !panel.hidden;
  el("finding-toggle").setAttribute("aria-expanded", String(!panel.hidden));
  if (panel.hidden && findingRead) el("finding-cancel").click();
};
el("finding-cancel").onclick = () => {
  cancelFinding();
  message.textContent = "Cancelled.";
};
el("finding-save").onclick = () => transferFinding();
el("finding-open").onclick = () => el("finding-file").click();
el("finding-file").onchange = event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (file) void transferFinding(file);
};
viewer.on("selection", ({ origin }) => {
  if (origin === "restore" || origin === "overlay") return;
  if (note.value === restoredNote) note.value = "";
  restoredNote = undefined;
  if (findingRead) el("finding-cancel").click();
  else message.textContent = "";
});

el("snapshot").onclick = async () => {
  const ticket = generation;
  try {
    const { frame, frames, storedVoxel } = viewer.selection;
    const { layout, convention, colorMap } = viewer.display;
    const mode = viewer.volumeMode;
    // Invalid draft settings can leave the selector ahead of the rendered layout.
    const label = Array.from(el("layout").options).find(option => option.value === layout).textContent;
    const panel = mode === "only" ? "3D" : label +
      (mode === "alongside" ? " + 3D" : "") + " · " + convention;
    const cut = mode !== "off" && el("cut").value ? " · " + el("cut").value + " " +
      el("cut-space").selectedOptions[0].textContent.toLowerCase() : "";
    const range = layout === "lightbox" && mode !== "only" ? " · step " + viewer.display.lightbox.step : "";
    const maskLabel = mask && (mode !== "only" || mask.volume) ?
      " · Label " + (viewer.selection.overlay?.value ?? "—") : "";
    const blob = await viewer.exportPNG({
      panels: "visible", caption: [panel + range + cut + " · " + colorMap,
        "Frame " + (frame + 1) + " / " + frames + " · Stored voxel " + storedVoxel.join(", ") + maskLabel]
    });
    if (ticket !== generation) return;
    download(blob, "brainbrowser.png");
  } catch { if (ticket === generation) status("Cannot save the current view. Wait for the frame to load and try again."); }
};
el("time").oninput = async () => {
  try { await viewer.setFrame(el("time").valueAsNumber - 1); }
  catch (error) {
    if (error.name !== "AbortError" && viewer.selection) {
      el("time").value = viewer.selection.frame + 1;
      frameWarning("Could not load this frame.");
    }
  }
};
function play() {
  viewer.play(parseInt(el("speed").value, 10), el("every-frame").checked ? "every-frame" : "elapsed");
}
el("play").onclick = () => {
  if (viewer.playing) viewer.pause();
  else play();
};
el("speed").onchange = el("every-frame").onchange = () => { if (viewer.playing) play(); };
window.addEventListener("pagehide", event => {
  if (!event.persisted) { generation++; resetFinding(); stopMaskRead(); viewer.dispose(); }
});
await open();
