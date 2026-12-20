# Embedding in a VS Code webview

The public example keeps a finding in the browser tab. For your own
extension, start with [Host boundary](#host-boundary) to see how to
pass image bytes to a panel and restore its state after a reload.

The [test extension](../../test/vscode/tests.cjs) opens an empty panel in
an isolated editor and uses an offline installation of the viewer tarball.
It has no workspace dependency. BIDS Explorer and CBRAIN stay independent.
See the VS Code guides on [testing extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
and [webview resources and security](https://code.visualstudio.com/api/extension-guides/webview).

## Run the integration check

From the BrainBrowser checkout, run `npm ci --prefix test --ignore-scripts`,
then select one of these commands.
The version selector downloads the editor into temporary storage. The
executable selector uses an installed desktop binary.

```sh
BB_VSCODE_VERSION=1.96.0 npm run test:vscode --prefix test
BB_VSCODE_VERSION=stable npm run test:vscode --prefix test
BB_VSCODE_EXECUTABLE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" npm run test:vscode --prefix test
```

Supply `BB_EXPLORER_SOURCE` for the optional [Explorer trial](../../test/explorer/README.md#installed-editor-trial).
The disposable extension uses Explorer’s preview manager, Imaging sidebar
and local metadata inheritance with synthetic scans and JSON sidecars.
The [timing checks](../../test/explorer/README.md#sidecar-timing) cover
regular and irregular frame times, missing metadata and ambiguous sources.

Linux runners need a display, for example `xvfb-run -a npm run test:vscode --prefix test`
with the version set in the environment. The [CI matrix](../../.github/workflows/webview.yml)
runs both editor versions on Linux, Windows and macOS. A run succeeds only
if the extension writes verified results and the editor exits successfully.
The temporary profile, test extension and offline installation are removed
after the run. Keep the normal Electron sandbox enabled.

## Export a synthetic finding

From the BrainBrowser root, use a trusted local clone containing
[Explorer 10cde4f](https://github.com/dlq/bids-explorer/tree/10cde4f7b747c8ab97c9766cd6238edaafdf1e78).
This example uses installed VS Code on macOS. The output directory must
be new and its parent must already exist.

```sh
handoff="$(mktemp -d)/review"
BB_VSCODE_EXECUTABLE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" \
  BB_EXPLORER_SOURCE="$PWD/../bids-explorer" BB_FINDING_DIR="$handoff" \
  npm run test:vscode --prefix test
```

The [editor test](../../test/explorer/editor.cjs) captures the reflected
scan in radiological axial view at RAS voxel (9, 17, 8). After the editor
exits, the [runner](../../test/vscode/run.mjs) decodes the scan and calls
[`verifyFinding`](../../src/geometry/finding.mts) against source
`phantom-reflected`, revision `v1`. Expect `explorer.findingVerified` to be
true. The eighth frame (zero-based 7) has value **128** at stored voxel
(22, 17, 8), world (−76, −7.5, −12) mm.

With `BB_FINDING_DIR`, the runner keeps only the uncompressed `scan.nii`
and `finding.json` in that directory. The finding carries a plain-text
note and the selected frame. The 9.25 s plot time comes from Explorer’s
sidecar, which stays in the temporary dataset. Omit the variable to verify
the pair and discard it. Use synthetic data only and keep the directory
private.

With [CBRAIN d47750c](https://github.com/aces/cbrain/tree/d47750c02b71b5d318296af33ef7c7cf9bb30e15)
and the [Rails test bundle](portal.md#exercise-rails-and-jquery-ujs) ready,
reuse the same directory for the [portal replay](portal.md#reopen-an-editor-finding-in-rails).
It checks access to each file before displaying the finding. Neither host
checkout changes.

```sh
BUNDLE_PATH="$portal_gems" node test/portal/rails/check.mjs ../cbrain --finding "$handoff" chromium
```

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
