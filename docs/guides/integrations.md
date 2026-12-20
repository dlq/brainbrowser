# Embed a scan in your application

Your app supplies a file picker and an empty panel. BrainBrowser draws
three linked slices in the panel. Try a starter below, or add the
[installed viewer](installation.md#install-in-your-app) to an existing
[JavaScript](#javascript), [TypeScript](#typescript), [React](#react)
or [Vue](#vue) app, a [webview](#offline-webviews) or a
[portal](#replaceable-portal-panels).

## Start a new project

Build a local viewer and open a synthetic scan with a known centre
value. You’ll need **Node 24**, **npm 11**, **Python 3** for the local
server and a [private viewer archive](installation.md#get-the-viewer-archive).

[Download starter.mjs](../../scripts/starters.mjs)

Save the script beside `brainbrowser-viewer-0.0.0-dev.53.tgz`. The
script creates a new folder on your computer and leaves existing
projects alone. It makes no network requests. The plain HTML project
installs offline. The other projects fetch their build tools from npm.

Run the commands for one project in the folder with both files.

**Plain HTML**

```sh
node starter.mjs html
cd brainbrowser-html
npm install --offline --ignore-scripts
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

**TypeScript**

```sh
node starter.mjs typescript
cd brainbrowser-typescript
npm install --ignore-scripts
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

**React**

```sh
node starter.mjs react
cd brainbrowser-react
npm install --ignore-scripts
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

**Vue**

```sh
node starter.mjs vue
cd brainbrowser-vue
npm install --ignore-scripts
npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
```

1. Open the [local app](http://127.0.0.1:8000/). Choose **Open NIfTI**
   and select `sample.nii` in the new project folder.
2. Check that three slices appear. The centre voxel (24, 24, 24) has
   value **144** in the first frame. The [TypeScript starter](#typescript)
   shows this reading below the slices.
3. Focus a slice and use the arrow keys. Watch the crosshair move in
   the other slices. Choose **Close scan** to remove all three.

### Edit the app

Start with [`index.html`](first-viewer.md), [`scan.ts`](#typescript),
[`Scan.tsx`](#react) or [`Scan.vue`](#vue). Run `npm run build` after
each edit and reload the page. The bundled projects use esbuild, which
transpiles TypeScript without checking types.

Keep the archive in the parent folder for future installs and keep
`package-lock.json` for `npm ci`. If your archive version differs,
update its filename in `package.json` before running `npm install`.
Serve only `site/` so the archive stays private. Before distributing
a build, review the [source and license requirements](support.md#source-and-license).

If you’re reading the Markdown in a source checkout, run
`node /path/to/brainbrowser/scripts/starters.mjs html` from the archive
folder for the [HTML starter](first-viewer.md). The downloadable script
in the built guides is self-contained.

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
