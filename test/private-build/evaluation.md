# BrainBrowser private evaluation build

**Viewer dev.43 and geometry dev.29** from [7b02c3b](https://github.com/dlq/brainbrowser/tree/7b02c3b6d4fa727818a26e9236eb9269eb69973a) on the personal fork.
When a slice bitmap is cleared without a loss event, PNG export now
rejects the incomplete grid. Use `viewer.setDisplay({})` to repaint and
check the image before retrying. A hidden annotation material also
stops intercepting surface picks. The saved formats are unchanged.
Geometry dev.29 keeps nearest labels consistent when cropping moves an
unrelated axis. Recheck older paired findings close to a voxel boundary.
The classic bundle retains its historical 2.5.6 directory name. All 15
classic files and the geometry archive match the previous build.
Keep the classic scripts and workers together. The package archives contain
the typed modules and their declarations. This build includes no example
scans. Keep it private during evaluation.

## Verify and install

After extracting the ZIP, open this directory in a terminal. Check all files
with `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux.
Install from a local path in an isolated consumer project. For example,

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser-private-7b02c3b/build/viewer/brainbrowser-viewer-0.0.0-dev.43.tgz
```

The viewer includes geometry at `@brainbrowser/viewer/geometry`. For a
standalone headless consumer use the archive under `build/geometry`.
See the [embedding guide](https://github.com/dlq/brainbrowser/blob/7b02c3b6d4fa727818a26e9236eb9269eb69973a/docs/guides/embedding.md)
and [migration notes](https://github.com/dlq/brainbrowser/blob/7b02c3b6d4fa727818a26e9236eb9269eb69973a/docs/guides/migration.md).

## Reproduce from source

Use Node 24.24.0, npm 11.21.3 and a fresh checkout. Setup requires access
to the locked packages. The build and inventory checks use the local tools.

```sh
git clone https://github.com/dlq/brainbrowser.git brainbrowser-check
cd brainbrowser-check
git checkout --detach 7b02c3b6d4fa727818a26e9236eb9269eb69973a
npm run setup
npm run test:candidate
node scripts/candidate-inventory.mjs > ../rebuilt-inventory.json
```

Compare the two archive hashes with SHA256SUMS. The expected inventory
content digest is `af6a91618f048a1cf584db644799806fc99285978a5801d32f590b407fc1fe28`.
The inventory also describes source and demo inputs in the checkout.
On macOS and Linux use `cmp ../rebuilt-inventory.json /path/to/brainbrowser-private-7b02c3b/inventory.json`
to compare the entire inventory. The ZIP contains the private packages
and classic viewer assets only.

## Limits

Chromium on an Apple M3 reproduced the camera picks on Metal.
Hosted Safari 27.2 verified slice fallback. Its WebGL2 probe failed.
The silent canvas reset check simulates a cleared bitmap. Actual
sleep and resume behavior still needs testing on target hardware.
Repeat the [target browser check](https://github.com/dlq/brainbrowser/blob/7b02c3b6d4fa727818a26e9236eb9269eb69973a/docs/guides/embedding.md#verify-the-package-in-a-browser)
on a discrete GPU. Independent anatomical review, screen-reader trials
and distribution permissions remain open. The optional [DICOM plugin](https://github.com/dlq/brainbrowser/blob/7b02c3b6d4fa727818a26e9236eb9269eb69973a/src/plugins/dicom.js)
and [classic surface example](https://github.com/dlq/brainbrowser/blob/7b02c3b6d4fa727818a26e9236eb9269eb69973a/examples/surface-viewer-demo.js)
are available separately in the source checkout.
See the [acceptance criteria](https://github.com/dlq/brainbrowser/blob/7b02c3b6d4fa727818a26e9236eb9269eb69973a/docs/design/acceptance.md)
and the outstanding items in inventory.json. Checksums detect file changes.
The archives are unsigned. For rollback keep the [dev.42 build](https://github.com/dlq/brainbrowser/tree/c8a60953eb0c81d85a543e519e8558906778d61d).
On dev.42 inspect each panel after export and hide annotation objects
directly if their material is invisible.
