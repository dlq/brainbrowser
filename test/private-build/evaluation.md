# BrainBrowser private evaluation build

**Viewer dev.42 and geometry dev.29** from [c8a6095](https://github.com/dlq/brainbrowser/tree/c8a60953eb0c81d85a543e519e8558906778d61d) on the personal fork.
During recovery of a linked slice panel, a rejected 3D pick now keeps
the old selection and announces when to retry. Pick again after the
panels repaint. Direct calls to `setPosition` still throw during recovery.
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
npm install --offline --ignore-scripts /path/to/brainbrowser-private-c8a6095/build/viewer/brainbrowser-viewer-0.0.0-dev.42.tgz
```

The viewer includes geometry at `@brainbrowser/viewer/geometry`. For a
standalone headless consumer use the archive under `build/geometry`.
See the [embedding guide](https://github.com/dlq/brainbrowser/blob/c8a60953eb0c81d85a543e519e8558906778d61d/docs/guides/embedding.md)
and [migration notes](https://github.com/dlq/brainbrowser/blob/c8a60953eb0c81d85a543e519e8558906778d61d/docs/guides/migration.md).

## Reproduce from source

Use Node 24.24.0, npm 11.21.3 and a fresh checkout. Setup requires access
to the locked packages. The build and inventory checks use the local tools.

```sh
git clone https://github.com/dlq/brainbrowser.git brainbrowser-check
cd brainbrowser-check
git checkout --detach c8a60953eb0c81d85a543e519e8558906778d61d
npm run setup
npm run test:candidate
node scripts/candidate-inventory.mjs > ../rebuilt-inventory.json
```

Compare the two archive hashes with SHA256SUMS. The expected inventory
content digest is `187b41990ba77dfd475ddd74cb99db1b704bc3cae43db8f03f14f77ad1efbb2a`.
The inventory also describes source and demo inputs in the checkout.
On macOS and Linux use `cmp ../rebuilt-inventory.json /path/to/brainbrowser-private-c8a6095/inventory.json`
to compare the entire inventory. The ZIP contains the private packages
and classic viewer assets only.

## Limits

Safari 27.3 on an Apple M3 passed WebGL2 readback and pick recovery.
Repeat the [target browser check](https://github.com/dlq/brainbrowser/blob/c8a60953eb0c81d85a543e519e8558906778d61d/docs/guides/embedding.md#verify-the-package-in-a-browser)
on a discrete GPU. Independent anatomical review, screen-reader trials
and distribution permissions remain open. The optional [DICOM plugin](https://github.com/dlq/brainbrowser/blob/c8a60953eb0c81d85a543e519e8558906778d61d/src/plugins/dicom.js)
and [classic surface example](https://github.com/dlq/brainbrowser/blob/c8a60953eb0c81d85a543e519e8558906778d61d/examples/surface-viewer-demo.js)
are available separately in the source checkout.
See the [acceptance criteria](https://github.com/dlq/brainbrowser/blob/c8a60953eb0c81d85a543e519e8558906778d61d/docs/design/acceptance.md)
and the outstanding items in inventory.json. Checksums detect file changes.
The archives are unsigned. For rollback keep the [dev.41 build](https://github.com/dlq/brainbrowser/tree/a3e563a513b9c25f0171b7b401709dc44cc2daee).
On that build, avoid 3D picks during slice recovery.
