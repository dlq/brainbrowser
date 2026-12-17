// SPDX-License-Identifier: AGPL-3.0-or-later
// The runner serves this host and only the modules in the installed tarball.
import { createViewer } from "./vendor/viewer/index.mjs";

const bytes = new Uint8Array(await (await fetch("./ramp.nii")).arrayBuffer());
const errors = [];

async function mount(id, colorMap, convention) {
  const host = document.getElementById(id);
  const output = host.querySelector("output");
  const viewer = createViewer(host, { display: { layout: "axial", colorMap, convention, window: [0, 255] } });
  const lifetime = new AbortController();
  const off = viewer.on("selection", point => { output.value = String(point.value); });
  viewer.on("error", event => errors.push(event.stage));
  const source = {
    size: bytes.length,
    async read(offset, length, signal) {
      if (source.hold) {
        source.hold = false;
        // Keep the request alive until explicitly released, even after
        // cancellation, to reproduce a host transport returning late.
        source.signal = signal;
        await new Promise(resolve => { source.release = resolve; });
      }
      return bytes.slice(offset, offset + length);
    }
  };
  await viewer.load(source, { mode: "paged", signal: lifetime.signal, maxBytes: 704, chunkBytes: 160 });
  return { viewer, source, lifetime, off };
}

const primary = () => mount("a", "gray", "neurological");
const [a, b] = await Promise.all([primary(), mount("b", "hot", "radiological")]);
window.embedding = { a, b, primary, errors };
