// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer, defaultSliceDisplay } from "./viewer/index.mjs";
import { faceOctant } from "./viewer/volume3d.mjs";

const el = id => document.getElementById(id);
const viewer = createViewer(el("mount"));
const hint = el("hint").textContent;
const status = text => { el("hint").textContent = text; };
let generation = 0;
const octants = new Map();
let probe;
for (const x of [1, -1]) for (const y of [-1, 1]) for (const z of [1, -1]) {
  const label = (x > 0 ? "R" : "L") + (y > 0 ? "A" : "P") + (z > 0 ? "S" : "I");
  octants.set(label, [x, y, z]);
  el("cut").add(new Option(label, label));
}

// An asymmetric analytic shell, two cavities and a moving high-intensity sphere.
function sampleVolume() {
  return new Uint8Array(window.niftiFixture([80, 96, 72], [1, 1, 1], 12,
    [[1, 0, 0, -40], [0, 1, 0, -48], [0, 0, 1, -36]], (i, j, k, t) => {
      const x = i - 40, y = j - 48, z = k - 36;
      const r = (x / 35) ** 2 + (y / 43) ** 2 + (z / 31) ** 2;
      if (r > 1) return 0;
      if (r > 0.92) return 30;
      if (r > 0.86) return 178;
      if (r > 0.81) return 22;
      const wave = Math.sin((x + y) / 3) * Math.cos((z - y) / 4) * Math.sin((x + z) / 4);
      if (r + 0.2 * wave > 0.6) return 95 + wave * 32;
      if ((x - 16) ** 2 + (y + 12 - 2 * t) ** 2 + z ** 2 < 28) return 240;
      if (((Math.abs(x) - 7) / 4) ** 2 + (y / 14) ** 2 + (z / 5) ** 2 < 1) return 18;
      return 136 + 10 * wave + t;
    }));
}

function playbackButton() {
  el("play").textContent = viewer.playing ? "Pause" : "Play";
}
function controls() {
  const ready = !!viewer.selection;
  for (const id of ["space", "point", "go", "reset", "layout", "volume"]) el(id).disabled = !ready;
  el("cut").disabled = !ready || el("volume").value === "off";
  el("cut-space").disabled = el("cut").disabled || !el("cut").value;
  el("snapshot").disabled = !ready || viewer.selection.provisional;
  el("tiles").hidden = el("layout").value !== "lightbox";
  for (const id of ["time", "play", "speed", "trace"]) el(id).disabled = !(viewer.selection?.frames > 1);
  if (!ready) {
    el("time").max = 1;
    el("time").removeAttribute("aria-valuetext");
    el("time").style.setProperty("--progress", "0%");
  }
  playbackButton();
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
  if (origin !== "frame") showCoordinates(selection);
  el("scalar").textContent = "Value " + (value === null ? "—" : Number(value.toPrecision(6)));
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
  if (!el("signal-panel").hidden && origin !== "frame") void showSignal();
  if (frame === frames - 1) el("play").textContent = "Play";
});
viewer.on("error", ({ stage }) => {
  if (stage === "volume") {
    el("volume").value = "off";
    status("3D is unavailable for this image or browser. The slices are still interactive.");
  } else if (stage === "playback") status("Playback stopped. The requested frame was unavailable.");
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
function settings() {
  el("layout").value = "three";
  el("convention").value = "neurological";
  el("palette").value = "gray";
  el("magnification").value = "1";
  el("crosshair").checked = true;
  el("low").value = el("high").value = "";
  el("cut").value = "RPS";
  el("cut-space").value = "worldMM";
  el("volume").value = "alongside";
  el("plane").value = "axial";
  el("first").value = 0;
  el("step").value = 1;
  el("count").value = 12;
  status(hint);
}
async function open(file) {
  const ticket = ++generation;
  closeSignal();
  clearPointError();
  settings();
  el("phantom").hidden = !file;
  const mgh = file && /\.mg[hz]$/i.test(file.name);
  el("dataset").textContent = mgh ? "Local MGH" : file ? "Local NIfTI" : "Synthetic NIfTI";
  el("point").value = el("world").textContent = el("scalar").textContent = el("frame-number").textContent = "";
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
    el("point").value = el("world").textContent = el("scalar").textContent = el("frame-number").textContent = "";
    status("Cannot load this file. Choose a supported scalar NIfTI, MGH or MGZ within the size limit.");
    controls();
  }
}

function display() {
  if (!viewer.selection) return;
  const plane = el("plane").value;
  const slices = viewer.sliceCounts[{ axial: 2, coronal: 1, sagittal: 0 }[plane]];
  el("first").max = slices - 1;
  const number = id => el(id).valueAsNumber;
  try {
    viewer.setDisplay({
      layout: el("layout").value, convention: el("convention").value,
      colorMap: el("palette").value, zoom: Number(el("magnification").value), cursor: el("crosshair").checked,
      window: !el("low").value && !el("high").value ? null : [number("low"), number("high")],
      lightbox: { plane, first: number("first"), count: number("count"), step: number("step") }
    });
    status(hint);
    controls();
  } catch { status("Check the window and slice range. The minimum must be below the maximum."); }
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
  closeSignal();
  try {
    await viewer.reset();
    if (ticket !== generation) return;
    settings();
    await volume();
  } catch (error) { if (error.name !== "AbortError") status("Could not reset this image."); }
};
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
    const blob = await viewer.exportPNG({
      panels: "visible", caption: [panel + range + cut + " · " + colorMap,
        "Frame " + (frame + 1) + " / " + frames + " · Stored voxel " + storedVoxel.join(", ")]
    });
    if (ticket !== generation) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "brainbrowser.png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch { if (ticket === generation) status("Cannot save the current view. Wait for the frame to load and try again."); }
};
el("time").oninput = async () => {
  try { await viewer.setFrame(el("time").valueAsNumber - 1); }
  catch (error) {
    if (error.name !== "AbortError") {
      if (viewer.selection) el("time").value = viewer.selection.frame + 1;
      status("Could not load this frame.");
    }
  }
  playbackButton();
};
function play() { viewer.play(parseInt(el("speed").value, 10)); }
el("play").onclick = () => {
  if (viewer.playing) viewer.pause();
  else play();
  playbackButton();
};
el("speed").onchange = () => { if (viewer.playing) play(); };
document.addEventListener("visibilitychange", playbackButton);
window.addEventListener("pagehide", event => {
  if (!event.persisted) { generation++; viewer.dispose(); }
  playbackButton();
});
await open();
