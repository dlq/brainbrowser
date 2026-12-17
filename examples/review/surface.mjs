// SPDX-License-Identifier: AGPL-3.0-or-later
import { denseMesh, densePlot, landmark } from "./dense-mesh.mjs";
import { createSurfaceReview, parseSurfaceFinding } from "./geometry/index.mjs";

// A small synthetic patch in local coordinates. Vertex 4 is the reference landmark.
const mesh = {
  vertices: [
    -12, 12, 1,   0, 12, -2,   12, 12, 2,
    -12,  0, 2,   0,  0,  0,   12,  0, -2,
    -12,-12, 0,   0,-12,  2,   12,-12, 1
  ],
  labels: [
    "Upper left", "Upper middle", "Upper right",
    "Left edge", "Landmark", "Right edge",
    "Lower left", "Lower middle", "Lower right"
  ],
  values: [0.1, 0.3, 0.8, 0.4, 1.25, 0.5, 0.2, 0.7, 0.6]
};
const registration = { surfaceToWorld: [[1, 0, 0, 34], [0, 1, 0, 0], [0, 0, 1, 0]] };
const maxDistanceMM = 5;

function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

// Oblique projection for display only. All linking uses the original 3D vertices.
function project(i) {
  const [x, y, z] = mesh.vertices.slice(3 * i, 3 * i + 3);
  return [150 + 7 * x + 2 * y, 80 - 3.5 * y + 0.75 * x - 5 * z];
}

