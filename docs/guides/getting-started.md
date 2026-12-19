# Open your first scan

Try the [first image example](../../examples/consumer/index.html) in
the running guide. It creates a small four-frame NIfTI scan in your
browser. You can explore it without an account, a dataset or a GPU.

## Run the examples

If you have the offline guide, run `node serve.mjs` in its folder with
Node 24. No installation or network connection is needed. If the guide
is already running, skip ahead to the first image.

To build from GitHub, use Git, Node 24 and npm 11.

```sh
git clone --depth 1 --branch dev https://github.com/dlq/brainbrowser.git
cd brainbrowser
npm run setup
npm run docs:serve
```

Open [the first image](http://127.0.0.1:8012/examples/). Leave the
terminal running while you explore. Press Ctrl+C when finished.

1. Look for three linked slices and **Voxel 24, 24, 24 · Value 144**.
   Pick another point or focus a slice with Tab and press an arrow key.
2. Choose **Load sample** to return to the centre. **Open NIfTI** reads
   a local scalar `.nii` or `.nii.gz` file in this tab. **Close scan**
   releases the viewer.
3. In [Playback](../../examples/consumer/playback.html), drag the slider
   to frame 4. The centre value should be **192**. In
   [Findings](../../examples/consumer/findings.html), save a point, move
   elsewhere and restore it. Reloading the page clears the saved example.

The viewer provides the canvases, linked cursor and keyboard navigation.
The buttons, file picker and readout belong to the example. Choose
**Viewer source** on the first page to see how the pieces fit together.

## Install in your app

This preview ships as local npm archives. In the running guide, download
**viewer dev.48** from **Private packages** at the bottom of this page.
You can also build the same archive in `build/viewer/` by running
`npm run setup` and `npm run pack:local` in a BrainBrowser checkout.

Save the archive beside **your app's** `package.json` and run the
following command in that folder. Keep the archive available wherever
you run `npm ci` on the app.

```sh
npm install --offline --ignore-scripts ./brainbrowser-viewer-0.0.0-dev.48.tgz
```

The viewer includes geometry. Import `createViewer` from
`@brainbrowser/viewer` in a bundled app and use
`@brainbrowser/viewer/geometry` for the matching measurement functions.
For a script that only reads images and measures voxels, install the
[standalone geometry package](../../src/geometry/README.md) instead.
Both packages include TypeScript declarations and an offline reference
in `dist/api.html`.

## Choose a recipe

| Goal | Next step |
| --- | --- |
| Display a file in a page | [JavaScript](integrations.md#javascript) or [plain HTML under a nested path](embedding.md) |
| Show a measurement or build a component | [TypeScript](integrations.md#typescript), [React](integrations.md#react) or [Vue](integrations.md#vue) |
| Embed inside a host application | [Offline webview](integrations.md#offline-webviews) or [replaceable portal panel](integrations.md#replaceable-portal-panels) |
| Use another format or fix a blank view | [Supported inputs and troubleshooting](troubleshooting.md) |
| Add playback, 3D or surface interaction | [Viewer controls](../../src/viewer/README.md#controls-and-state) and [surface adapter](../../src/viewer/README.md#optional-surface-adapter) |

For a deployment, pin the archive you tested, keep its [license](../../LICENSE)
and notices, and review [migration and distribution](migration.md).
