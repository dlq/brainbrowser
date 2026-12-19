# Embed the viewer under a nested path

The [viewer package](../../src/viewer/README.md) contains both the DOM viewer
and its geometry modules. This example uses two independent 2D mounts and
one local file. The host chooses the file, owns the controls and closes the
mounts. No application-specific API is required.

Use [portable findings](../../src/viewer/README.md#portable-findings) to
exchange a verified voxel, frame, display settings and note between hosts.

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
npm install --offline --ignore-scripts /path/to/brainbrowser/build/viewer/brainbrowser-viewer-0.0.0-dev.42.tgz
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
<section id="left" aria-label="Neurological"><output aria-live="off"></output></section>
<section id="right" aria-label="Radiological"><output aria-live="off"></output></section>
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

Each mount has a polite status region for keyboard selections. The example
sets `aria-live="off"` on host outputs so a changed value doesn't trigger a
second announcement or queue one per frame during playback. Keep each
host section's accessible name stable. The optional 3D panel also supports
[keyboard picks](../../src/viewer/README.md#keyboard-controls). If a mode
change hides the focused slice, focus moves to the volume. Turning 3D off
or losing its graphics context returns focus to a visible slice. A host
control outside the viewer keeps focus during a mode change.

An input event moves a native slider before the viewer draws the frame.
Update its value and accessible text on `selection`. If `setFrame` fails,
return the thumb to `viewer.selection.frame` in the host's numbering and
clear the warning on a successful retry. Ignore superseded requests
(`AbortError`). If recovery fails, the viewer emits a load error and
clears the image. Disable the slider and clear the host readouts too.

When several 2D canvases report context loss, the viewer waits for the
last panel to recover before repainting the grid. [PNG export](../../test/verify-playback.mjs)
rejects while a panel is blank. From dev.41, a frame or layer edit that
needs a lost panel rejects and preserves the prior selection. Retry after
recovery. With dev.40 an edit during recovery can also clear the scan.
From dev.42 a [linked 3D pick](../../test/verify-embedding.mjs) that
needs a lost panel keeps the existing selection and reports a retry
in the 3D status region. Direct calls to `setPosition` still throw.
On a `load` error, reload the scan before retrying.

## Size the 3D panel

When enabling a 3D view, constrain the panel in the host stylesheet.
The viewer fits its canvas to the panel and uses the same area for
pointer picks and the keyboard target. For example, this rule gives
one mount a square panel up to 36 rem wide.

```css
#left .brainbrowser-volume {
  width: min(100%, 36rem);
  aspect-ratio: 1;
  margin-inline: auto;
}
```

With only a width, the panel defaults to a 2:1 ratio. Avoid forcing a
different size on the canvas inside it with `!important`.

## Verify the package in a browser

The [embedding test](../../test/verify-embedding.mjs) packs the current
viewer in a temporary tree, installs the tarball offline and serves only
the installed modules and a synthetic fixture through Playwright's local
request handler. It checks keyboard focus, touch, 1× and 2× display scales,
reduced motion, two colour maps, simultaneous playback, cancellation and
remounting while a stale read is still pending. A 5 × 5 × 3 ramp gives a
centre value of 122 in frame zero and 3122 in frame three.

The tests check named regions, keyboard focus and the selected voxel
readout in all three Playwright engines. In Chromium they also query
the [browser accessibility tree](../../test/verify-accessibility.mjs)
for the computed names, descriptions, shortcuts, focus, live region
properties, slider bounds and announcement text. These checks include
the remounted Lightbox and final removal of the host controls.

On macOS the optional [native accessibility check](../../test/accessibility/README.md)
examines the installed viewer through the platform APIs in a separate
WKWebView. It covers panel focus, registered values, slider notifications
and disposal while the host window is inactive. The test requires existing
accessibility permission. It leaves system settings unchanged.

For a physical screen reader trial, open the [viewer demo](http://127.0.0.1:8011/viewer/)
with the synthetic sample and record the browser, operating system and
assistive software versions.

1. Tab to the axial plane. Check that its name, directions and controls are
   readable. The initial zero-based stored voxel is 40, 48, 36 with value
   136. Press Right once and check that only the focus view reports the
   new voxel, 41, 48, 36.
2. Tab across the remaining planes. If 3D is available, press Enter on the
   volume, move the ring with arrows, press Escape and check that Tab exits.
3. Change to Lightbox and confirm one Tab stop. Use Page Down to reach the
   next tile. Play several frames and check for unwanted announcements.
   Confirm the frame slider still reports the displayed frame on focus.
4. Open Voxel signal, focus its slider and press Home, Right and End.
   Compare the frame number with the native range after each change.
   Both controls count from one. The underlying viewer API counts from zero.

Record what was actually spoken, including missing or duplicate messages.
The automated checks cannot establish that a particular screen reader
speaks every update or passes each shortcut to the canvas.

Run the [browser tests](../../test/README.md#command-line) for Chromium,
Firefox or WebKit. To check a specific browser and graphics device
without WebDriver, run this from the checkout root after setup.

```sh
node test/safari.mjs --local
```

Open the printed loopback URL in the target browser within two minutes.
The page runs the synthetic test, sends its result back to that local
process and can then be closed. No browser automation permission is
needed. Compare the viewer archive hash with the [private build](../../PLANS.md#current-phase--stabilize-the-private-build).
Keep the reported browser, pixel and pick values with the OS, GPU and
driver details. This mode requires WebGL2. The five-voxel ray should
give RGB (253, 253, 253) within one level. A simulated slice context
loss should keep value 122. After restoration the same pick selects 102.

For an automated Safari run on a Mac already configured for WebDriver,
use the default command.

```sh
node test/safari.mjs
```

The [browser workflow](../../.github/workflows/browser-tests.yml) uses
[Apple's WebDriver setup](https://developer.apple.com/documentation/safari-developer-tools/macos-enabling-webdriver)
only inside its disposable GitHub-hosted macOS VM. The local command
requires an existing opt-in.

The Safari command starts its own local driver and serves only a synthetic
case on a temporary loopback port. It checks registered labels, mirrored
picks, keyboard and slider readouts, PNG pixels, plain session restore and
disposal. It transfers a paged finding between mounts and checks that a
changed value cannot publish the wrong frame. A known five-voxel ray verifies WebGL2 when available. If volume
setup fails, a separate canvas must also lack a WebGL2 context or fail to
compile a minimal shader. In that case the check requires slice fallback
and records 3D as unverified. It leaves automation preferences
unchanged. For a 3D release check on target hardware, run
`BB_REQUIRE_WEBGL2=1 node test/safari.mjs`. This fails if Safari can
only display slices. Exit code 2 means Safari or a session was unavailable.
Treat that result as untested. A successful WebKit run is separate evidence.
Exercise the target host's permissions, focus order and screen reader
independently before deployment.
