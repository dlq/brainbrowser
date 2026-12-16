// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  diffusionTable, inspectContrasts, inspectFrame, measureVoxel, rotateDiffusion, temporalEnvelope
} from "./geometry/index.mjs";

// The host supplies acquisition timing, task events and gradient coordinates.
const times = [0, 1, 2, 3, 4];
const indices = times.map((_, i) => i);
const gradients = diffusionTable(5, [
  { frame: 2, bValue: 1000, gradient: [0, 1, 0] },
  { frame: 0, bValue: 0, gradient: [0, 0, 0] },
  { frame: 1, bValue: 1000, gradient: [1, 0, 0] },
  { frame: 3, bValue: 1000, gradient: [0, 0, 1] },
  { frame: 4, bValue: 2000, gradient: [-1, 0, 0] }
], "scanner");
const rotated = rotateDiffusion(gradients, [[0, -1, 0], [1, 0, 0], [0, 0, 1]], "reference");

// Separate test trace with opposite single-frame excursions in the same bin.
function mountLongSeries(container) {
  const signal = Float32Array.from({ length: 8193 }, (_, i) => 8 + 3 * Math.sin(i / 73));
  signal[4099] = 77;
  signal[4101] = -21;
  const series = {
    signal, times: Float64Array.from(signal, (_, i) => .75 * i),
    events: [{ label: "cue", onset: 3074.5, duration: 0 }]
  };
  const bins = temporalEnvelope(signal, 128);
  const ctx = container.querySelector("canvas").getContext("2d");
  const level = value => 87 - value;
  function show(sample) {
    ctx.fillStyle = "#0e1120";
    ctx.fillRect(0, 0, 512, 120);
    ctx.fillStyle = "#84ffc4";
    bins.forEach(({ min, max }, i) => {
      ctx.fillRect(4 * i, level(max.value), 4, Math.max(1, max.value - min.value));
    });
    if (!sample) return;
    const point = inspectFrame(series, sample.frame);
    const i = bins.findIndex(bin => sample.frame < bin.end);
    ctx.fillStyle = "#ff9e3a";
    ctx.beginPath();
    ctx.arc(4 * i + 2, level(point.value), 6, 0, 2 * Math.PI);
    ctx.fill();
    container.querySelector("output").textContent = "Frame " + point.frame + " · " + point.time +
      " s · value " + point.value + (point.events.length ? " · " + point.events[0].label : "");
  }
  show();
  container.querySelector("#spike").onclick = () => show(bins.reduce((a, b) => a.max.value > b.max.value ? a : b).max);
  container.querySelector("#dip").onclick = () => show(bins.reduce((a, b) => a.min.value < b.min.value ? a : b).min);
}

export function mountInspection(section, reference, cases, selectFrame) {
  const get = id => section.querySelector("#" + id);
  mountLongSeries(get("long-series"));
  const buttons = indices.map(frame => {
    const button = document.createElement("button");
    const name = document.createElement("small"), bar = document.createElement("i");
    name.textContent = "t " + frame;
    bar.append(document.createElement("span"));
    button.append(bar, document.createElement("b"), name);
    button.onclick = () => selectFrame(frame);
    get("trace").append(button);
    return button;
  });
  let currentFrame = 0;
  function direction() {
    const row = (get("rotate").checked ? rotated : gradients)[currentFrame];
    get("gradient").textContent = "b = " + row.bValue + " s/mm² · " + row.space + " (" + row.gradient.join(", ") + ")";
  }
  get("rotate").onchange = direction;

  return function update(scan, side, position, frame, referencePoint, linked) {
    const { samples } = measureVoxel(scan.image, position, indices);
    const signal = samples.map(s => s.value);
    const selected = inspectFrame({
      times, signal, endTime: 5, motion: [.1, .2, 1.5, .3, .1],
      confounds: { drift: [0, .1, .2, .3, .4] },
      events: [{ label: "cue", onset: 2.25, duration: .5 }]
    }, frame);
    get("signal-location").textContent = side.toUpperCase() + " · (" + position.xyz.join(", ") + ") mm";
    const peak = temporalEnvelope(signal, 1)[0].max;
    buttons.forEach((button, t) => {
      button.setAttribute("aria-pressed", String(t === frame));
      button.querySelector("b").textContent = signal[t] ?? "—";
      button.querySelector("span").style.height = peak?.value ? 100 * signal[t] / peak.value + "%" : "0%";
    });
    get("timing").textContent = selected.time + " s · motion " + selected.motion + " mm · drift " +
      selected.confounds.drift + (selected.events.length ? " · " + selected.events[0].label : "");
    currentFrame = frame;
    direction();

    const entries = [reference, ...cases].map(({ image, source, registration }, index) => ({
      id: source.id, label: ["Reference", "Intensity change", "Shifted 6 mm", "Nonlinear shift"][index],
      volume: image, frame, registration: linked ? registration ?? "same-world" : "same-world",
      parameters: [{ name: "TE", value: index === 0 ? 12 : 24, unit: "ms" }]
    }));
    const rows = inspectContrasts(reference.image, referencePoint, entries);
    get("contrasts").replaceChildren(...rows.map(row => {
      const line = document.createElement("p");
      const value = document.createElement("strong");
      const [parameter] = row.parameters;
      value.textContent = row.value ?? row.reason;
      line.append(row.label + " · " + parameter.name + " " + parameter.value + " " + parameter.unit, value);
      return line;
    }));
  };
}
