// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { localizeScript } from "./locales.mjs";
import { wordmark } from "./wordmark.mjs";

// Words people use when they don't know the API name, and messages they can
// paste from the viewer. Fail the build if a recommended destination moves.
const keywords = {
  "getting-started.html#open-your-first-scan": "load",
  "getting-started.html#open-a-nifti-file": "local files from disk computer load upload image .nii .nii.gz nii.gz",
  "getting-started.html#file-privacy": "private secure uploaded server leave browser",
  "controls.html#adjust-image-contrast": "contrast windowing window width level limits brightness too dark bright change increase decrease adjust image scan colour color map",
  "controls.html#keyboard-controls": "hotkeys shortcuts arrow keys screen reader",
  "controls.html#follow-a-time-series": "frame slider change time plot signal",
  "controls.html#compare-scans": "image B second registered scan segmentation labels",
  "controls.html#3d-cutaway": "3D rotate zoom cut planes",
  "controls.html#resting-state-fmri": "play movie animation 4D time series BOLD",
  "formats.html#formats-and-limits": "supported file types",
  "formats.html#file-size-limits": "file too big large maximum size 256 MiB",
  "examples.html#example-gallery": "demos",
  "controls.html#save-a-png": "take save screenshot screenshots screen shot snapshot export image PNG",
  "nifti-affine.html#locating-points": "RAS world coordinates voxel indices orientation millimetres",
  "inspection.html#compare-registered-contrasts": "contrasts acquisitions echoes echo time flip angle",
  "viewer.html#controls-and-state": "setDisplay window layout lightbox multiple slices colorMap",
  "viewer.html#registered-slice-overlays": "segmentation mask labels overlay",
  "integrations.html#start-a-new-project": "starter script template generate project",
  "first-viewer.html#replace-or-close-a-scan": "unmount cleanup dispose teardown",
  "examples.html#example-qc": "QC quality control compare scans checkerboard flicker",
  "review.html#compare-two-scans-in-your-browser": "images registration co-registration",
  "troubleshooting.html#choose-a-supported-input": "unknown input format",
  "troubleshooting.html#the-viewer-is-blank": "black empty screen ERR_MODULE_NOT_FOUND failed to resolve module specifier @brainbrowser/viewer no image loaded canvas 2D unavailable display was lost",
  "troubleshooting.html#a-file-fails-to-load": "could not open the scan sample truncated NIfTI header invalid unsafe size decoded byte limit exceeded exceeds memory budget AbortError",
  "troubleshooting.html#image-b-is-missing-or-misaligned": "scans alignment misaligned wrong missing",
  "troubleshooting.html#the-point-or-value-looks-wrong": "selection frame outside image",
  "troubleshooting.html#slices-work-but-3d-is-missing": "WebGL2 unavailable not available graphics context lost missing 3D",
  "troubleshooting.html#png-export-fails": "screenshot failed could not save a PNG wait for the current frame before exporting",
  "troubleshooting.html#ask-for-help": "help bug report problems issues"
};

// Clarify ambiguous results without adding code fragments to the dropdown.
const context = {
  "controls.html#adjust-image-contrast": "Window width and colour map",
  "inspection.html#compare-registered-contrasts": "Echo times and flip angles",
  "viewer.html#controls-and-state": "viewer.setDisplay()",
  "controls.html#compare-scans": "Overlay image B"
};

const frenchHints = {
  "getting-started.html#open-a-nifti-file": "ouvrir charger fichier ordinateur local",
  "getting-started.html#file-privacy": "confidentialité données privé téléversement",
  "controls.html#adjust-image-contrast": "contraste luminosité fenêtre fenêtrage plage sombre clair couleurs",
  "controls.html#keyboard-controls": "clavier touches flèches raccourcis",
  "controls.html#3d-cutaway": "coupe rotation tourner pivoter",
  "controls.html#follow-a-time-series": "graphique série temporelle signal temps",
  "controls.html#save-a-png": "capture écran sauvegarder exporter png",
  "controls.html#resting-state-fmri": "lecture animation irmf fmri repos",
  "examples.html#example-gallery": "démos démonstrations galerie",
  "examples.html#example-qc": "damier comparaison contrôle qualité alternance",
  "nifti-affine.html#locating-points": "coordonnées orientation position millimètres repère réticule",
  "inspection.html#compare-registered-contrasts": "contrastes recalés échos acquisitions",
  "integrations.html#start-a-new-project": "projet démarrer créer modèle",
  "troubleshooting.html#the-viewer-is-blank": "écran noir vide affichage",
  "troubleshooting.html#ask-for-help": "aide bogue erreur problème"
};
const frenchContext = {
  "controls.html#adjust-image-contrast": "Fenêtre et palette de couleurs",
  "inspection.html#compare-registered-contrasts": "Temps d’écho et angles de bascule",
  "viewer.html#controls-and-state": "viewer.setDisplay()",
  "controls.html#compare-scans": "Superposer l’image B"
};

// Only adapt the two copies generated for the site. The standalone reference
// bundled in each private package keeps its own embedded search and stylesheet.
function addReference(output, file, label, index, fr) {
  const path = join(output, file);
  const html = readFileSync(path, "utf8");
  const start = html.indexOf("<script>\nconst search =");
  const end = html.indexOf('for (const button of document.querySelectorAll("button"))', start);
  const plain = markup => markup.replaceAll(wordmark, "BrainBrowser").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  let entries = 0;
  index.push([file + "#top", label, fr ? (file === "api.html" ? "Référence de l’API" : "Référence de l’API classique") : label + " reference", ""]);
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

export function buildSearch(output, guides, fr) {
  const index = guides.map(row => [...row]);
  addReference(output, "api.html", "API", index, fr);
  addReference(output, "classic-api.html", fr ? "API classique" : "Classic API", index, fr);
  for (const [url, words] of Object.entries(keywords)) {
    const entry = index.find(row => row[0] === url);
    if (!entry) throw Error("Missing search destination " + url);
    const hints = fr && frenchHints[url] ? words + " " + frenchHints[url] : words;
    entry.push(hints.toLowerCase().split(" "));
    const detail = (fr ? frenchContext : context)[url];
    if (detail) entry.push(detail);
  }
  const script = readFileSync(new URL("./search.js", import.meta.url), "utf8");
  return localizeScript(script, fr) + "\nsearchDocumentation(" + JSON.stringify(index) + ");\n";
}
