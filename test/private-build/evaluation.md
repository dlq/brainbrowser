# BrainBrowser private evaluation build

**Viewer dev.41 and geometry dev.29** from [a3e563a](https://github.com/dlq/brainbrowser/tree/a3e563a513b9c25f0171b7b401709dc44cc2daee) on the personal fork.
If a slice panel loses its drawing context, the viewer preserves the
loaded scan. Retry a rejected edit once all panels have repainted.
Geometry dev.29 keeps nearest labels consistent when cropping moves an
unrelated axis. Recheck older paired findings close to a voxel boundary.
The classic bundle retains its historical 2.5.6 directory name. This
revision fixes GIFTI colours on subsets and meshes with distinct label
tables. Both npm archives are byte-identical to the previous build.
Keep the classic scripts and workers together. The package archives contain
the typed modules and their declarations. This build includes no example
scans. Keep it private during evaluation.

## Verify and install

After extracting the ZIP, open this directory in a terminal. Check all files
with `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux.
Install from a local path in an isolated consumer project. For example,

```sh
npm install --offline --ignore-scripts /path/to/brainbrowser-private-a3e563a/build/viewer/brainbrowser-viewer-0.0.0-dev.41.tgz
```

The viewer includes geometry at `@brainbrowser/viewer/geometry`. For a
standalone headless consumer use the archive under `build/geometry`.
See the [embedding guide](https://github.com/dlq/brainbrowser/blob/a3e563a513b9c25f0171b7b401709dc44cc2daee/docs/guides/embedding.md)
and [migration notes](https://github.com/dlq/brainbrowser/blob/a3e563a513b9c25f0171b7b401709dc44cc2daee/docs/guides/migration.md).

## Reproduce from source

Use Node 24.24.0, npm 11.21.3 and a fresh checkout. Setup requires access
to the locked packages. The build and inventory checks use the local tools.

```sh
git clone https://github.com/dlq/brainbrowser.git brainbrowser-check
cd brainbrowser-check
git checkout --detach a3e563a513b9c25f0171b7b401709dc44cc2daee
npm run setup
npm run test:candidate
node scripts/candidate-inventory.mjs > ../rebuilt-inventory.json
```

Compare the two archive hashes with SHA256SUMS. The expected inventory
content digest is `8c974f29b77e168e4db9236b81b60193029d5e6a904c8ed72dbc80996eb70147`.
The inventory also describes source and demo inputs in the checkout.
On macOS and Linux use `cmp ../rebuilt-inventory.json /path/to/brainbrowser-private-a3e563a/inventory.json`
to compare the entire inventory. The ZIP contains the private packages
and classic viewer assets only.

## Limits

This is a private baseline. Hosted Safari passed slice fallback but lost
its WebGL2 context. Repeat graphics checks on target Safari and a discrete
GPU. Human anatomy and screen-reader reviews and distribution permissions
remain open. The optional [DICOM plugin](https://github.com/dlq/brainbrowser/blob/a3e563a513b9c25f0171b7b401709dc44cc2daee/src/plugins/dicom.js)
and [classic surface example](https://github.com/dlq/brainbrowser/blob/a3e563a513b9c25f0171b7b401709dc44cc2daee/examples/surface-viewer-demo.js)
are available separately in the source checkout.
See the [acceptance criteria](https://github.com/dlq/brainbrowser/blob/a3e563a513b9c25f0171b7b401709dc44cc2daee/docs/design/acceptance.md)
and the outstanding items in inventory.json. Checksums detect file changes.
The archives are unsigned. Keep the [earlier dev.41 build](https://github.com/dlq/brainbrowser/tree/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82)
for classic rollback and [dev.40](https://github.com/dlq/brainbrowser/tree/11a70b2c005ebb9e019950cacf81eddea2351b7b) for viewer rollback.
