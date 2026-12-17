// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  captureFinding, capturePairedFinding, captureViewerState, createComparison,
  parseFinding, parsePairedFinding, verifyFinding, verifyPairedFinding
} from "./geometry/index.mjs";
import { scan, segmentation, size } from "./phantom.mjs";
import { cursorAt, drawPanels, pick, position } from "./panels.mjs";
import { mountRemote } from "./remote.mjs";
import { mountSurface } from "./surface.mjs";
import { mountInspection } from "./inspection.mjs";

const byId = id => document.getElementById(id);
const link = byId("link"), frame = byId("frame"), slice = byId("slice");
const convention = byId("convention"), zoom = byId("zoom"), note = byId("note");
const candidate = byId("case"), boundaries = byId("boundaries"), tile = byId("tile");
const modes = [...document.querySelectorAll("[data-mode]")];
const sides = ["a", "b"];
const [reference, labels, ...cases] = await Promise.all([
  scan("phantom-a"), segmentation(), ...Array.from(candidate.options, o => scan(o.value))
]);
const scans = { a: reference, b: cases[0] };
function registrationFor(scan) {
  return scan.registration ?? "same-world";
}

function nativeSelection(side) {
  return position(cursor[side], link.checked ? registrationFor(scans[side]) : "same-world");
}
const commonUnits = true;
const cursor = { a: [130, 96, 4], b: [130, 96, 4] };
const frames = { a: 0, b: 0 };
let active = "a", mode = "side-by-side", flickerSide = "b";
let timer, saved;
mountRemote(byId("remote"));
const updateInspection = mountInspection(byId("signal"), reference, cases, t => {
  frames[active] = t;
  draw();
});
const saveSurface = byId("save-surface");
const surface = mountSurface(byId("surface-plot"), saveSurface, reference, world => {
  active = "a";
  cursor.a = cursorAt(world);
  draw();
});

function message(text, error = false) {
  byId("status").textContent = text;
  byId("status").classList.toggle("error", error);
}

function display() {
  return {
    zoom: Number(zoom.value), mirrored: convention.value === "radiological",
    registration: link.checked ? registrationFor(scans.b) : "same-world"
  };
}

function view() {
  return { mode, flickerSide, tileSize: Number(tile.value), boundaries: boundaries.checked };
}

function stop() {
  clearInterval(timer);
  timer = undefined;
  byId("play").textContent = "Play · 1 s";
}

function swap() {
  flickerSide = flickerSide === "a" ? "b" : "a";
  byId("swap").textContent = flickerSide === "a" ? "Show B" : "Show A";
  drawPanels(scans, cursor, frames, labels, { ...display(), ...view() });
}

function draw() {
  if (link.checked) frames.a = frames.b = frames[active];
  const pair = createComparison(scans.a.image, scans.b.image, { registration: registrationFor(scans.b), commonUnits });
  const selection = nativeSelection(active);
  const probe = link.checked ? pair.probe({
    from: active, position: selection, frameA: frames.a, frameB: frames.b
  }) : null;
  if (probe?.linked) {
    const other = active === "a" ? "b" : "a";
    // Linked displays share A's plane. B's intensity and saved coordinates
    // come from its own native grid via the same pullback as its pixels.
    cursor[other] = cursorAt(probe.a.location.worldMM);
  } else {
    mode = "side-by-side";
    boundaries.checked = false;
  }
  if (mode !== "flicker") stop();
  for (const button of modes) {
    button.disabled = button.id !== "side" && !probe?.linked;
    button.setAttribute("aria-pressed", String(mode === button.dataset.mode));
  }
  byId("tiles").hidden = mode !== "checkerboard";
  byId("blink").hidden = mode !== "flicker";
  byId("swap").textContent = flickerSide === "a" ? "Show B" : "Show A";
  boundaries.disabled = !probe?.linked;
  byId("legend").textContent = {
    "side-by-side": probe?.linked ? "A stays fixed when you change candidates." : "Each scan moves independently.",
    difference: "Orange shows increases in B. Blue shows decreases.",
    checkerboard: "The right panel alternates tiles from A and B.",
    flicker: "Switch the right panel manually or once per second."
  }[mode] + (boundaries.checked ? " Pink outlines the reference labels." : "");
  if (scans.b.registration) {
    byId("legend").textContent += link.checked ? " B is resliced into A. Unlink to see the original shift." :
      " B shows its native geometry.";
  }
  byId("save").textContent = probe?.linked ? "Save paired finding" : "Save finding";
  drawPanels(scans, cursor, frames, labels, { ...display(), ...view() });
  slice.value = cursor[active][2];
  frame.value = frames[active];
  for (const control of [slice, frame]) {
    control.style.setProperty("--progress", 100 * control.value / control.max + "%");
    document.querySelector('output[for="' + control.id + '"]').value =
      (control === slice ? "z" : "t") + " = " + control.value + " / " + control.max;
  }
  byId("world").textContent = "(" + selection.xyz.join(", ") + ")";
  byId("time").textContent = frames[active];
  byId("source").textContent = active.toUpperCase() + (probe?.linked ? " (linked)" : " (independent)");
  byId("delta").textContent = probe?.difference ?? "Unavailable";
  surface.update(position(cursor.a), frames.a);
  updateInspection(scans[active], active, selection, frames[active], position(cursor[active]), link.checked);
  message("");
}

