// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wordmark } from "./wordmark.mjs";

// Words people use when they don't know the API name, and messages they can
// paste from the viewer. Fail the build if a recommended destination moves.
const keywords = {
  "getting-started.html#open-your-first-scan": "load",
  "getting-started.html#open-a-nifti-file": "local files from disk computer load upload image .nii .nii.gz",
  "getting-started.html#file-privacy": "private secure uploaded server leave browser",
  "controls.html#keyboard-controls": "hotkeys shortcuts arrow keys",
  "controls.html#resting-state-fmri": "play movie animation 4D time series BOLD",
  "formats.html#formats-and-limits": "supported file types",
  "formats.html#file-size-limits": "file too big large maximum size 256 MiB",
  "examples.html#example-gallery": "demos",
  "controls.html#save-a-png": "take save screenshot screenshots screen shot snapshot export image PNG",
  "viewer.html#registered-slice-overlays": "segmentation mask labels overlay",
  "first-viewer.html#replace-or-close-a-scan": "unmount cleanup dispose teardown",
  "examples.html#example-qc": "QC quality control compare scans checkerboard flicker",
  "review.html#compare-two-scans-in-your-browser": "images registration co-registration",
  "troubleshooting.html#choose-a-supported-input": "unknown input format",
  "troubleshooting.html#the-viewer-is-blank": "black empty screen ERR_MODULE_NOT_FOUND failed to resolve module specifier @brainbrowser/viewer no image loaded canvas 2D unavailable display was lost",
  "troubleshooting.html#a-file-fails-to-load": "could not open the scan sample truncated NIfTI header invalid unsafe size decoded byte limit exceeded exceeds memory budget AbortError",
  "troubleshooting.html#the-point-or-value-looks-wrong": "selection frame outside image",
  "troubleshooting.html#slices-work-but-3d-is-missing": "WebGL2 unavailable not available graphics context lost missing 3D",
  "troubleshooting.html#png-export-fails": "screenshot failed could not save a PNG wait for the current frame before exporting",
  "troubleshooting.html#ask-for-help": "help bug report problems issues"
};

// Only adapt the two copies generated for the site. The standalone reference
// bundled in each private package keeps its own embedded search and stylesheet.
function addReference(output, file, label, index) {
  const path = join(output, file);
  const html = readFileSync(path, "utf8");
  const start = html.indexOf("<script>\nconst search =");
  const end = html.indexOf('for (const button of document.querySelectorAll("button"))', start);
  const plain = markup => markup.replaceAll(wordmark, "BrainBrowser").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  let entries = 0;
  index.push([file + "#top", label, label + " reference", ""]);
  for (const [, anchor, section] of html.matchAll(/<section id="([^"]+)">([\s\S]*?)<\/section>/g)) {
    const title = plain(section.match(/<h2>(.*?)<\/h2>/)[1]);
    index.push([file + "#" + anchor, label, title, title.toLowerCase()]);
    for (const [, id, name, body] of section.matchAll(/<article id="([^"]+)" data-name="([^"]+)">([\s\S]*?)<\/article>/g)) {
      index.push([file + "#" + id, label + " · " + title, name, plain(body).toLowerCase()]);
      entries++;
    }
  }
  if (start === -1 || end === -1 || !entries || entries !== html.split("<article ").length - 1) {
    throw Error("Unexpected API search markup in " + file);
  }
  // Preserve the independent Copy buttons in the rest of the inline script.
  writeFileSync(path, html.slice(0, start) + '<script src="search.js"></script>\n<script>\n' + html.slice(end));
}

export function buildSearch(output, guides) {
  const index = guides.map(row => [...row]);
  addReference(output, "api.html", "API", index);
  addReference(output, "classic-api.html", "Classic API", index);
  for (const [url, words] of Object.entries(keywords)) {
    const entry = index.find(row => row[0] === url);
    if (!entry) throw Error("Missing search destination " + url);
    entry.push(words.toLowerCase());
  }
  const script = readFileSync(new URL("./search.js", import.meta.url), "utf8");
  return script + "\nsearchDocumentation(" + JSON.stringify(index) + ");\n";
}
