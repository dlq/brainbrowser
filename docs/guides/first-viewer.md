# Build your first BrainBrowser viewer

This example opens a local NIfTI scan in a plain HTML page. Your page
supplies the file picker, status message and **Close scan** button.
BrainBrowser draws three linked slices and handles navigation. If your
app already uses a bundler, see the [integration recipes](integrations.md).

<!-- MRI preview -->

## Prepare the page

To generate this page and a local build script automatically, use the
[HTML starter](integrations.md#start-a-new-project). To set it up manually,
follow the steps below.

[Install the viewer](installation.md) and copy the contents of
`node_modules/@brainbrowser/viewer/dist/` into a folder named `vendor/`.
Keep `vendor/viewer/` and `vendor/geometry/` together. Save this complete
page as `index.html` beside `vendor/`.

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open a scan</title>

<h1>Open a scan</h1>
<p>Choose a .nii or .nii.gz file. It stays in this tab.</p>
<label>Open NIfTI <input id="file" type="file" accept=".nii,.nii.gz"></label>
<button id="close" disabled>Close scan</button>
<p id="status" role="status"></p>
<section id="viewer" aria-label="Brain scan"></section>

<script type="module">
  import { createViewer } from "./vendor/viewer/index.mjs";

  const input = document.querySelector("#file");
  const host = document.querySelector("#viewer");
  const status = document.querySelector("#status");
  const close = document.querySelector("#close");
  let viewer;

  function closeScan() {
    viewer?.dispose();
    viewer = undefined;
    status.textContent = "";
    close.disabled = true;
  }

  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = "";
    closeScan();
    const current = createViewer(host);
    viewer = current;
    close.disabled = false;
    status.textContent = "Opening scan…";
    try {
      await current.load(file);
      if (!current.disposed) status.textContent = "Scan ready";
    } catch {
      if (current.disposed) return;
      closeScan();
      status.textContent = "Could not open this file. Try another NIfTI.";
    }
  };
  close.onclick = () => {
    closeScan();
    input.focus();
  };
  window.addEventListener("pagehide", event => {
    if (!event.persisted) closeScan();
  });
</script>
</html>
```

## Try the result

Serve this folder over HTTP with your development server. For example,
with Python 3 installed, run this command in the folder containing
`index.html` and `vendor/`.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open the [local page](http://127.0.0.1:8000/), select a scalar `.nii` or
`.nii.gz` file and click a slice. All three views should follow your
selection. To try it without building a page, [open the file viewer](../../examples/consumer/index.html).

## Replace or close a scan

Open a second file, then choose **Close scan**. The first viewer is
disposed before the next one mounts. Closing during a read cancels it.
The `disposed` checks prevent a late result from overwriting the new status.

For more on disposal, see [Mount and unmount](../../src/viewer/README.md#mount-and-unmount).
Use [selection events](integrations.md#typescript) to display values.
For a deployed app, review [load and render errors](troubleshooting.md),
[content security policy](embedding.md#serve-the-page) and
[source and license](support.md#source-and-license).
