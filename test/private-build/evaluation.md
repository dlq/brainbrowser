# BrainBrowser private evaluation build

**Viewer dev.41 and geometry dev.29** from [8ae0c45](https://github.com/dlq/brainbrowser/tree/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82) on the personal fork.
If a slice panel loses its drawing context, the viewer preserves the
loaded scan. Retry a rejected edit once all panels have repainted.
Geometry dev.29 keeps nearest labels consistent when cropping moves an
unrelated axis. Recheck older paired findings close to a voxel boundary.
The classic bundle retains its historical 2.5.6 directory name.
Keep the classic scripts and workers together. The package archives contain
the typed modules and their declarations. This build includes no example
scans. Keep it private during evaluation.

## Verify and install

After extracting the ZIP, open this directory in a terminal. Check all files
with `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux.
Install from a local path in an isolated consumer project. For example,

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser-private-8ae0c45/build/viewer/brainbrowser-viewer-0.0.0-dev.41.tgz
```

The viewer includes geometry at `@brainbrowser/viewer/geometry`. For a
standalone headless consumer use the archive under `build/geometry`.
See the [embedding guide](https://github.com/dlq/brainbrowser/blob/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82/docs/guides/embedding.md)
and [migration notes](https://github.com/dlq/brainbrowser/blob/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82/docs/guides/migration.md).

## Reproduce from source

Use Node 24.24.0, npm 11.21.3 and a fresh checkout. Setup requires access
to the locked packages. The build and inventory checks use the local tools.

```sh
git clone https://github.com/dlq/brainbrowser.git brainbrowser-check
cd brainbrowser-check
git checkout --detach 8ae0c458b60d817b2bc9666beeeff2d71a8d8a82
npm run setup
npm run test:candidate
node scripts/candidate-inventory.mjs > ../rebuilt-inventory.json
```

Compare the two archive hashes with SHA256SUMS. The expected inventory
content digest is `5563efebcfa0621025544dcf426e27e19b70caf923e1378c2d1229b57121df25`.
The inventory also describes source and demo inputs in the checkout.
On macOS and Linux use `cmp ../rebuilt-inventory.json /path/to/brainbrowser-private-8ae0c45/inventory.json`
to compare the entire inventory. The ZIP contains the private packages
and classic viewer assets only.

## Limits

This is a private baseline. Hosted Safari passed slice fallback but lost
its WebGL2 context. Repeat graphics checks on target Safari and a discrete
GPU. Human anatomy and screen-reader reviews and distribution permissions
remain open. The optional [DICOM plugin](https://github.com/dlq/brainbrowser/blob/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82/src/plugins/dicom.js)
and [classic surface example](https://github.com/dlq/brainbrowser/blob/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82/examples/surface-viewer-demo.js)
are available separately in the source checkout.
See the [acceptance criteria](https://github.com/dlq/brainbrowser/blob/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82/docs/design/acceptance.md)
and the outstanding items in inventory.json. Checksums detect file changes.
The archives are unsigned. For rollback, keep the previous
[dev.40 build](https://github.com/dlq/brainbrowser/tree/11a70b2c005ebb9e019950cacf81eddea2351b7b) available.
