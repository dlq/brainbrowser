# P0.4 · Runtime and example asset inventory

[Baseline tree](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4) · 2.5.6 · first pass

See the [provenance review](provenance.md) for the 39 example assets,
recovered vendor revisions and open questions about redistribution.

**Fork update.** The [current build](../../scripts/build-classic.mjs)
checks SAX, three.js, pako and [NIfTI quaternion credits](provenance.md#nifti-quaternion-translation).
The [GIFTI worker](../guides/classic.md#surface-input-limits)
now uses a locked SAX build in place of the original bundled reader. The locked
[QUnit runner](../../test/run-qunit.cjs) uses an npm install. The
[package checker](../../scripts/check-tarball.mjs) rejects extra files,
compares license and source bytes and resolves source maps. The provenance
questions in the baseline remain relevant for redistribution.

**Baseline notices.** At the linked revision, the source GIFTI reader contains Daniel Guerrero and Joyent notices absent from the minified reader. The source three.js MIT permission text is also absent from the built surface viewer. The Grunt banner includes a three.js attribution. Compare all accompanying files and assembled notices before deciding whether a distribution covers each component.

## Reproduce the inventory

From the repository root, use Git and Python 3. The [baseline manifest](baseline.json) records paths, Git modes, byte counts and SHA-256 hashes of committed blobs. The script ignores working-tree changes, hashes symlinks as link text and leaves compressed files intact. Replacing the commit with HEAD produces a candidate inventory.

```sh
python3 docs/research/inventory.py 671e08bf3581ed72bcf68114ee867dde4fe713c4 > /tmp/brainbrowser-baseline.json
cmp docs/research/baseline.json /tmp/brainbrowser-baseline.json
python3 docs/research/inventory.py HEAD > /tmp/brainbrowser-candidate.json
diff -u docs/research/baseline.json /tmp/brainbrowser-candidate.json
```

At baseline, 143 tracked paths account for 177,779,107 bytes. The scan includes src, examples, scripts, test/lib, the version-matched build directory, package.json, Gruntfile.js and license files. Earlier builds, release archives, remote services and installed npm dependencies are outside this snapshot. A hash identifies the file in Git. Establishing the original supplier and permitted uses requires separate evidence.

## Source evidence and remaining work

| Component | Evidence in this tree | Follow-up |
| --- | --- | --- |
| Shared compression | [pako 1.0.1](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/src/brainbrowser/lib/pako.js) and [example copy](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/examples/js/pako.js) have identical SHA-256 hashes. Both viewer bundles include the shared lib directory. | Compare with the original distribution and recover license and embedded compression notices. Verify whether the second copy is needed. |
| Mesh graphics | [three.js](../../src/brainbrowser/surface-viewer/lib/three.js) declares MIT and local changes to r69. [AnaglyphEffect](../../examples/js/AnaglyphEffect.js) credits three authors and uses the BrainBrowser namespace. | Recover upstream revision for the effect and diff both against originals. Preserve the patch set and permission text. |
| Workers | [Worker sources](../../src/brainbrowser/workers) include 11 worker scripts and one bundled reader. [GIFTI](../../src/brainbrowser/workers/gifti.worker.js#L56) imports the reader separately. [Build outputs](../../build/brainbrowser-2.5.6) include 12 worker assets and two viewer files. | Inventory the reader's embedded modules by version and terms, including [base64 code](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/src/brainbrowser/workers/gifti-reader.js#L11) and [Node code](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/src/brainbrowser/workers/gifti-reader.js#L1801). Verify notices in a clean packed consumer. |
| NIfTI conversion | [Vincent's original loader](https://github.com/aces/brainbrowser/blob/5b51d70b45f94ec125c6da9068f2814ad8cf7e52/src/brainbrowser/volume-viewer/volume-loaders/nifti1.js#L234-L291) names `nifti1_io.c`. Its [calculation matches nifticlib 2.0.0](provenance.md#nifti-quaternion-translation). | Confirm the exact revision if historical records surface. Check the attribution in each distributed classic volume bundle. |
| Demo interface | [jQuery 1.6.4 and custom UI 1.8.10](../../examples/js) plus [two UI theme stylesheets and 15 images](../../examples/css/ui-darkness). UI headers identify MIT/GPL options. | Recover exact plugin selection, theme image provenance and license texts. Keep demo code outside core exports. |
| Example content | [25 model files](../../examples/models) total 174,072,510 bytes. There are also [six colour maps](../../examples/color-maps) and [eight icons](../../examples/img). | Record source URL or contributor, transformation history, attribution and redistribution approval for each. Keep the default library package free of these datasets. |
| Test UI | [QUnit 1.14.0 JS and CSS](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4/test/lib) identify MIT in both headers. | Keep test-only. Reconcile with the test runner migration. |

Before retiring this inventory task, assign each reviewed path a supplier, upstream version or source revision, applicable terms and notice destination. Include dependency lockfile and actual package contents once a release candidate exists. Review distribution gaps with maintainers before publishing.
