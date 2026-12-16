// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  captureFinding, captureViewerState, createComparison, parseFinding, verifyFinding
} from "./geometry/index.mjs";
import { scan, size } from "./phantom.mjs";

const byId = id => document.getElementById(id);
const link = byId("link"), frame = byId("frame"), slice = byId("slice");
const convention = byId("convention"), note = byId("note");
const sides = ["a", "b"];
const scans = { a: await scan(false), b: await scan(true) };
const pair = createComparison(scans.a.image, scans.b.image, {
  registration: "same-world", commonUnits: true
});
const cursor = { a: [130, 96, 4], b: [130, 96, 4] }; // RAS-oriented voxel indices
const frames = { a: 0, b: 0 };
let active = "a";
let difference = false;
let saved;

function message(text, error = false) {
  byId("status").textContent = text;
  byId("status").classList.toggle("error", error);
}

function flip(x) {
  return convention.value === "radiological" ? size - 1 - x : x;
}

// Only these two phantoms have identical physical sampling after the classic
// slice method applies the column reflection. Arbitrary grids need reslicing.
function paint(side, pixels, reference) {
  const canvas = byId(side).querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const rgb = image.data;
  for (let i = 0; i < pixels.length; i++) {
    const offset = i * 4;
    if (!pixels[i]) continue;
    const luminance = pixels[i] * 0.255;
    const delta = pixels[i] - reference[i];
    const changed = side === "b" && difference && delta !== 0;
    rgb[offset] = changed ? (delta > 0 ? 255 : 75) : luminance;
    rgb[offset + 1] = changed ? (delta > 0 ? 158 : 179) : luminance;
    rgb[offset + 2] = changed ? (delta > 0 ? 58 : 255) : luminance + 4;
    rgb[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  canvas.style.transform = convention.value === "radiological" ? "scaleX(-1)" : "";
}

function draw() {
  if (link.checked) frames.a = frames.b = frames[active];
  const position = { space: "rasVoxel", xyz: cursor[active] };
  const probe = link.checked ? pair.probe({ from: active, position, frameA: frames.a, frameB: frames.b }) : null;
  if (probe?.linked) {
    const other = active === "a" ? "b" : "a";
    cursor[other] = [...probe[other].location.rasVoxel];
  }
  if (!probe?.linked) difference = false;
  byId("difference").disabled = !probe?.linked;
  byId("difference").setAttribute("aria-pressed", String(difference));
  byId("side").setAttribute("aria-pressed", String(!difference));
  const reference = scans.a.volume.slice("zspace", cursor.a[2], frames.a).data;
  for (const side of sides) {
    const t = frames[side];
    const { image, volume } = scans[side];
    const panel = byId(side);
    const [x, y, z] = cursor[side];
    const location = image.locate({ space: "rasVoxel", xyz: cursor[side] });
    const [i, j, k] = location.nearestStoredVoxel;
    volume.setVoxelCoords(k, j, i);
    volume.current_time = t;
    const pixels = volume.slice("zspace").data;
    paint(side, pixels, reference);
    panel.querySelector(".vertical").style.left = (flip(x) + 0.5) * 100 / size + "%";
    panel.querySelector(".horizontal").style.top = (size - 0.5 - y) * 100 / size + "%";
    panel.querySelector(".left").textContent = flip(0) === 0 ? "L" : "R";
    panel.querySelector(".right").textContent = flip(0) === 0 ? "R" : "L";
    panel.querySelector(".meta").textContent = "z = " + z + " / " + slice.max + "\nt = " + t + " / " + frame.max + "\nΔ = 1 mm";
    const [value, voxel] = panel.querySelector(".reading").children;
    value.textContent = side.toUpperCase() + " = " + volume.getIntensityValue();
    voxel.textContent = "i, j, k = (" + [i, j, k].join(", ") + ")";
    if (side === active) byId("world").textContent = "(" + location.worldMM.join(", ") + ")";
  }
  slice.value = cursor[active][2];
  frame.value = frames[active];
  for (const control of [slice, frame]) {
    control.style.setProperty("--progress", 100 * control.value / control.max + "%");
    document.querySelector('output[for="' + control.id + '"]').value =
      (control === slice ? "z" : "t") + " = " + control.value + " / " + control.max;
  }
  byId("time").textContent = frames[active];
  byId("source").textContent = active.toUpperCase() + (probe?.linked ? " (linked)" : " (independent)");
  byId("delta").textContent = probe?.difference ?? "Unavailable";
  message(difference ? "Candidate changes relative to A appear in orange for increases and blue for decreases." : "");
}

function remember(finding) {
  saved = finding;
  byId("export").disabled = false;
  byId("restore").hidden = false;
}

function reopen(input) {
  const parsed = parseFinding(input);
  const side = sides.find(key => scans[key].source.id === parsed.state.source.id);
  if (!side) throw new Error("Unknown source for this example");
  const { image, source } = scans[side];
  const finding = verifyFinding(image, source, parsed);
  const { display, storedVoxel } = finding.state;
  if (display.layout !== "axial" || display.zoom !== 1 || display.window?.[0] !== 0 || display.window[1] !== 1000) {
    throw new Error("This example supports axial views at the original zoom and intensity window");
  }
  // No UI changes before source, geometry, measurement and capabilities pass.
  active = side;
  cursor[side] = [...image.locate({ space: "storedVoxel", xyz: storedVoxel }).rasVoxel];
  convention.value = display.convention;
  frames[side] = finding.state.frame;
  note.value = finding.note;
  difference = false;
  remember(finding);
  draw();
  message("Verified and reopened the saved measurement.");
}

byId("save").onclick = () => {
  try {
    const { image, source } = scans[active];
    const state = captureViewerState(image, {
      source, position: { space: "rasVoxel", xyz: cursor[active] }, frame: Number(frame.value),
      display: { layout: "axial", convention: convention.value, window: [0, 1000] }
    });
    remember(captureFinding(image, source, state, note.value));
    message("Saved in this tab. Export includes the saved note.");
  } catch (error) { message(error.message, true); }
};
byId("restore").onclick = () => {
  try { reopen(saved); } catch (error) { message(error.message, true); }
};
byId("export").onclick = () => {
  const blob = new Blob([JSON.stringify(saved, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "brainbrowser-finding.json";
  a.click();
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
for (const side of sides) {
  const button = byId(side).querySelector(".pick");
  button.onclick = event => {
    active = side;
    if (event.detail) {
      const box = button.getBoundingClientRect();
      const index = ratio => Math.min(size - 1, Math.max(0, Math.floor(size * ratio)));
      cursor[side][0] = flip(index((event.clientX - box.left) / box.width));
      cursor[side][1] = size - 1 - index((event.clientY - box.top) / box.height);
    }
    draw();
  };
  button.onkeydown = event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (!["arrowleft", "arrowright", "arrowup", "arrowdown", "l", "c"].includes(key)) return;
    event.preventDefault();
    active = side;
    if (key === "l") link.checked = !link.checked;
    else if (key === "c") difference = link.checked && !difference;
    else {
      const horizontal = key === "arrowleft" || key === "arrowright";
      const step = key === "arrowleft" || key === "arrowdown" ? -1 : 1;
      if (event.shiftKey) {
        if (horizontal) cursor[side][2] = Math.min(+slice.max, Math.max(0, cursor[side][2] + step));
        else frames[side] = Math.min(+frame.max, Math.max(0, frames[side] + step));
      } else {
        const axis = horizontal ? 0 : 1;
        const delta = horizontal && flip(0) !== 0 ? -step : step;
        cursor[side][axis] = Math.min(size - 1, Math.max(0, cursor[side][axis] + delta));
      }
    }
    draw();
  };
}
byId("side").onclick = () => { difference = false; draw(); };
byId("difference").onclick = () => { difference = true; draw(); };
link.onchange = convention.onchange = draw;
frame.oninput = () => { frames[active] = Number(frame.value); draw(); };
slice.oninput = () => { cursor[active][2] = Number(slice.value); draw(); };
draw();
