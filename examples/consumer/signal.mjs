// SPDX-License-Identifier: AGPL-3.0-or-later
// This demo uses the complete eight-frame excerpt. It never modifies the source.
const threshold = 5;
const limit = 12;

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function changeLayer(raw, source) {
  const [nx, ny, nz] = raw.dimensions;
  // Only compute a mean when a slice visits a voxel. The two grids are identical.
  const means = new Float64Array(nx * ny * nz).fill(NaN);
  function sample(point, frame) {
    const [x, y, z] = point.xyz;
    const i = x + nx * (y + ny * z);
    if (Number.isNaN(means[i])) {
      const series = Array.from({ length: raw.frames }, (_, t) => raw.sample(point, t));
      if (!series.every(Number.isFinite)) return null;
      means[i] = mean(series);
    }
    const value = raw.sample(point, frame);
    if (!Number.isFinite(value)) return null;
    const delta = value - means[i];
    return Math.abs(delta) >= threshold ? delta : null;
  }
  return {
    image: { ...raw, sample },
    source: { id: source.id + "-change", revision: source.revision },
    registration: "same-world", frame: "linked", opacity: 0.9,
    style: { kind: "scalar", interpolation: "nearest", window: [-limit, limit], colorMap: "viridis" }
  };
}

export async function showSignal({ viewer, scan, anchor, status, signal, seek }) {
  const { frames } = viewer.selection;
  const layer = changeLayer(viewer.image, scan.source);
  const speed = scan.fps * viewer.timing.stepSeconds;
  const playback = document.querySelector("#play") ? " Playback at " + speed + "× speed." : "";
  const panel = document.createElement("div");
  panel.className = "signal-panel";
  panel.innerHTML = `
    <div class="signal-key">
      <label><input type="checkbox" checked> Show change</label>
      <span class="signal-scale"><span>−${limit}</span><i></i>−${threshold} &nbsp; +${threshold}<i></i>+${limit}</span>
      <span class="signal-stats"></span>
    </div>
    <svg class="signal-plot" role="img" viewBox="0 0 600 100" preserveAspectRatio="none">
      <line y2="100" stroke="#ffffff" stroke-width="2"></line>
      <polyline fill="none" stroke="#83cbff" stroke-width="3" vector-effect="non-scaling-stroke"></polyline>
      <circle r="6" fill="white" stroke="#1038cb" stroke-width="2" visibility="hidden"></circle>
    </svg>
    <div class="signal-caption">Colours mark changes of ${threshold} units or more from the ${frames}-frame mean. The line shows the original signal.${playback}</div>`;
  anchor.after(panel);
  const toggle = panel.querySelector("input");
  const legend = panel.querySelector(".signal-scale");
  const stats = panel.querySelector(".signal-stats");
  const plot = panel.querySelector("svg");
  const trace = plot.querySelector("polyline");
  const cursor = plot.querySelector("line");
  const dot = plot.querySelector("circle");
  signal.addEventListener("abort", () => panel.remove(), { once: true });

  function apply() {
    try {
      viewer.setOverlay(toggle.checked ? layer : null);
    } catch {
      toggle.checked = !!viewer.selection?.overlay;
      status.textContent = "Could not change the overlay. Try again after playback.";
    }
    legend.hidden = !toggle.checked;
  }
  toggle.addEventListener("change", apply, { signal });
  apply();

  const x = index => 12 + 576 * index / (frames - 1);
  let voxel, series;
  async function update(point) {
    cursor.setAttribute("x1", x(point.frame));
    cursor.setAttribute("x2", x(point.frame));
    const key = point.storedVoxel.join(",");
    if (voxel !== key) {
      voxel = key;
      stats.textContent = "";
      dot.setAttribute("visibility", "hidden");
      trace.removeAttribute("points");
      plot.setAttribute("aria-label", "Sampling voxel signal");
      series = viewer.sampleSeries({ signal });
    }
    try {
      const samples = await series;
      if (signal.aborted || viewer.selection !== point) return;
      const values = samples.map(sample => sample.value);
      if (!values.every(Number.isFinite)) throw Error("Incomplete signal");
      const low = Math.min(...values), high = Math.max(...values);
      const y = value => low === high ? 50 : 88 - 76 * (value - low) / (high - low);
      trace.setAttribute("points", values.map((value, i) => x(i) + "," + y(value)).join(" "));
      dot.setAttribute("cx", x(point.frame));
      dot.setAttribute("cy", y(point.value));
      dot.setAttribute("visibility", "visible");
      const average = mean(values);
      const delta = point.value - average;
      stats.textContent = "Mean " + average.toFixed(3) + " · Δ " + (delta > 0 ? "+" : "") + delta.toFixed(3);
      plot.setAttribute("aria-label", "Voxel signal by frame. " + values.map(v => Number(v.toFixed(3))).join(", "));
    } catch {
      if (signal.aborted || viewer.selection !== point) return;
      voxel = undefined;
      plot.setAttribute("aria-label", "Signal unavailable");
      stats.textContent = "Could not read the signal. Select another voxel.";
    }
  }

  plot.addEventListener("click", event => {
    const { left, width } = plot.getBoundingClientRect();
    const fraction = (600 * (event.clientX - left) / width - 12) / 576;
    viewer.pause();
    seek(Math.round(Math.max(0, Math.min(1, fraction)) * (frames - 1)));
  }, { signal });
  signal.addEventListener("abort", viewer.on("selection", update), { once: true });
  await update(viewer.selection);
  return apply;
}
