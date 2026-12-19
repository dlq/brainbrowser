# BrainBrowser for developers

Embed a brain scan in a web application with JavaScript or TypeScript.
BrainBrowser draws linked slices and tracks the selected voxel through
space and time. Your application supplies the file and controls.

[Open the viewer →](../../examples/consumer/index.html) · [Browse examples](examples.md)

## Install the viewer

[Download the viewer](getting-started.md#install-in-your-app) and save it
beside your app's `package.json`. This private preview includes geometry
and has no runtime dependencies.

```sh
npm install --offline --ignore-scripts ./brainbrowser-viewer-0.0.0-dev.48.tgz
```

See the [quick start](getting-started.md) for building from source or
[measure a scan without a browser](../../src/geometry/README.md).

## Show a scan

Give the viewer an empty element and a local NIfTI file. The first view
shows three slices. A click in one plane updates the other two.

```js
import { createViewer } from "@brainbrowser/viewer";

export function showScan(element, file) {
  const viewer = createViewer(element);
  return {
    ready: viewer.load(file),
    close: () => viewer.dispose()
  };
}
```

Handle a rejected `ready` promise and call `close()` whenever the panel
goes away, even during loading. See the complete [JavaScript, TypeScript,
React and Vue recipes](integrations.md) or [troubleshoot a failed load](troubleshooting.md).
