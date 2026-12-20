# Open your first scan

On the public site, try the [interactive MRI preview](examples.md).
Drag the crosshair to explore three linked slices. No installation or
account is required.

## Run the examples

The values below are for the [four-frame synthetic scan](../../examples/consumer/index.html#synthetic).
It loads by default in the offline guide. To start that guide, run
`node serve.mjs` in its folder with Node 24 and open the printed address.

1. Look for three linked slices and **Voxel 24, 24, 24 · Value 144**.
   Click or drag in a slice, or focus it with Tab and press an arrow key.
2. Choose **Load sample** to return to the centre. **Open NIfTI** reads
   a local scalar `.nii` or `.nii.gz` file in this tab. **Close scan**
   releases the viewer.
3. In [Playback](../../examples/consumer/playback.html#synthetic), drag the slider
   to frame 4. The centre value should be **192**. In
   [Findings](../../examples/consumer/findings.html#synthetic), save a point, move
   elsewhere and restore it. Reloading the page clears the saved example.

The viewer provides the canvases, linked cursor and keyboard navigation.
The buttons, file picker and readout belong to the example. Choose
**Viewer source** on the first page to see how the pieces fit together.

## Install in your app

[Get the viewer archive](#get-the-viewer-archive), put the `.tgz` file beside
your app’s `package.json` and run this command from that directory.

```sh
npm install ./brainbrowser-viewer-0.0.0-dev.53.tgz
```

Import `createViewer` from `@brainbrowser/viewer` in your application.
The viewer includes TypeScript declarations, an offline reference in
`node_modules/@brainbrowser/viewer/dist/api.html` and geometry functions
at `@brainbrowser/viewer/geometry`. For an application that only measures
images, use the [standalone geometry package](../../src/geometry/README.md).

**Reinstalling and working offline.** npm saves a local `file:` dependency.
Keep the archive at the same relative path on any machine that runs
`npm ci`, including your build server. For an offline install with all
other dependencies already cached, use these flags.

```sh
npm install --offline --ignore-scripts ./brainbrowser-viewer-0.0.0-dev.53.tgz
```

**Can I use the registry or npx?** This preview is private. The public
`brainbrowser` package is an older release with a different API. The
viewer is a library with no command for [npx](https://docs.npmjs.com/cli/v11/commands/npx/)
to run. To try it without installing anything, [open the viewer](../../examples/consumer/index.html).

## Get the viewer archive

If you have the offline guide, use the **viewer** link in its footer.
If you already have the private `.tgz` file, go straight to
[Install in your app](#install-in-your-app).

To build a copy locally without Git, download the
[source ZIP](https://github.com/dlq/brainbrowser/archive/refs/heads/dev.zip)
and extract it. In the extracted folder containing `package.json`, use
Node 24 and npm 11. Setup needs network access to fetch the build tools.

```sh
npm run setup
npm run pack:local
```

Copy the `.tgz` from `build/viewer/` to your application. Use the filename
from your build if the version differs. The separate geometry archive is
in `build/geometry/`. To work on BrainBrowser itself, follow the
[contributor setup](../../CONTRIBUTING.md#set-up-a-checkout).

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
