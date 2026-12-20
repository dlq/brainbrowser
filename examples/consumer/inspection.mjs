// SPDX-License-Identifier: AGPL-3.0-or-later
export async function setup({ viewer, controls, host, status, signal }) {
  const { frames } = viewer.selection;
  const label = document.createElement("label");
  const frame = document.createElement("input");
  const count = document.createElement("output");
  frame.type = "range";
  frame.min = "1";
  frame.max = String(frames);
  label.append("Frame", frame);
  controls.append(label, count);

  const svg = name => document.createElementNS("http://www.w3.org/2000/svg", name);
  const plot = svg("svg");
  plot.setAttribute("class", "signal-plot");
  plot.setAttribute("viewBox", "0 0 600 100");
  plot.setAttribute("preserveAspectRatio", "none");
  plot.setAttribute("role", "img");
  const trace = svg("polyline");
  trace.setAttribute("fill", "none");
  trace.setAttribute("stroke", "#83cbff");
  trace.setAttribute("stroke-width", "3");
  trace.setAttribute("vector-effect", "non-scaling-stroke");
  const cursor = svg("line");
  cursor.setAttribute("y2", "100");
  cursor.setAttribute("stroke", "white");
  cursor.setAttribute("stroke-width", "2");
  plot.append(cursor, trace);
  host.after(plot);
  signal.addEventListener("abort", () => plot.remove(), { once: true });

  const x = index => 12 + 576 * index / (frames - 1);
  async function update(point) {
    frame.valueAsNumber = point.frame + 1;
    count.value = frame.value + " / " + frames;
    frame.setAttribute("aria-valuetext", "Frame " + frame.value + " of " + frames);
    cursor.setAttribute("x1", x(point.frame));
    cursor.setAttribute("x2", x(point.frame));
    trace.removeAttribute("points");
    plot.setAttribute("aria-label", "Sampling voxel signal");
    try {
      const samples = await viewer.sampleSeries({ signal });
      if (signal.aborted || viewer.selection !== point) return;
      const values = samples.map(sample => sample.value);
      if (!values.every(Number.isFinite)) throw Error("Incomplete signal");
      const low = Math.min(...values), high = Math.max(...values);
      const y = value => low === high ? 50 : 88 - 76 * (value - low) / (high - low);
      trace.setAttribute("points", values.map((value, i) => x(i) + "," + y(value)).join(" "));
      const rounded = values.map(value => Number(value.toFixed(3)));
      plot.setAttribute("aria-label", "Voxel signal by frame. " + rounded.join(", "));
      const range = Math.min(...rounded) + " to " + Math.max(...rounded);
      const message = "Signal range " + range + " · Select a frame on the plot or slider.";
      if (status.textContent !== message) status.textContent = message;
    } catch (error) {
      if (signal.aborted || error.name === "AbortError") return;
      plot.setAttribute("aria-label", "Signal unavailable");
      status.textContent = "Could not read the signal. Select another voxel.";
    }
  }
  async function seek(index) {
    try {
      await viewer.setFrame(index);
    } catch (error) {
      if (signal.aborted || error.name === "AbortError" || !viewer.selection) return;
      frame.valueAsNumber = viewer.selection.frame + 1;
      status.textContent = "Could not change frames. Try again.";
    }
  }
  frame.addEventListener("input", () => seek(frame.valueAsNumber - 1), { signal });
  plot.addEventListener("click", event => {
    const { left, width } = plot.getBoundingClientRect();
    const fraction = (600 * (event.clientX - left) / width - 12) / 576;
    seek(Math.round(Math.max(0, Math.min(1, fraction)) * (frames - 1)));
  }, { signal });
  signal.addEventListener("abort", viewer.on("selection", update), { once: true });
  await update(viewer.selection);
}
