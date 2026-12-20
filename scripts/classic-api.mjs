// SPDX-License-Identifier: AGPL-3.0-or-later
// Read the classic Docular tags without running the viewer or its old build.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { referencePage } from "./api-reference.mjs";
import { headingText } from "./docs/wordmark.mjs";

const sections = {
  brainbrowser: "BrainBrowser core",
  "volume-viewer": "Volume Viewer",
  "surface-viewer": "Surface Viewer",
  dicom: "DICOM plugin"
};

// Public operations without @name blocks. Find their signatures in the same
// source as the documented methods so renamed functions fail the docs build.
const extensions = {
  "lib/events.js": {
    "BrainBrowser.events.unpropagatedEvent": "Prevent events of this name from propagating to other objects.",
    "object.disposeEventModel": "Remove listeners and disconnect propagation for an object with an event model."
  },
  "lib/loader.js": {
    "BrainBrowser.loader.inflate": "Decode gzip or zlib bytes into a Uint8Array. Pass a byte limit to bound decompression."
  },
  "lib/utils.js": {
    "BrainBrowser.utils.listen": "Attach a DOM listener and return a removal function. An owner can tie the listener to its cleanup event.",
    "BrainBrowser.utils.listenForZoom": "Register wheel listeners on a canvas and pass zoom changes to the supplied function."
  },
  "volume-viewer.js": {
    "viewer.dispose": "Stop rendering, cancel pending loads, remove the viewer’s panels and release listeners. Safe to call again."
  },
  "volume-viewer/modules/loading.js": {
    "viewer.syncPosition": "Synchronize the position of the other volumes with the current one in world coordinates."
  },
  "volume-viewer/lib/display.js": {
    "BrainBrowser.VolumeViewer.createDisplay": "Create a display that groups the panels belonging to a volume."
  },
  "volume-viewer/lib/panel.js": {
    "panel.startMeasurement": "Anchor a distance measurement at the current cursor position."
  },
  "volume-viewer/lib/utils.js": {
    "BrainBrowser.VolumeViewer.utils.createScalarLoader": "Build a low-level loader for a scalar format. The format supplies a header parser, datatype map and optional sample scaling. The result accepts a description and callback.",
    "BrainBrowser.VolumeViewer.utils.swapn": "Reverse each group of width bytes in place to convert byte order.",
    "BrainBrowser.VolumeViewer.utils.inverseDirections": "Return the inverse direction matrix, or null for a singular or poorly conditioned grid.",
    "BrainBrowser.VolumeViewer.utils.transformToMinc": "Populate axis steps, direction cosines and starts from a voxel-to-world matrix in panel order. Check the return value before using the header.",
    "BrainBrowser.VolumeViewer.utils.setPanelAxes": "Assign stored axes to display axes and populate the header from a matrix and spatial sizes. Check the return value before using the header.",
    "BrainBrowser.VolumeViewer.utils.scaledData": "Read each scaled value by index to select a lossless floating-point array. The read function must be safe to call more than once per index.",
    "BrainBrowser.VolumeViewer.utils.sliceExtent": "Return the slice size in pixels for a sample count, spacing and zoom, with a minimum of one pixel."
  },
  "volume-viewer/volume-loaders/minc.js": {
    "BrainBrowser.VolumeViewer.volume_loaders.minc": "Supply raw_data_url or raw_data_file for a MINC container. A separate header and raw data pair can use matching header_url and raw_data_url, header_file and raw_data_file, or header_source and raw_data_source.",
    "BrainBrowser.VolumeViewer.createVolume": "Build a volume from a prepared header and typed sample array. The volume methods below are shared across formats. Loaders initialize the transforms before handing the volume to the host.",
    "volume.matchesSlice": "Check whether the supplied slice is current for this axis, position and frame.",
    "volume.slice": "Return the slice for a panel axis (xspace, yspace or zspace). The slice number and frame default to the current position and time.",
    "volume.saveOriginAndTransform": "Initialize the voxel origin and forward and inverse transforms on the header. Loaders may pass a voxel-to-world matrix in panel axis order.",
    "volume.getSliceImage": "Render a slice as ImageData with zoom, contrast and brightness adjustments. Scalar volumes need a color map.",
    "volume.getIntensityValue": "Read a sample in header.order at the specified frame. Omitted indices and frame use the current selection.",
    "volume.getVoxelCoords": "Return the current cursor as { i, j, k } in header.order, accounting for reflected display axes.",
    "volume.setVoxelCoords": "Position the cursor using voxel indices in header.order.",
    "volume.getWorldCoords": "Return the current cursor as { x, y, z } in world coordinates.",
    "volume.setWorldCoords": "Move the cursor to the nearest voxel at the supplied world position.",
    "volume.voxelToWorld": "Transform voxel indices in header.order into world coordinates { x, y, z }.",
    "volume.worldToVoxel": "Return the nearest voxel { i, j, k } in header.order for a world position. The result can fall outside the image.",
    "volume.getVoxelMin": "Read the voxel minimum recorded in the volume header.",
    "volume.getVoxelMax": "Read the voxel maximum recorded in the volume header.",
    "volume.getPreferredZoom": "Calculate a zoom level that fits the volume within the supplied panel dimensions.",
    "BrainBrowser.VolumeViewer.utils.scanDataRange": "Scan the sample array and set voxel_min and voxel_max on the header."
  },
  "volume-viewer/volume-loaders/nifti1.js": {
    "BrainBrowser.VolumeViewer.volume_loaders.nifti1": "Load a NIfTI-1 image with nii_url, nii_file (file input) or nii_source (decoded ArrayBuffer). Pass maxDecodedBytes to limit the decoded input."
  },
  "volume-viewer/volume-loaders/mgh.js": {
    "BrainBrowser.VolumeViewer.volume_loaders.mgh": "Load FreeSurfer MGH data with url, file (file input) or source (decoded ArrayBuffer). The URL and file paths also support gzip-compressed MGZ."
  },
  "volume-viewer/volume-loaders/png.js": {
    "BrainBrowser.VolumeViewer.volume_loaders.png": "Load a single axial slice from a URL (url), file input (file) or source such as a loaded image or canvas."
  },
  "volume-viewer/volume-loaders/overlay.js": {
    "BrainBrowser.VolumeViewer.volume_loaders.overlay": "Combine options.volumes in world space to create an overlay volume."
  },
  "surface-viewer.js": {
    "viewer.dispose": "Stop rendering, cancel requests and workers, remove listeners and release viewer-owned graphics resources. Safe to call again."
  },
  "surface-viewer/modules/loading.js": {
    "viewer.clearIntensityData": "Remove intensity data from the loaded models."
  },
  "surface-viewer/modules/rendering.js": {
    "viewer.trackShape": "Track a scene shape for resource cleanup.",
    "viewer.removeShape": "Remove a shape and release its graphics resources."
  },
  "surface-viewer/modules/annotations.js": {
    "viewer.annotations.reposition": "Update the annotation markers for a model after its position changes."
  },
  "plugins/dicom.js": {
    "BrainBrowser.VolumeViewer.volume_loaders.dicom": "Load one regular stack from dicom_file (File, Blob or FileList) or dicom_source (buffers or a Daikon series). Supply selectSeries to choose between groups, signal to cancel and maxBytes and maxFiles to limit input. Without a callback the promise resolves to a volume. With a callback, handle failures through onError or the BrainBrowser error event.",
    "BrainBrowser.VolumeViewer.volume_loaders.dicom.createSampler": "Pass a DICOM volume and createVoxelGeometry from the geometry package to expose a single-frame sampler in millimetres. Sampling outside the image returns null.",
    "volume.displayValue": "Map a DICOM sample to its display value using the selected presentation settings."
  }
};

