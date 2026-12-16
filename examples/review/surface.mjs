// SPDX-License-Identifier: AGPL-3.0-or-later
import { createSurfaceLink } from "./geometry/index.mjs";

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

export function mountSurface(element, reference, select) {
  const heading = document.createElement("h2");
  heading.textContent = "Synthetic surface";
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
  const link = createSurfaceLink(mesh, reference, { registration, maxDistanceMM });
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
      const hit = link.probeVertex(index, frame);
      if (hit.linked) select(hit.worldMM);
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
  element.replaceChildren(heading, label, plot, readout);

  function update(position, currentFrame = 0) {
    cursor = position;
    frame = currentFrame;
    const hit = toggle.checked && cursor ? link.probeVolume(cursor, frame) : null;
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
  toggle.addEventListener("change", () => update(cursor, frame));
  update();
  return update;
}
