// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync } from "node:fs";

// The site builder and the translation checks use the same navigation.
export const references = ["api.html", "classic-api.html"];
export const groups = {
  "Use the viewer": {
    index: "Overview", "getting-started": "Open a scan", controls: "Controls and shortcuts",
    examples: "Examples", formats: "Formats and limits", troubleshooting: "Troubleshooting"
  },
  "Embed BrainBrowser": {
    installation: "Installation", "first-viewer": "First viewer", integrations: "Integration recipes",
    embedding: "Plain HTML and CSP", webview: "VS Code webviews", portal: "Research portals"
  },
  "Work with images": {
    "nifti-affine": "Coordinates", inspection: "Time series", cutaway: "3D cutaways",
    "surface-link": "Linked surfaces", deformation: "Displacement fields",
    review: "Findings and comparison", reproducibility: "Reproduce a finding", progressive: "Loading large scans"
  },
  Reference: {
    api: "API reference", viewer: "Viewer package", geometry: "Geometry package",
    "nifti-codec": "NIfTI", mgh: "MGH and FreeSurfer", dicom: "DICOM",
    classic: "Classic viewers", "classic-api": "Classic API", migration: "Migration"
  },
  Project: {
    credits: "Citation and contributors", support: "API support and licence", project: "Contributing"
  }
};
const formats = ["progressive", "nifti-codec", "nifti-affine", "mgh", "dicom"];
export const pages = new Map();
for (const group of Object.values(groups)) {
  for (const [key, title] of Object.entries(group)) {
    if (references.includes(key + ".html")) continue;
    const source = ["viewer", "geometry"].includes(key) ? `src/${key}/README.md` :
      `docs/${formats.includes(key) ? "formats" : "guides"}/${key === "index" ? "overview" : key}.md`;
    pages.set(source, { key, title });
  }
}

export function readGuides() {
  function read(path) {
    const url = new URL("../../" + path, import.meta.url);
    return existsSync(url) ? readFileSync(url, "utf8") : "";
  }
  return Array.from(pages, ([source, { key }]) => ({
    key, source, english: read(source), french: read("docs/fr-CA/" + key + ".md.in")
  }));
}