function publicName(raw, section) {
  // Docular grouped methods under their implementation module. The viewer
  // exposes most of those methods directly, with two nested namespaces.
  const [group, member] = raw.split(":");
  if (!member) {
    if (raw.startsWith("VolumeViewer.")) return "BrainBrowser." + raw;
    if (["index", "Configuration", "Templates", "Object Model"].includes(raw)) {
      return sections[section] + " " + (raw === "index" ? "overview" : raw);
    }
    return raw;
  }
  if (raw === "viewer.color:createDataURL") return "BrainBrowser.utils.createDataURL";
  const event = { "BrainBrowser.events": "BrainBrowser", "viewer.events": "viewer", "VolumeViewer.Panel Events": "panel" };
  if (event[group] && (group !== "BrainBrowser.events" || member === "error")) return event[group] + " event · " + member;
  const prefix = {
    "BrainBrowser.static methods": "BrainBrowser",
    "VolumeViewer.static methods": "BrainBrowser.VolumeViewer",
    "SurfaceViewer.static methods": "BrainBrowser.SurfaceViewer",
    "BrainBrowser.tree store": "store",
    "BrainBrowser.Event Model": "object"
  }[group] ?? (/^(viewer\.(annotations|model_data)|BrainBrowser\.)/.test(group) ? group : group.split(".")[0]);
  return prefix + "." + member;
}

