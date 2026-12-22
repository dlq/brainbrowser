# Install the viewer with npm

You can [open a scan](getting-started.md) without installing anything.
To embed BrainBrowser, get the viewer archive below. It includes
TypeScript declarations and geometry.

- **New project** — [Generate a working app and test scan](integrations.md#start-a-new-project)
  with plain HTML, TypeScript, React or Vue.
- **Existing app** — [Install the archive with npm](#install-in-your-app).
- **Measurements without a browser** — Use the [geometry package](../../src/geometry/README.md).

## Get the viewer archive

The modern viewer is a **private preview**. The public `brainbrowser`
package on npm has an older API. The viewer is a library and has no
command for `npx` to run.

- **Already have the private package?** Use the `.tgz` file you received.
- **Using the offline guide?** Download **viewer** from the footer.
- **Starting from the public site?** [Build the archive from source](#build-the-archive-from-source).
  You can use the source ZIP without Git.

## Install in your app

Place the archive beside your app’s `package.json`. In that folder run
the following command, adjusting the filename to the version you have.

```sh
npm install ./brainbrowser-viewer-0.0.0-dev.62.tgz
```

[Build your first viewer](first-viewer.md) or [choose a recipe](#choose-a-recipe).
Import `createViewer` from `@brainbrowser/viewer`. Use
`@brainbrowser/viewer/geometry` for measurements in the same app.

npm records a local `file:` dependency. Keep the archive at the same
relative path anywhere you run `npm ci`, including on a build server.
For an offline install with the app’s other dependencies already cached,
use the following command.

```sh
npm install --offline --ignore-scripts ./brainbrowser-viewer-0.0.0-dev.62.tgz
```

## Build the archive from source

Download the [source ZIP](https://github.com/dlq/brainbrowser/archive/refs/heads/dev.zip)
and extract it. In the folder containing BrainBrowser’s `package.json`,
use Node 24 and npm 11. Setup needs network access to fetch the build tools.

```sh
npm run setup
npm run pack:local
```

Copy the `.tgz` file from `build/viewer/` to the folder with
[the starter script](integrations.md#start-a-new-project) or
[install it in your app](#install-in-your-app). The separate geometry
archive is in `build/geometry/`. To work on BrainBrowser itself, see
[Contributing](project.md).

## Verify an installation

In an app, open the [first viewer](first-viewer.md) and check that
closing a scan removes its canvases. The installed API reference is
at `node_modules/@brainbrowser/viewer/dist/api.html`.

To verify the offline guide, run `node serve.mjs` in its folder with
Node 24 and open the printed address. These checks use the four-frame
synthetic image. The links also select it on the public site.

1. In the [file viewer](../../examples/consumer/index.html#synthetic),
   check that voxel `(24, 24, 24)` has value **144**.
2. In [Playback](../../examples/consumer/playback.html#synthetic), drag
   the slider to frame 4 (API index 3). The centre value should be **192**.
3. In [Findings](../../examples/consumer/findings.html#synthetic), save
   a point, move elsewhere and restore it. Reloading clears the saved example.

## Choose a recipe

| Goal | Next step |
| --- | --- |
| Display a file | [First viewer](first-viewer.md) or [plain HTML and a content security policy](embedding.md) |
| Use a bundler or framework | [JavaScript](integrations.md#javascript), [TypeScript](integrations.md#typescript), [React](integrations.md#react) or [Vue](integrations.md#vue) |
| Integrate into a host | [Editor webviews](webview.md) or [research portals](portal.md) |
| Check an import or plan a deployment | [API support and licence](support.md), [lifecycle](../../src/viewer/README.md#mount-and-unmount) and [migration](migration.md) |
