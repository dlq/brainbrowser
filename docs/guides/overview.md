# BrainBrowser for developers

Embed a brain scan in a web application with JavaScript or TypeScript.
BrainBrowser draws linked slices and tracks the selected voxel through
space and time. Your application supplies the file and controls.

[Open the viewer →](../../examples/consumer/index.html) · [Browse examples](examples.md)

## Install the viewer

The viewer is a private preview. [Get the viewer archive](getting-started.md#get-the-viewer-archive)
and save it beside your app’s `package.json`. Run this command in that folder.

```sh
npm install ./brainbrowser-viewer-0.0.0-dev.50.tgz
```

The package includes TypeScript declarations and geometry.
[Install offline](getting-started.md#install-in-your-app) or
[measure a scan without a browser](../../src/geometry/README.md).

## Show a scan

Give the viewer an empty element and a local NIfTI file. The first view
shows three slices. Click or drag in one plane to update the other two.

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