function declaration(code, name, start) {
  const key = name.split(".").at(-1);
  const fn = `(?:${key}\\s*[:=]\\s*function|function\\s+${key})\\s*\\(([^)]*)\\)`;
  const factory = `${key}\\s*=\\s*VolumeViewer\\.utils\\.createScalarLoader\\(`;
  const pattern = new RegExp(`\\b(?:${fn}|${factory})`, "g");
  pattern.lastIndex = start;
  const match = pattern.exec(code);
  if (!match) throw Error("Missing classic declaration for " + name);
  const params = match[1] ?? "description, callback";
  const args = params.split(",").map(arg => arg.trim()).filter(arg => arg && !/^through\s*=/.test(arg));
  return { index: match.index, args };
}

function fields(block) {
  const clean = block.replace(/^[ \t]*\* ?/gm, "").trim()
    .replaceAll("BrainBrowser.volume_loaders", "BrainBrowser.VolumeViewer.volume_loaders")
    .replace("Create a data URL for arbitrary data.", "Create a blob URL. Release it with URL.revokeObjectURL(url) after use.");
  const fields = { param: [], property: [], returns: [] };
  for (const part of clean.split(/^(?=@\w+)/m)) {
    const [, key, value] = part.match(/^@(\w+)\b([\s\S]*)$/) ?? [];
    if (!key) continue;
    if (!Array.isArray(fields[key])) {
      fields[key] = value.trim();
      continue;
    }
    const [, type = "", rest] = value.trim().match(/^(?:\{([^}]+)\}\s*)?([\s\S]*)$/);
    const name = key === "returns" ? "" : rest.split(/\s/)[0];
    fields[key].push({ type, name: name.replaceAll("\\_", "_"), text: rest.slice(name.length).trim() });
  }
  return fields;
}

export function classicEntries(root) {
  const base = join(root, "src", "brainbrowser");
  const files = readdirSync(base, { recursive: true }).map(path => path.replaceAll("\\", "/"))
    .filter(path => path.endsWith(".js") && !path.startsWith("workers/") && !["lib/pako.js", "surface-viewer/lib/three.js"].includes(path))
    .sort();
  const entries = [];
  for (const file of [...files, "plugins/dicom.js"]) {
    const plugin = file.startsWith("plugins/");
    const path = "src/" + (plugin ? "" : "brainbrowser/") + file;
    const code = readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
    const section = plugin ? "dicom" : file.match(/^(volume-viewer|surface-viewer)/)?.[0] ?? "brainbrowser";
    function add(name, tags, index, start) {
      const id = section + "-" + name.replace(sections[section] + " ", "").replace(/^BrainBrowser\.(?:(?:Volume|Surface)Viewer\.)?/, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, "-");
      let signature;
      if (tags.doc === "function") {
        const decl = declaration(code, name, start);
        index = decl.index;
        decl.args.forEach((arg, i) => {
          if (tags.param[i]) tags.param[i].name = arg;
        });
        const args = decl.args.length ? decl.args : tags.param.map(field => field.name);
        signature = name + "(" + args.join(", ") + ")";
      }
      const line = code.slice(0, index).split("\n").length;
      entries.push({ id, section, path, line, signature, ...tags, raw: tags.name, name });
    }
    for (const match of code.matchAll(/\/\*\*([\s\S]*?)\*\//g)) {
      if (!match[1].includes("@name")) continue;
      const tags = fields(match[1]);
      add(publicName(tags.name, section), tags, match.index, match.index + match[0].length);
    }
    for (const [name, description] of Object.entries(extensions[file] ?? {})) {
      add(name, { description, doc: "function", param: [], property: [], returns: [] }, 0, 0);
    }
  }
  return entries;
}

const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const link = (id, name, heading = false) =>
  `<a href="#${escape(id)}">${heading ? headingText(escape(name)) : escape(name)}</a>`;

function markdown() {
  // Source inventory tests also run in the dependency-free classic test job.
  const { Marked, Renderer } = createRequire(import.meta.url)("marked");
  const renderer = new Renderer();
  renderer.html = ({ text }) => escape(text);
  renderer.link = renderer.image = ({ text }) => escape(text);
  renderer.code = ({ text }) => {
    // Docular examples encode script tags and the {{VOLID}} placeholder
    // before Markdown. Decode once so copying yields usable HTML.
    const code = text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"')
      .replaceAll("&#123;", "{").replaceAll("&#125;", "}")
      .replace('BrainBrowser.set("color_map.spectral")', 'BrainBrowser.config.get("color_maps.spectral")')
      .replace(/BrainBrowser\.(get|set)\(/g, "BrainBrowser.config.$1(")
      .replace(/((?:panel\.translateImage|viewer\.setVolumeColorMap)\([^)]+\))\);/g, "$1;");
    return `<div class="example"><button type="button" hidden>Copy</button><pre><code>${escape(code)}</code></pre></div>`;
  };
  const md = new Marked({ renderer });
  return text => md.parse(text);
}