export function mountSurface(element, save, { image: reference, source: volume }, select) {
  const heading = document.createElement("h2");
  heading.textContent = "Synthetic surface";
  const mode = document.createElement("select");
  mode.id = "surface-mode";
  mode.setAttribute("aria-label", "Synthetic surface model");
  mode.add(new Option("Patch · 9 vertices", "patch"));
  mode.add(new Option("Folded · 163,330 vertices", "dense"));
  const label = document.createElement("label");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.id = "surface-link";
  toggle.checked = true;
  label.append(toggle, " Link to reference A");
  const plot = svg("svg", {
    id: "surface-mesh", width: "100%", viewBox: "0 0 300 160", role: "group",
    "aria-label": "Select a vertex to inspect its scalar"
  });
  plot.append(svg("rect", { width: 300, height: 160, rx: 8, fill: "#0e1120" }));
  for (const [index, face] of [
    [0, 3, 4], [0, 4, 1], [1, 4, 2], [2, 4, 5],
    [3, 6, 4], [6, 7, 4], [4, 7, 8], [4, 8, 5]
  ].entries()) {
    plot.append(svg("polygon", {
      points: face.map(project).join(" "), stroke: "#a6dcef",
      fill: ["#235670", "#32788b", "#18506a", "#367b9f"][index % 4]
    }));
  }
  const readout = document.createElement("output");
  readout.id = "surface-readout";
  readout.setAttribute("aria-live", "polite");
  const link = createSurfaceReview(mesh, reference, {
    mesh: { id: "patch", revision: "1" }, volume, registration, maxDistanceMM
  });
  let cursor, frame = 0, selectedVertex = null;
  const buttons = mesh.labels.map((name, index) => {
    const [cx, cy] = project(index);
    const button = svg("circle", {
      id: "surface-vertex-" + index, "data-vertex": index, role: "button",
      "aria-label": name + ", vertex " + index, tabindex: 0, cx, cy, r: 12,
      stroke: "#0e1120", "stroke-width": 2, fill: "#eef6ff", cursor: "pointer"
    });
    const title = svg("title", {});
    title.textContent = name + " · scalar " + mesh.values[index];
    button.append(title);
    function activate() {
      if (!toggle.checked) {
        selectedVertex = index;
        update(cursor, frame);
        return;
      }
      selectVertex(link, index);
    }
    button.addEventListener("click", activate);
    button.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });
    const number = svg("text", {
      x: cx, y: cy + 4, "text-anchor": "middle", "pointer-events": "none",
      "font-size": 12, "font-weight": 700, fill: "#0e1120"
    });
    number.textContent = index;
    plot.append(button, number);
    return button;
  });
  const dense = document.createElement("div");
  dense.hidden = true;
  const canvas = document.createElement("canvas");
  canvas.id = "dense-mesh";
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "Folded surface. Drag or use arrow keys to rotate. Click to inspect.");
  const controls = document.createElement("div");
  controls.id = "dense-controls";
  const id = document.createElement("input");
  id.id = "dense-id";
  id.type = "number";
  id.min = 0;
  id.required = true;
  id.value = landmark;
  id.setAttribute("aria-label", "Original vertex ID");
  const pick = document.createElement("button");
  pick.type = "button";
  pick.id = "dense-pick";
  pick.textContent = "Select ID";
  const reset = document.createElement("button");
  reset.type = "button";
  reset.id = "dense-reset";
  reset.textContent = "Reset view";
  controls.append(id, pick, reset);
  const hint = document.createElement("p");
  hint.textContent = "Drag or use arrows to rotate. Click the mesh or enter a vertex ID. A dashed ring marks a hidden vertex.";
  dense.append(canvas, controls, hint);
  element.replaceChildren(heading, mode, label, plot, dense, readout);

  let model, surface, renderer, pinned, independent = null;
  function pickDense(vertex) {
    independent = vertex;
    if (!toggle.checked) {
      update(cursor, frame);
      return;
    }
    selectVertex(surface, vertex);
  }
  function selectVertex(review, vertex) {
    const hit = review.probeVertex(vertex, frame);
    if (!hit.linked) {
      readout.textContent = "No matching reference voxel.";
      return;
    }
    // The scanner controls use integer reference voxels. Preserve the exact
    // picked ID when several dense vertices map to that same voxel centre.
    const xyz = hit.location.nearestStoredVoxel;
    const world = reference.locate({ space: "storedVoxel", xyz }).worldMM;
    pinned = { vertex, world };
    select(world);
  }
  pick.onclick = () => { if (id.reportValidity()) pickDense(id.valueAsNumber); };
  id.onkeydown = event => {
    if (event.key === "Enter") pick.click();
  };
  reset.onclick = () => renderer.reset();
  function denseReview() {
    if (!model) {
      model = denseMesh();
      // Fit the synthetic hemisphere to the nine-slice demonstration. This
      // affine is only for the phantom. Keep the full shape for rendering.
      const z = model.vertices[3 * landmark + 2];
      surface = createSurfaceReview(model, reference, {
        mesh: { id: "dense", revision: "1" }, volume,
        registration: { surfaceToWorld: [[0.75, 0, 0, 34], [0, 1, 0, 0], [0, 0, 0.035, -0.035*z]] },
        maxDistanceMM
      });
    }
    return surface;
  }
  function showModel() {
    dense.hidden = mode.value !== "dense";
    plot.toggleAttribute("hidden", !dense.hidden);
    if (!dense.hidden && !renderer) {
      denseReview();
      id.max = model.values.length - 1;
      renderer = densePlot(canvas, model, pickDense);
    }
    pinned = null;
  }
  mode.onchange = () => {
    showModel();
    update(cursor, frame);
  };
  function updateDense(hit) {
    if (toggle.checked) independent = hit?.linked ? hit.vertex : null;
    renderer.mark(independent, toggle.checked);
    if (independent === null) {
      readout.textContent = toggle.checked ? "No linked vertex within 5 mm." : "Registration off · Select a vertex";
      return;
    }
    if (document.activeElement !== id) id.value = independent;
    const description = model.labels[independent] + " · Vertex " + independent +
      " · Scalar " + model.values[independent].toFixed(3);
    readout.textContent = hit?.linked ?
      description + " · A " + hit.value + " · " + hit.distanceMM.toFixed(2) + " mm" :
      "Registration off · " + description;
  }

  function update(position, currentFrame = 0) {
    cursor = position;
    frame = currentFrame;
    if (!pinned?.world.every((v, i) => v === cursor.xyz[i])) pinned = null;
    const review = dense.hidden ? link : surface;
    let hit;
    if (toggle.checked && cursor) {
      hit = pinned ? review.probeVertex(pinned.vertex, frame) : review.probeVolume(cursor, frame);
    }
    save.disabled = !hit?.linked;
    if (!dense.hidden) return updateDense(hit);
    if (toggle.checked) selectedVertex = hit?.linked ? hit.vertex : null;
    buttons.forEach((button, index) => {
      const selected = selectedVertex === index;
      button.setAttribute("aria-pressed", String(selected));
      button.setAttribute("fill", selected ? (toggle.checked ? "#84ffc4" : "#ffd088") : "#eef6ff");
      button.setAttribute("r", selected ? 15 : 12);
    });
    if (selectedVertex === null) {
      readout.textContent = !toggle.checked ? "Registration off · Select a vertex" :
        hit?.reason === "too-far" ? "No vertex within 5 mm. Select vertex 4 to visit the landmark." :
        "Select vertex 4 to visit the landmark.";
      return;
    }
    const description = mesh.labels[selectedVertex] + " · Vertex " + selectedVertex +
      " · Scalar " + mesh.values[selectedVertex];
    readout.textContent = hit?.linked ?
      description + " · A " + hit.value + " · " + hit.distanceMM.toFixed(1) + " mm" :
      "Registration off · " + description;
  }
  toggle.addEventListener("change", () => {
    pinned = null;
    update(cursor, frame);
  });
  return {
    update,
    capture(display, note) {
      const anchor = pinned ? { vertex: pinned.vertex } : { position: cursor };
      return (dense.hidden ? link : surface).captureFinding({ ...anchor, display, frame }, note);
    },
    verify(input) {
      const parsed = parseSurfaceFinding(input);
      if (parsed.mesh.id === "patch") return link.verifyFinding(parsed);
      if (parsed.mesh.id === "dense") return denseReview().verifyFinding(parsed);
      throw new Error("Unknown surface for this example");
    },
    restore(finding) {
      pinned = null;
      if (!finding) return;
      mode.value = finding.mesh.id;
      showModel();
      toggle.checked = true;
      if (finding.from === "vertex") pinned = { vertex: finding.vertex, world: finding.volume.state.worldMM };
    }
  };
}
