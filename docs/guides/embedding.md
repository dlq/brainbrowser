# Embed the viewer under a nested path

The [viewer package](../../src/viewer/README.md) contains both the DOM viewer
and its geometry modules. This example uses two independent 2D mounts and
one local file. The host chooses the file, owns the controls and closes the
mounts. No application-specific API is required.

## Install the private package

Run these commands in a BrainBrowser checkout with the
[development tools](../../test/README.md#command-line) installed.

```sh
npm run setup
npm run pack:local --prefix src/viewer
```

In a separate host project, install the resulting archive. Adjust the
checkout path and package version for the build you want to test.

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser/build/viewer/brainbrowser-viewer-0.0.0-dev.1.tgz
```

Bundlers can import `createViewer` from `@brainbrowser/viewer`. For plain
HTML, publish the contents of `node_modules/@brainbrowser/viewer/dist/`
under the host's `vendor/` directory. Keep `vendor/viewer/` and
`vendor/geometry/` side by side and serve `.mjs` as `text/javascript`.
Keep the package notices with the deployment.

## Serve the page

For a page at `/portal/tools/scan/`, put `index.html`, `host.mjs` and
`vendor/` inside that directory. This example uses an external module and
relative URLs. A compatible HTTP response header is

```http
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; worker-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
```

This policy allows same-origin modules, icons and data and blocks embedding the
page in a frame. A host that uses frames needs its own trusted ancestor
policy. The slice viewer needs no worker, external stylesheet or CDN.

Save the following as `index.html`.

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Two views of a local scan</title>
<label>Uncompressed NIfTI <input type="file" id="file" accept=".nii"></label>
<button id="close" type="button">Close scan</button>
<p role="status" id="status"></p>
<section id="left" aria-label="Neurological"><output></output></section>
<section id="right" aria-label="Radiological"><output></output></section>
<script type="module" src="./host.mjs"></script>
</html>
```

Save this module as `host.mjs`. Each viewer receives its own navigation
state. The shared signal lets the host cancel both reads when the user
closes the scan or picks another file.

```js
import { createViewer } from "./vendor/viewer/index.mjs";

const file = document.querySelector("#file");
const status = document.querySelector("#status");
let active;

function closeScan() {
  if (!active) return;
  active.abort();
  active = undefined;
  status.textContent = "";
}

async function mount(id, convention, source, signal) {
  const host = document.getElementById(id);
  const output = host.querySelector("output");
  const viewer = createViewer(host, { display: { layout: "axial", convention } });
  const off = viewer.on("selection", point => {
    output.value = "Voxel " + point.storedVoxel.join(", ") +
      " · value " + (point.value ?? "unavailable");
  });
  signal.addEventListener("abort", () => {
    off();
    viewer.dispose();
    output.value = "";
  }, { once: true });
  await viewer.load(source, { mode: "paged", signal });
}

file.addEventListener("change", async () => {
  const source = file.files[0];
  if (!source) return;
  closeScan();
  file.value = "";
  active = new AbortController();
  const { signal } = active;
  try {
    await Promise.all([
      mount("left", "neurological", source, signal),
      mount("right", "radiological", source, signal)
    ]);
  } catch {
    if (signal.aborted) return;
    closeScan();
    status.textContent = "Could not load the scan.";
  }
});

document.querySelector("#close").addEventListener("click", closeScan);
window.addEventListener("pagehide", closeScan);
```

Use Tab to reach a slice, then arrow keys to move its cursor. A click or
tap selects a voxel. When the transform is absent or ambiguous, the tiles
show stored axes. In that case the display convention cannot establish
anatomical left and right. Paged access requires an uncompressed source
and enough memory for a frame. Use sequential loading for gzip.

## Verify the package in a browser

The [embedding test](../../test/verify-embedding.mjs) packs the current
viewer in a temporary tree, installs the tarball offline and serves only
the installed modules and a synthetic fixture through Playwright's local
request handler. It checks keyboard focus, touch, 1× and 2× display scales,
reduced motion, two colour maps, simultaneous playback, cancellation and
remounting while a stale read is still pending. A 5 × 5 × 3 ramp gives a
centre value of 122 in frame zero and 3122 in frame three.

Run the [browser tests](../../test/README.md#command-line) for Chromium,
Firefox or WebKit. To check the installed Safari browser separately on a
Mac already configured for WebDriver, run the optional smoke from the
checkout root.

```sh
node test/safari.mjs
```

The [browser workflow](../../.github/workflows/browser-tests.yml) uses
[Apple's WebDriver setup](https://developer.apple.com/documentation/safari-developer-tools/macos-enabling-webdriver)
only inside its disposable GitHub-hosted macOS VM. The local command
requires an existing opt-in.

The Safari command starts its own local driver and serves only a synthetic
case on a temporary loopback port. It checks the mounted package, known
voxel values, PNG export and disposal. It leaves automation preferences
unchanged. Exit code 2 means Safari or a session was unavailable. Treat
that result as untested. A successful WebKit run is separate evidence.
Exercise the target host's permissions, focus order and screen reader
independently before deployment.