export function writeClassicReference(root, output, blobBase = "https://github.com/dlq/brainbrowser/blob/dev/") {
  const entries = classicEntries(root);
  const render = markdown();
  function list(label, items) {
    if (!items.length) return "";
    return `<h4>${label}</h4><dl>` + items.map(({ name, type, text }) => {
      const term = (name ? `<strong><code>${escape(name)}</code></strong> ` : "") + escape(type || "Value");
      return `<dt>${term}</dt><dd>${render(text)}</dd>`;
    }).join("") + "</dl>";
  }
  function article(entry) {
    const { id, name, section, path, line, signature, description, param, property, returns } = entry;
    const label = entries.some(other => other.name === name && other !== entry) ? name + " · " + sections[section] : name;
    const source = `${blobBase}${path}#L${line}`;
    return `<article id="${escape(id)}" data-name="${escape(name)}">
      <h3>${link(id, label, true)}</h3>
      <div class="paths"><a href="${escape(source)}">${escape(path)}#L${line}</a></div>
      ${signature ? `<pre class="signature"><code>${escape(signature)}</code></pre>` : ""}
      ${entry.raw ? render(description) : `<p>${escape(description)}</p>`}
      ${list("Parameters", param)}${list("Properties", property)}${list("Returns", returns)}
    </article>`;
  }
  const nav = [], pages = [];
  for (const [id, title] of Object.entries(sections)) {
    const items = entries.filter(entry => entry.section === id);
    const index = items.map(entry => link(entry.id, entry.name)).join(" ");
    nav.push(link(id, title));
    pages.push(`<section id="${id}"><h2>${link(id, title, true)}</h2>
      ${id === "dicom" ? '<p>The experimental plugin requires Daikon and the classic Volume Viewer. See the <a href="dicom.html">DICOM guide</a> for setup, supported inputs and limits.</p>' : ""}
      <details><summary>Browse ${items.length} entries</summary><div class="links">${index}</div></details>
      ${items.map(article).join("")}</section>`);
  }
  const intro = `<p>Use the global <code>BrainBrowser</code> object with the classic browser scripts.
    Start with the <a href="classic.html">embedding guide</a>, then choose
    <a href="#volume-viewer-start">Volume Viewer</a> for slices or
    <a href="#surface-viewer-start">Surface Viewer</a> for meshes.
    Each <code>start</code> call returns a viewer. Initialize it in the callback and call
    <code>viewer.dispose()</code> when you remove it.</p>
    <p>This reference combines the original source documentation with notes on additional methods and loaders.
    Signatures show argument order, including optional arguments. Examples assume a host page that supplies
    the elements, files and URLs they use. Follow a source link to inspect the implementation on GitHub.</p>`;
  const html = referencePage(`<span>Classic JavaScript · ${entries.length} entries</span><a href="api.html">Typed API</a>`,
    nav.join(""), intro + pages.join(""), "index.html", "Classic API reference");
  mkdirSync(output, { recursive: true });
  const file = join(output, "classic-api.html");
  writeFileSync(file, html);
  return file;
}