function remember(finding) {
  saved = finding;
  const info = byId("surface-status");
  info.replaceChildren();
  if (finding.kind === "brainbrowser.surface-finding") {
    const go = document.createElement("a");
    go.href = "#export";
    go.textContent = "Go to export";
    info.append("Saved vertex " + finding.vertex + " and A at frame " + finding.volume.state.frame + ". ", go);
  }
  byId("include-note").checked = false;
  byId("export").disabled = false;
  byId("restore").hidden = false;
}

function state(side) {
  return captureViewerState(scans[side].image, {
    source: scans[side].source, position: nativeSelection(side), frame: frames[side],
    display: { layout: "axial", convention: convention.value, window: [0, 1000], zoom: Number(zoom.value) }
  });
}

function supported({ display, worldMM }) {
  if (display.layout !== "axial" || ![1, 2, 4].includes(display.zoom) ||
      display.window?.[0] !== 0 || display.window[1] !== 1000 || !worldMM?.every(Number.isInteger)) {
    throw new Error("This example requires axial views on the reference grid with the original intensity window.");
  }
}

function caseFor(id) {
  const item = cases.find(c => c.source.id === id);
  if (!item) throw new Error("Unknown candidate for this example");
  return item;
}

function reopen(input) {
  let finding, side, target = scans.b, selected;
  const paired = input?.kind === "brainbrowser.paired-finding";
  const onSurface = input?.kind === "brainbrowser.surface-finding";
  if (onSurface) {
    finding = surface.verify(input);
    selected = finding.volume.state;
    side = "a";
    supported(selected);
  } else if (paired) {
    const parsed = parsePairedFinding(input);
    target = caseFor(parsed.b.state.source.id);
    finding = verifyPairedFinding(reference.image, target.image, {
      a: reference.source, b: target.source, registration: registrationFor(target), commonUnits,
      ...(parsed.view.boundaries ? { segmentation: labels.source } : {})
    }, parsed);
    const { a, b, view } = finding;
    supported(a.state);
    supported(b.state);
    if (a.state.frame !== b.state.frame || a.state.display.zoom !== b.state.display.zoom ||
        a.state.display.convention !== b.state.display.convention || ![8, 16, 32].includes(view.tileSize)) {
      throw new Error("Linked display settings differ from this example.");
    }
    side = finding.from;
    selected = finding[side].state;
  } else {
    const parsed = parseFinding(input);
    side = parsed.state.source.id === reference.source.id ? "a" : "b";
    if (side === "b") target = caseFor(parsed.state.source.id);
    const { image, source } = side === "a" ? reference : target;
    finding = verifyFinding(image, source, parsed);
    selected = finding.state;
    supported(selected);
  }

  const restored = cursorAt(paired ? finding.a.state.worldMM : selected.worldMM);
  if (restored.slice(0, 2).some(index => index < 0 || index >= size)) {
    throw new Error("Point is outside this example's display grid.");
  }
  // Both sources, measurements, overlay and host capabilities passed.
  stop();
  active = side;
  scans.b = target;
  candidate.value = target.source.id;
  link.checked = paired;
  mode = finding.view?.mode ?? "side-by-side";
  flickerSide = finding.view?.flickerSide ?? "b";
  tile.value = finding.view?.tileSize ?? 16;
  boundaries.checked = finding.view?.boundaries ?? false;
  cursor[side] = restored;
  frames[side] = selected.frame;
  convention.value = selected.display.convention;
  zoom.value = selected.display.zoom;
  surface.restore(onSurface ? finding : null);
  note.value = finding.note;
  remember(finding);
  draw();
  message(onSurface ? "Verified and reopened the surface finding." :
    paired ? "Verified and reopened both measurements." : "Verified and reopened the saved measurement.");
}

