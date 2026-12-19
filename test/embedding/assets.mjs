// SPDX-License-Identifier: AGPL-3.0-or-later
// One isolated origin and synthetic image shared by browser and host tests.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import niftiFixture from "../nifti1-fixture.js";

export const policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; " +
  "worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export function embeddingAssets(dist, origin) {
  const responses = new Map();
  const add = (path, contentType, body) => responses.set(origin + path, {
    contentType, body, headers: { "Content-Security-Policy": policy, "X-Content-Type-Options": "nosniff" }
  });
  // Firefox probes the origin root for a default icon, even under a nested mount.
  add("icon.svg", "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
  add("", "text/html", `<!doctype html><html lang="en"><meta charset="utf-8">
    <title>Two scan viewers</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="icon" href="./icon.svg"><link rel="stylesheet" href="./host.css"><script type="module" src="./host.mjs"></script>
    <input id="before" aria-label="Before">
    <section id="a" aria-label="First"><output aria-live="off"></output></section>
    <input id="note" aria-label="Note" value="abc">
    <section id="b" aria-label="Second"><output aria-live="off"></output></section>
    <input id="after" aria-label="After">`);
  add("host.css", "text/css", "section { max-width: 280px } canvas:focus { outline: 2px solid navy }");
  add("host.mjs", "text/javascript", readFileSync(new URL("./host.mjs", import.meta.url)));
  add("ramp.nii", "application/octet-stream", Buffer.from(niftiFixture([5, 5, 3], [1, 1, 1], 4,
    [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]], (i, j, k, t) => i + 10 * j + 100 * k + 1000 * t)));
  for (const dir of ["viewer", "geometry"]) {
    for (const name of readdirSync(join(dist, dir))) {
      if (name.endsWith(".mjs")) add("vendor/" + dir + "/" + name, "text/javascript", readFileSync(join(dist, dir, name)));
    }
  }
  return responses;
}
