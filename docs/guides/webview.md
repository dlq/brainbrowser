# Embedding in a VS Code webview

The [test extension](../../test/vscode/tests.cjs) opens an empty panel in
an isolated editor and uses an offline installation of the viewer tarball.
It has no workspace dependency. BIDS Explorer and CBRAIN stay independent.
See the VS Code guides on [testing extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
and [webview resources and security](https://code.visualstudio.com/api/extension-guides/webview).

## Run the integration check

After `npm ci --prefix test --ignore-scripts`, select one of these commands.
The version selector downloads the editor into temporary storage. The
executable selector uses an installed desktop binary.

```sh
BB_VSCODE_VERSION=1.96.0 npm run test:vscode --prefix test
BB_VSCODE_VERSION=stable npm run test:vscode --prefix test
BB_VSCODE_EXECUTABLE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" npm run test:vscode --prefix test
```

Linux runners need a display, for example `xvfb-run -a npm run test:vscode --prefix test`
with the version set in the environment. The [CI matrix](../../.github/workflows/webview.yml)
runs both editor versions on Linux, Windows and macOS. A run succeeds only
if the extension writes verified results and the editor exits successfully.
The temporary profile, test extension and offline installation are removed
after the run. Keep the normal Electron sandbox enabled.

## Host boundary

1. Package the viewer's entire `dist` tree with the extension. Preserve
   relative imports between `viewer` and `geometry`. Permit only the
   distribution and panel assets in `localResourceRoots`. Map entry points
   with `asWebviewUri`. Allow the panel's resource origin and a fresh script
   nonce in the content security policy. This test denies network fetches
   and workers in the panel.
2. Start the [panel module](../../test/vscode/web.js), register the message
   receiver and send a ready message. Keep the VS Code API private. Exchange
   bounded image bytes or request specific byte ranges by opaque snapshot
   and generation IDs. The test sends a single synthetic ArrayBuffer.
   Production hosts must validate messages, resource access, request
   size and stale responses. Keep paths and credentials outside the panel.
3. Mount, load, select, render and capture with the [viewer API](../../src/viewer/README.md).
   Dispose the viewer when the page is torn down. Cancel host reads on panel
   disposal and recreate the view from a validated state and matching image
   revision after a reload. Avoid saving image bytes in editor state.

The fixture maps world `[4,22,42]` mm to stored `[1,2,3]` and RAS
`[4,1,3]`. The extension checks all four values, a PNG, three slice
panels plus an optional GPU panel, the restored value 3321, an empty
container on disposal and zero observed CSP violations. Real host policies,
large IPC payloads and remote extension sessions require separate checks.
