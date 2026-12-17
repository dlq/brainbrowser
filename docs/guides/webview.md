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

Supply `BB_EXPLORER_SOURCE` for the optional [Explorer trial](../../test/explorer/README.md#installed-editor-trial).
It adds the original preview manager, Imaging sidebar, synthetic metadata
and local file reads to the disposable test extension.

Linux runners need a display, for example `xvfb-run -a npm run test:vscode --prefix test`
with the version set in the environment. The [CI matrix](../../.github/workflows/webview.yml)
runs both editor versions on Linux, Windows and macOS. A run succeeds only
if the extension writes verified results and the editor exits successfully.
The temporary profile, test extension and offline installation are removed
after the run. Keep the normal Electron sandbox enabled.

## Check a remote workspace over loopback

The [remote runner](../../test/vscode/remote.mjs) uses a matched VSCodium
desktop and Code OSS remote extension host. The two processes communicate
over a token-authenticated WebSocket bound to `127.0.0.1` on a random port.
Both use disposable directories. Only the temporary
[UI resolver](../../test/vscode/resolver.cjs) uses the proposed resolver API.
The viewer and test extension use the regular webview API.

On Linux x64 with Xvfb, run the same script as CI. It downloads the
[1.143.17232 release](https://github.com/VSCodium/vscodium/releases/tag/1.143.17232)
and verifies each archive's pinned SHA-256 before extraction.

```sh
bash test/vscode/loopback-linux.sh
```

With a matching pair already extracted, specify the desktop executable
and the directory containing the server's `node` and `out/server-main.js`.
For example, these are the paths for macOS arm64 with the release's desktop
zip and `vscodium-reh-web-darwin-arm64` tarball unpacked into separate folders.

```sh
BB_VSCODE_EXECUTABLE="$PWD/desktop/VSCodium.app/Contents/MacOS/VSCodium" \
BB_CODE_OSS_SERVER="$PWD/server" npm run test:vscode --prefix test
```

The [workspace extension](https://code.visualstudio.com/api/advanced-topics/extension-host)
must observe the test authority and an environment marker set only on the
server. Both mapped script URLs must be remote resources. A local fallback
fails the test. This exercises the remote extension and resource protocols
on one machine. Check the intended Microsoft Remote or other deployment
separately for network latency, authentication and workspace policies.

## Stream a public scan through the extension

Set `BB_VSCODE_HTTPS=1` to extend the offline check. These commands
exercise the installed editor on macOS and the remote fixture on Linux
respectively. The remote CI job enables this check on pushes and manual
runs. Pull requests use synthetic data.

```sh
BB_VSCODE_HTTPS=1 BB_VSCODE_EXECUTABLE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" npm run test:vscode --prefix test
BB_VSCODE_HTTPS=1 bash test/vscode/loopback-linux.sh
```

The [workspace extension](../../test/vscode/transfer.cjs) fetches one
[pinned public diffusion series](benchmark-remote.md#live-https-transfer)
over HTTPS without credentials or redirects. Only the extension has the
URL. Each trial uses a new opaque snapshot ID. The panel requests one
sequential block of up to 256 KiB at a time. The extension verifies the
63,083,964-byte compressed response and its SHA-256 before sending the
last block. It stages one block plus the current transport chunk. That
limit excludes network buffers, message copies and the decoded image.
[Offline tests](../../test/vscode-transfer.test.mjs) cover overlapping
requests, late replies and invalid tails.

The [panel](../../test/vscode/stream.mjs) checks the first axial pixel
and cancels during preview. It must withdraw the selection and canvas.
A fresh load must display the provisional pixel during transfer, recover
the stored voxel `[47,63,34]` and its world position, match the NiBabel
digest for all 72 samples and redraw 24 selected frames in reverse order.
Each trial must leave the container empty with no pending reads.

Report the panel's header, preview, visible and ready times separately
from the extension's response and end-of-stream times. Each process uses
its own clock. Visible and seek times include two animation callbacks
and approximate display latency. Cancellation time ends when the viewer
rejects the load. The remote trial uses a real HTTPS connection from
the extension and a loopback link to the UI. Repeat on the deployed link
with host-specific policies before using the timings for capacity planning.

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
   and request IDs. For the synthetic image the extension rejects an unexpected snapshot,
   nonsequential ID, out-of-bounds offset or request larger than 280 bytes.
   The panel removes its reply listener on completion or abort. Keep paths
   and credentials outside the panel.
3. Mount, load, select, render and capture with the [viewer API](../../src/viewer/README.md).
   Dispose the viewer when the page is torn down. Cancel host reads on panel
   disposal and recreate the view from a validated state and matching image
   revision after a reload. Avoid saving image bytes in editor state.

The 1,472-byte fixture reaches its first frame with exactly 632 bytes
transferred, including the 352-byte header region. The extension checks
world `[4,22,42]` mm, stored `[1,2,3]`, RAS `[4,1,3]`, all four time
samples, three slice panels and an optional GPU panel. Two axial PNG
pixels must decode to grey levels 205 and 217 in radiological order.
With a 768 px bound, a captioned view must measure 734 × 768 with
3D or 768 × 290 with slice fallback. Remounting restores the hot map.
The restored value must be 3321, the disposed container empty and the CSP
violation count zero. Measure larger payloads in the intended deployment.