saveSurface.onclick = () => {
  try {
    remember(surface.capture(state("a").display, note.value));
    message("Saved the surface and reference A. Export omits the note unless selected.");
  } catch (error) { message(error.message, true); }
};
byId("save").onclick = () => {
  try {
    if (link.checked) {
      remember(capturePairedFinding(reference.image, scans.b.image, {
        a: state("a"), b: state("b"), from: active, registration: registrationFor(scans.b), commonUnits, view: view(),
        ...(boundaries.checked ? { segmentation: labels.source } : {}), note: note.value
      }));
    } else {
      remember(captureFinding(scans[active].image, scans[active].source, state(active), note.value));
    }
    message("Saved in this tab. Export omits the note unless selected.");
  } catch (error) { message(error.message, true); }
};
byId("restore").onclick = () => {
  try { reopen(saved); } catch (error) { message(error.message, true); }
};
byId("export").onclick = () => {
  const record = byId("include-note").checked ? saved : { ...saved, note: "" };
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "brainbrowser-finding.json";
  a.click();
  byId("include-note").checked = false;
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
byId("open").onclick = () => byId("file").click();
byId("file").onchange = async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 32768) throw new Error("Finding exceeds 32 KiB");
    reopen(JSON.parse(await file.text()));
  } catch (error) {
    message(error instanceof SyntaxError ? "Invalid finding JSON" : error.message, true);
  }
};

function changeCase() {
  stop();
  scans.b = caseFor(candidate.value);
  active = "a";
  flickerSide = "b";
  cursor.b = [...cursor.a];
  frames.b = frames.a;
  note.value = "";
  byId("include-note").checked = false;
  draw();
}

for (const side of sides) {
  const button = byId(side).querySelector(".pick");
  button.onclick = event => {
    active = side;
    if (event.detail) cursor[side] = pick(button, event, cursor[side], display());
    draw();
  };
  button.onkeydown = event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (!["arrowleft", "arrowright", "arrowup", "arrowdown", "l", "c", "[", "]"].includes(key)) return;
    event.preventDefault();
    if (key === "[" || key === "]") {
      candidate.selectedIndex = (candidate.selectedIndex + cases.length + (key === "]" ? 1 : -1)) % cases.length;
      return changeCase();
    }
    active = side;
    if (key === "l") link.checked = !link.checked;
    else if (key === "c") {
      if (link.checked) mode = modes[(modes.findIndex(m => m.dataset.mode === mode) + 1) % modes.length].dataset.mode;
    } else {
      const horizontal = key === "arrowleft" || key === "arrowright";
      const step = key === "arrowleft" || key === "arrowdown" ? -1 : 1;
      if (event.shiftKey) {
        if (horizontal) cursor[side][2] = Math.min(+slice.max, Math.max(0, cursor[side][2] + step));
        else frames[side] = Math.min(+frame.max, Math.max(0, frames[side] + step));
      } else {
        const axis = horizontal ? 0 : 1;
        const delta = horizontal && display().mirrored ? -step : step;
        cursor[side][axis] = Math.min(size - 1, Math.max(0, cursor[side][axis] + delta));
      }
    }
    draw();
  };
}
for (const button of modes) button.onclick = () => { mode = button.dataset.mode; draw(); };
byId("swap").onclick = () => { stop(); swap(); };
byId("play").onclick = () => {
  if (timer !== undefined) return stop();
  if (mode !== "flicker" || document.hidden) return;
  timer = setInterval(swap, 1000);
  byId("play").textContent = "Pause";
};
document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
window.addEventListener("pagehide", stop);
candidate.onchange = changeCase;
link.onchange = convention.onchange = zoom.onchange = boundaries.onchange = tile.onchange = draw;
frame.oninput = () => { frames[active] = Number(frame.value); draw(); };
slice.oninput = () => { cursor[active][2] = Number(slice.value); draw(); };
draw();
