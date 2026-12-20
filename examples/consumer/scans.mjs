// SPDX-License-Identifier: AGPL-3.0-or-later
import { sample } from "./sample.mjs";

// The public build checks these exact CC0 excerpts before copying them.
export const scans = {
  t1: "35818dff4aa2d7159a4a120ad2d531ef7fe9a4c478240102cac721555bbf1b16",
  bold: "c025e0b20ac37a28510edd00f198270d63e06d84b9acc8692e30394987d291c8"
};

export function example(kind) {
  const standalone = document.querySelector('nav[aria-label="Examples"]');
  if (!document.documentElement.hasAttribute("data-mri") || (standalone && location.hash === "#synthetic")) {
    if (standalone) for (const link of standalone.querySelectorAll('a[href^="./"]:not([href="./review.html"])')) link.hash = "synthetic";
    return {
      title: "Synthetic NIfTI", source: { id: "synthetic-spheres", revision: "1" },
      description: "Play the four synthetic frames or drag the slider. The centre value rises from 144 to 192 in steps of 16.",
      fps: 1, load: viewer => viewer.load(sample())
    };
  }

  const title = kind === "t1" ? "T1-weighted MRI" : "Resting-state fMRI";
  const source = { id: "brainbrowser-" + kind, revision: scans[kind] };
  const url = new URL("./" + kind + ".nii.gz", import.meta.url);
  // Disposing the viewer or starting another load also cancels the transfer.
  const load = viewer => viewer.load(async signal => {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw Error("Scan unavailable");
    return response.body;
  }, { compression: "gzip" });
  return {
    title, source, load, fps: 2, showSignal: kind === "bold",
    description: "Select a voxel, then press Play or pick a frame on the plot. The eight fMRI frames were recorded two seconds apart."
  };
}

export function formatSignal(value) {
  return (value !== 0 && Math.abs(value) < 0.001) || Math.abs(value) >= 1e7
    ? value.toExponential(3) : value.toFixed(3);
}

export function measurement(point, round = false) {
  const value = point.value;
  const label = round && Number.isFinite(value) && !Number.isInteger(value) ? formatSignal(value) : value ?? "unavailable";
  return "Voxel " + point.storedVoxel.join(", ") + " · Value " + label;
}
