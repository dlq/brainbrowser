# Dependency upgrade plan

16 December 2026 · [Baseline manifest](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/package.json) · [Vendored files and notices](../research/inventory.md)

**Stabilize the tests first, then replace the highest-impact runtime code in isolated changes.** Keep release artifacts reproducible throughout. The numbers below are public npm registry `latest` tags observed on the date above. Treat these as candidates until they pass the corresponding checks. Recheck each candidate's engines, peer ranges, API, license and browser targets before installation. No application upgrade or vulnerability assessment is implied by this table.

## What runs today on the fork

The [geometry branch](https://github.com/dlq/brainbrowser/tree/b18dc5d/src/geometry) uses strict TypeScript 6.0.3 with ES2022 output and NodeNext resolution. It emits ES modules, source maps and declarations. A second compiler invocation checks an example consumer against those declarations. Node tests and Playwright 1.62.1 browser integration checks run from a [separate lockfile](https://github.com/dlq/brainbrowser/blob/b18dc5d/test/package-lock.json) with Node 24.24.0 and npm 11.21.3 in CI. The [three-engine run](https://github.com/dlq/brainbrowser/actions/runs/49902095939) passed. The root Grunt package and viewer dependencies are unchanged.

Use TypeScript source for new core modules. Keep the core free of DOM types and check browser adapters separately. Require generated types to work in a clean consumer before publishing. Adopt a bundler only for needs such as distributing classic scripts and worker assets. Decide the dependency and TypeScript upgrade cadence after a repeatable release build exists.

The [first package build](https://github.com/dlq/brainbrowser/tree/02f3b5b/src/geometry) uses the same compiler with a separate lockfile. CI installs a private tarball offline and exercises its public exports without loading the viewer. The DICOM browser tests pin Daikon 1.2.45 separately. Audit that browser distribution and its embedded codecs before considering redistribution.

## 1. Test and build infrastructure

[Upstream PR #374](https://github.com/aces/brainbrowser/pull/374/files) at `85859bb` proposes an HTTP test server, Chrome, updated plugins and npm QUnit. Compare its selected ranges with the existing manifest and registry candidates.

| Component | 2.5.6 manifest or vendored file | #374 | Registry observation |
| --- | --- | --- | --- |
| [Grunt](https://registry.npmjs.org/grunt/1.6.3) | ^1.3.0 | ^1.6.1 | 1.6.3 |
| [QUnit](https://registry.npmjs.org/qunit/3.0.0) | 1.14.0 vendored | ^2.21.0 | 3.0.0 |
| [grunt-contrib-qunit](https://registry.npmjs.org/grunt-contrib-qunit/11.0.0) | ~0.5.1 | ^9.0.0 | 11.0.0, Node ≥22 |
| [grunt-contrib-connect](https://registry.npmjs.org/grunt-contrib-connect/5.0.1) | absent | ^3.0.0 | 5.0.1 |
| [grunt-contrib-jshint](https://registry.npmjs.org/grunt-contrib-jshint/3.2.0) | ~0.6.4 | ^3.2.0 | 3.2.0 |
| [grunt-contrib-uglify](https://registry.npmjs.org/grunt-contrib-uglify/5.2.2) | ~0.2.4 | ^5.2.2 | 5.2.2 |
| [grunt-contrib-concat](https://registry.npmjs.org/grunt-contrib-concat/2.1.0) | ~0.3.0 | ^2.1.0 | 2.1.0 |
| [grunt-contrib-clean](https://registry.npmjs.org/grunt-contrib-clean/2.0.1) | ~0.5.0 | ^2.0.1 | 2.0.1 |
| [grunt-contrib-compress](https://registry.npmjs.org/grunt-contrib-compress/2.0.0) | ~0.5.3 | ^2.0.0 | 2.0.0 |
| [Bower](https://registry.npmjs.org/bower/1.8.14) | ~1.8.8 | unchanged | 1.8.14 |
| [grunt-docular](https://registry.npmjs.org/grunt-docular/0.2.4) | ~0.1.2 | unchanged | 0.2.4 |

1. **Keep an independent browser check.** Run the fork's source and bundle pages alongside both legacy pages. [Playwright 1.66.0](https://registry.npmjs.org/playwright/1.66.0) is a candidate for a separate runner update. Pin matching browsers. A failed assertion, absent page or lost callback must produce a failing exit status.
2. **Reconcile #374 before switching runners.** It updates only the original two QUnit HTML references. Convert the fork's imaging tests from QUnit.asyncTest, global assertions and QUnit.start to callback-scoped assertions and assert.async before switching those pages. Test QUnit 2 and 3 separately. Use a loopback server on an available port to avoid conflicting with the demo on 8000. Keep Chromium sandboxing enabled. Commit the chosen lockfile even though #374 proposes ignoring it. Pin Node and npm in CI and require clean npm ci installs.
3. **Remove unused dependencies deliberately.** Bower is declared but absent from the Grunt task definitions. Verify examples, downstream scripts and clean builds before removal. Isolate Docular if needed to reproduce legacy documentation. Retain old URLs and examples when replacing generated documentation.
4. **Stage the module transition.** Use the working Grunt build as a reference. Trial [Rollup 4.71.1](https://registry.npmjs.org/rollup/4.71.1) for ESM and classic output with explicit worker assets. Evaluate [TypeScript 7.0.2](https://registry.npmjs.org/typescript/7.0.2) for API declarations separately. Compare unminified and packaged behaviour, asset paths, notices, size and two clean builds. Keep lint-rule changes out of renderer updates.

## 2. Runtime and examples

| Priority and component | Migration and acceptance gate |
| --- | --- |
| First runtime candidate · [pako 3.0.3](https://registry.npmjs.org/pako/3.0.3) | Core and examples have identical 1.0.1 copies. A third copy is embedded in the GIFTI reader with unverified version. Place inflation behind a small adapter and test exact input views, return types, raw files, gzip, corrupt tails, output limits, HDF5 compressed chunks and GIFTI scalar arrays. Changing pako alone does not implement bounded streaming. |
| Parallel surface work · [three 0.187.0](https://registry.npmjs.org/three/0.187.0) | Compare modified r69 with its original source first. Reconcile [#372](https://github.com/aces/brainbrowser/issues/372), capture known mesh, camera, picking, colour, transparency and disposal baselines, then migrate behind the surface adapter. Check graphics fallback and the demo's AnaglyphEffect. Keep voxel rendering independent. |
| Worker review · [gifti-reader-js 0.4.6](https://registry.npmjs.org/gifti-reader-js/0.4.6) | Candidate only. The vendored reader's exact ancestry is unresolved. Identify nested SAX, pako, base64 and Node shims, compare parser output and restore missing notices. Test XML, binary encoding, compression, invalid input and local worker paths under strict CSP. |
| Demo-only · [jQuery 4.1.0](https://registry.npmjs.org/jquery/4.1.0) and [jQuery UI 1.14.2](https://registry.npmjs.org/jquery-ui/1.14.2) | Inventory handlers and widgets in all three demos. Replace small controls with plain DOM where practical or verify an explicitly compatible pair before replacing 1.6.4 and custom 1.8.10. Check keyboard focus, sliders, file input, playback, overlays, theme images and offline paths. Keep these packages outside the library. |

For each change, record the exact dependency graph, known advisories reviewed, upstream source, retained patches, licenses, performance deltas and rollback commit. Review vendored and generated files separately. Registry metadata alone cannot establish which code is inside an existing bundle.
