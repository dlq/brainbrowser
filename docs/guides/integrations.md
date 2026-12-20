# Embed a scan in your application

Start with a local NIfTI `File` from a labelled file input and the
[installed viewer](installation.md#install-in-your-app). These recipes
use the same three linked slices. The host chooses the file and renders
the controls. BrainBrowser adds its own child to an empty element and
handles drawing and navigation inside it.

Choose [JavaScript](#javascript), [TypeScript](#typescript),
[React](#react), [Vue](#vue), a [webview](#offline-webviews) or a
[portal](#replaceable-portal-panels). Mount in the browser once the
element exists. Each recipe lets you close a panel during a read.

## Start a new project

Save the [starter script](../../scripts/starters.mjs) as `starter.mjs` in
the same folder as the [private viewer archive](installation.md#get-the-viewer-archive).
On the website, use **Save link as**. If you have a checkout, you can
run `node /path/to/brainbrowser/scripts/starters.mjs html` from the
archive folder instead of downloading the script.

The script generates only source files. It uses Node 24, makes no network
requests and refuses to overwrite a project. These commands create the
[first viewer](first-viewer.md) with no bundler. Use npm 11 and Python 3.

```sh
node starter.mjs html
cd brainbrowser-html
npm install --offline --ignore-scripts
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

For a framework app, choose `react`, `vue` or `typescript` in place of
`html` in both the command and the directory name. These projects use
esbuild to bundle the host code. Their first installation fetches the
build tools and framework from npm. For example, to try the React component
below, run these commands from the folder containing the archive.

```sh
node starter.mjs react
cd brainbrowser-react
npm install --ignore-scripts
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

Open the [local app](http://127.0.0.1:8000/), choose a NIfTI file and
check that the arrow keys move the crosshair. Select another file, then
choose **Close scan**. Each starter uses the exact component or page from
these guides. TypeScript transpilation during a build does not check types.

Keep the archive in the parent directory for future installs. If your
archive has a different version, update the filename in `package.json`
before installing. Keep `package-lock.json` for `npm ci`.
Rebuild after editing the source. Serve
only `site/`, keeping private archives out of the server root. These
projects are for local evaluation. Before distributing a build, review
the [source and license requirements](support.md#source-and-license).

## JavaScript

Save this module as `scan.js` in an app with a bundler. Call `mount` when
the user chooses a file. It returns a function you can call right away,
even while the first image is loading.

```js
import { createViewer } from "@brainbrowser/viewer";

export function mount(host, file, status) {
  const viewer = createViewer(host);
  status.textContent = "Loading…";
  viewer.load(file).then(
    () => { if (!viewer.disposed) status.textContent = ""; },
    () => { if (!viewer.disposed) status.textContent = "Could not open this scan."; }
  );
  return () => {
    viewer.dispose();
    status.textContent = "";
  };
}
```

Add this markup to your page. Give the panel a stable name and the
load messages their own status region.

```html
<label>Open NIfTI <input type="file" id="file" accept=".nii,.nii.gz"></label>
<button type="button" id="close" disabled>Close scan</button>
<p role="status" id="status"></p>
<section id="viewer" aria-label="Brain scan"></section>
```

In the page's entry module, `main.js`, wire the file picker to the
panel. Save this module beside `scan.js`.

```javascript
import { mount } from "./scan.js";

const input = document.querySelector("#file");
const closeButton = document.querySelector("#close");
const host = document.querySelector("#viewer");
const status = document.querySelector("#status");
let close;

input.addEventListener("change", () => {
  const file = input.files[0];
  if (!file) return;
  input.value = "";
  close?.();
  close = mount(host, file, status);
  closeButton.disabled = false;
});
closeButton.addEventListener("click", () => {
  close?.();
  close = undefined;
  closeButton.disabled = true;
  input.focus();
});
window.addEventListener("pagehide", event => {
  if (!event.persisted) close?.();
});
```

Without a bundler, serve the installed `dist/` tree intact over HTTP.
For example, copy its contents into `vendor/` beside `scan.js`, change the
first import to `"./vendor/viewer/index.mjs"` and load the page entry
with `<script type="module" src="./main.js"></script>`. The
[two-panel example](embedding.md) includes a content security policy.

## TypeScript

For live measurements, add `<output aria-live="off"></output>` beside the
panel and pass it as the fourth argument. The viewer already announces
keyboard selections. A separate readout keeps the panel name stable
and avoids announcing every playback frame.

```ts
import { createViewer, type Selection } from "@brainbrowser/viewer";

export function mount(host: HTMLElement, file: File, status: HTMLElement, output?: HTMLOutputElement) {
  const viewer = createViewer(host);
  const off = viewer.on("selection", ({ frame, value }: Selection) => {
    if (output) output.value = `Frame ${frame + 1} · Value ${value ?? "unavailable"}`;
  });
  status.textContent = "Loading…";
  viewer.load(file).then(
    () => { if (!viewer.disposed) status.textContent = ""; },
    () => {
      if (viewer.disposed) return;
      if (output) output.value = "";
      status.textContent = "Could not open this scan.";
    }
  );
  return () => {
    off();
    viewer.dispose();
    if (output) output.value = "";
    status.textContent = "";
  };
}
```

Use `DOM` types and `bundler` or `NodeNext` module resolution. Frame zero
appears as frame 1 here. A measured zero remains visible. A missing
sample displays as unavailable.

## React

Save as `Scan.tsx` with the automatic JSX runtime. Render
`<Scan file={file} />` while a file is selected. The effect owns a single
viewer and releases it when the file changes or the component unmounts.

```tsx
import { useEffect, useRef, useState } from "react";
import { createViewer } from "@brainbrowser/viewer";

export function Scan({ file }: { file: File }) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!host.current) return;
    const viewer = createViewer(host.current);
    setStatus("Loading…");
    viewer.load(file).then(
      () => { if (!viewer.disposed) setStatus(""); },
      () => { if (!viewer.disposed) setStatus("Could not open this scan."); }
    );
    return () => viewer.dispose();
  }, [file]);

  return (
    <section aria-label="Brain scan">
      <p role="status">{status}</p>
      <div ref={host} />
    </section>
  );
}
```

Pass the same `File` object across unrelated renders. The disposal guard
keeps an earlier read from updating the current panel, including when
development Strict Mode runs the effect again.

## Vue

Save as `Scan.vue` in a Vue 3 app. Render
`<Scan v-if="file" :file="file" />`. The effect runs after the DOM update
and registers its cleanup before the load completes.

```vue
<script setup lang="ts">
import { ref, watchPostEffect } from "vue";
import { createViewer } from "@brainbrowser/viewer";

const props = defineProps<{ file: File }>();
const host = ref<HTMLDivElement | null>(null);
const status = ref("");

watchPostEffect(onCleanup => {
  if (!host.value) return;
  const viewer = createViewer(host.value);
  onCleanup(() => viewer.dispose());
  status.value = "Loading…";
  viewer.load(props.file).then(
    () => { if (!viewer.disposed) status.value = ""; },
    () => { if (!viewer.disposed) status.value = "Could not open this scan."; }
  );
});
</script>

<template>
  <section aria-label="Brain scan">
    <p role="status">{{ status }}</p>
    <div ref="host"></div>
  </section>
</template>
```

## Offline webviews

Bundle the viewer with the extension. Keep all of `dist/`, including
geometry and the dynamically imported 3D module. In a VS Code webview,
the [test extension](../../test/vscode/tests.cjs) uses this sequence.

1. Allow the extension's script and package directories in
   `localResourceRoots`. Convert the entry URLs with `asWebviewUri`.
2. Load an external script with a nonce. Let the webview import the viewer
   from that local resource origin. Use the example's content security
   policy when all image bytes arrive by message.
3. Have the extension authorize the scan. Send an opaque revision and
   bounded byte ranges. Check the revision, request ID and bounds before
   replying. Cancel pending reads when the panel closes.

See the [offline webview check](webview.md) to exercise the packaged
viewer in an editor.

## Replaceable portal panels

Give each panel its own element, controller and cleanup function. On a
fragment replacement, call the old cleanup before mounting the new panel.
A page-wide unload event misses replacements within the document. Hiding
a panel can preserve its viewer if the data is still authorized.

For a remote scan, pass a callback to
[`viewer.load`](../../src/viewer/README.md#input-and-ownership) and forward
its signal to `fetch`. Keep access checks and credentials in the host.
The [portal recipe](portal.md#ownership) also handles duplicate content
events and silently removed nodes.

Try the [playback example](../../examples/consumer/playback.html) to add a
frame slider or the [findings example](../../examples/consumer/findings.html)
to reopen a measurement. For a blank viewer or an unexpected value, see
[troubleshooting](troubleshooting.md).
