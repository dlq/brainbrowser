// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  capturePairedFinding, captureViewerState, createComparison, parsePairedFinding, verifyPairedFinding
} from "./vendor/geometry/index.mjs";
import { scan, segmentation, size } from "./phantom.mjs";
import { drawPanels, pick, position } from "./panels.mjs";
import { language } from "./viewer.mjs";

const byId = id => document.getElementById(id);
const candidate = byId("case"), mode = byId("mode"), tile = byId("tile"), boundaries = byId("boundaries");
const frame = byId("frame"), slice = byId("slice"), record = byId("record");
const status = byId("status"), restore = byId("restore"), play = byId("play");
const display = { layout: "axial", convention: "neurological", zoom: 1, window: [0, 1000] };
const legends = {
  "side-by-side": "Compare the same physical location on two different grids.",
  difference: "Orange marks increases in B and blue marks decreases.",
  checkerboard: "The right panel alternates square tiles from A and B.",
  flicker: "Switch the right panel manually or play one change per second."
};

function review(reference, labels, cases) {
  // Both views sample A’s 1 mm lattice. Only B uses the candidate registration.
  let cursor = [130, 96, 4], side = "b", timer;
  const current = () => cases.find(item => item.source.id === candidate.value);
  function view() {
    return { mode: mode.value, tileSize: Number(tile.value), boundaries: boundaries.checked, flickerSide: side };
  }
  function stop() {
    clearInterval(timer);
    timer = undefined;
    play.textContent = "Play flicker";
  }
  function draw() {
    const other = current();
    const registration = other.registration ?? "same-world";
    const t = frame.valueAsNumber;
    drawPanels({ a: reference, b: other }, { a: cursor, b: cursor }, { a: t, b: t }, labels,
      { ...view(), registration, zoom: 1, mirrored: false }, language);
    byId("swap").textContent = side === "a" ? "Show B" : "Show A";
  }
  function update() {
    stop();
    draw();
    const other = current();
    const selection = position(cursor);
    const pair = createComparison(reference.image, other.image, {
      registration: other.registration ?? "same-world", commonUnits: true
    });
    const t = frame.valueAsNumber;
    const { a, b, difference } = pair.probe({ from: "a", position: selection, frameA: t, frameB: t });
    byId("probe").value = "A at RAS (" + language.list(selection.xyz) + ") mm · A = " + language.number(a.value) +
      " · B = " + language.number(b.value) + " · B − A = " + language.number(difference);
    byId("tiles").hidden = mode.value !== "checkerboard";
    byId("blink").hidden = mode.value !== "flicker";
    byId("legend").textContent = legends[mode.value] +
      (boundaries.checked ? " Pink marks the reference segmentation." : "") +
      (other.registration ? " A known displacement field maps the shifted anatomy back onto A’s grid." : "");
    slice.value = cursor[2];
    for (const slider of [frame, slice]) {
      document.querySelector('output[for="' + slider.id + '"]').value = slider.value + " / " + slider.max;
    }
    status.textContent = "";
  }

  byId("reset").onclick = () => {
    candidate.selectedIndex = 0;
    mode.value = "difference";
    tile.value = "16";
    boundaries.checked = false;
    side = "b";
    frame.value = "0";
    cursor = [130, 96, 4];
    update();
  };
  candidate.onchange = mode.onchange = () => {
    side = "b";
    update();
  };
  tile.onchange = boundaries.onchange = frame.oninput = update;
  slice.oninput = () => {
    cursor[2] = slice.valueAsNumber;
    update();
  };
  function swap() {
    side = side === "a" ? "b" : "a";
    draw();
  }
  byId("swap").onclick = () => {
    stop();
    swap();
  };
  play.onclick = () => {
    if (timer) return stop();
    timer = setInterval(swap, 1000);
    play.textContent = "Pause flicker";
  };
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  for (const panel of document.querySelectorAll(".pick")) {
    panel.onclick = event => {
      cursor = event.detail ? pick(panel, event, cursor, display) : [96, 96, cursor[2]];
      update();
    };
    panel.onkeydown = event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[event.key];
      if (!delta) return;
      event.preventDefault();
      for (let i = 0; i < 2; i++) cursor[i] = Math.max(0, Math.min(size - 1, cursor[i] + delta[i]));
      update();
    };
  }

  function state(item) {
    return captureViewerState(item.image, {
      source: item.source, position: position(cursor, item.registration), frame: frame.valueAsNumber, display
    });
  }
  byId("save").onclick = () => {
    stop();
    const other = current();
    try {
      const finding = capturePairedFinding(reference.image, other.image, {
        from: "a", a: state(reference), b: state(other), commonUnits: true,
        registration: other.registration ?? "same-world", view: view(),
        ...(boundaries.checked ? { segmentation: labels.source } : {})
      });
      record.value = JSON.stringify(finding, null, 2);
      restore.disabled = false;
      status.textContent = "Both measurements saved in this tab. Move the crosshair, then reopen the finding.";
    } catch {
      status.textContent = "Could not save this pair. Reset the view and try again.";
    }
  };
  record.oninput = () => {
    restore.disabled = !record.value.trim();
    status.textContent = "";
  };
  restore.onclick = () => {
    try {
      if (new Blob([record.value]).size > 32768) throw Error();
      const parsed = parsePairedFinding(JSON.parse(record.value));
      // This demo always probes from A. Snapping a finer B anchor to A can change B's value.
      if (parsed.from !== "a") throw Error();
      const other = cases.find(item => item.source.id === parsed.b.state.source.id);
      if (!other) throw Error();
      const { a, b, view } = verifyPairedFinding(reference.image, other.image, {
        a: reference.source, b: other.source, registration: other.registration ?? "same-world",
        commonUnits: true, segmentation: labels.source
      }, parsed);
      // Validate the display and shared frame before changing either panel.
      for (const { state } of [a, b]) {
        const settings = state.display;
        if (settings.layout !== display.layout || settings.zoom !== 1 || settings.convention !== display.convention ||
            settings.window?.[0] !== 0 || settings.window[1] !== 1000) throw Error();
      }
      if (a.state.frame !== b.state.frame || ![8, 16, 32].includes(view.tileSize)) throw Error();
      candidate.value = other.source.id;
      cursor = [...a.state.storedVoxel];
      frame.value = a.state.frame;
      tile.value = view.tileSize;
      mode.value = view.mode;
      boundaries.checked = view.boundaries;
      side = view.flickerSide;
      update();
      status.textContent = "Verified and reopened both measurements.";
    } catch {
      status.textContent = "Could not verify this finding. Use the original JSON from this example or save a new pair.";
    }
  };
  document.querySelector("fieldset").disabled = false;
  byId("reset").click();
}

try {
  review(await scan("phantom-a"), await segmentation(), await Promise.all(Array.from(candidate.options, option => scan(option.value))));
} catch {
  document.querySelector("fieldset").disabled = true;
  status.textContent = "Could not prepare the synthetic scans. Reload this page to try again.";
}
