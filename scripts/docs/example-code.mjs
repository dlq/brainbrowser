// SPDX-License-Identifier: AGPL-3.0-or-later
// Keep the source next to the running example. The templates are inert, so
// opening a file never sends a request or captures a user's scan or findings.
const features = {
  index: ["index", "workspace", "cutaway", "signal", "anatomy"],
  playback: ["playback", "signal", "anatomy"],
  findings: ["findings"],
  qc: ["qc", "panels", "phantom", "fixture"],
  preview: ["playback", "signal", "anatomy", "cutaway", "surface"],
  inspection: ["inspection", "signal", "anatomy"]
};

export function exampleCode(demo, markup, files, escape, standalone = false) {
  const names = new Set(features[demo] ?? [demo]);
  if (!standalone && demo !== "preview") names.add("guide");
  names.add("viewer");
  if (demo !== "qc") {
    names.add("scans");
    names.add("sample");
  }
  const sources = [...names].map(name => name + ".mjs");
  if (standalone) sources.push("examples.css");
  if (demo === "qc") sources.push("qc.css");
  // The offline guide uses the synthetic scan only.
  const available = sources.filter(name => files.has(name));
  const root = standalone ? "../" : "";
  const entries = [...available, "HTML"];
  const options = entries.map(name => `<option>${name}</option>`).join("");
  const templates = [...available.map(name => files.get(name)), markup].map(text =>
    `<template>${escape(text)}</template>`).join("");
  return `<details class="example-code" id="example-code">
    <summary>View example code</summary>
    <p>These files work together. For a complete app, <a href="${root}integrations.html#start-a-new-project">start with a project</a> or
      <a href="${root}examples.html#reuse-the-examples">reuse the example files</a>.</p>
    <div class="file-tools">
      <label>File <select>${options}</select></label>
      <a class="raw" href="${root}examples/${available[0]}">Open file</a>
      <button type="button">Copy file</button>
    </div>
    <pre tabindex="0" dir="ltr"><code lang="en"></code></pre>${templates}
  </details><script type="module" src="${root}examples/code.mjs"></script>`;
}
