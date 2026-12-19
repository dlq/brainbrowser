# Dependency upgrade plan

16 December 2026 · [Baseline manifest](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/package.json) · [Vendored files and notices](../research/inventory.md)

**Stabilize the tests first, then replace the highest-impact runtime code in isolated changes.** Keep release artifacts reproducible throughout. The numbers below are public npm registry `latest` tags observed on the date above. Treat these as candidates until they pass the corresponding checks. Recheck each candidate's engines, peer ranges, API, license and browser targets before installation. No application upgrade or vulnerability assessment is implied by this table.

## What runs today on the fork

Node 24.24.0 and npm 11.21.3 run three core installations. A fourth
[isolated test project](../../test/integrations/package.json) compiles and
runs the React and Vue guide examples. These frameworks are optional host
choices. Marked renders the offline documentation at build time.
[Root tools](../../package.json) use Terser 5.51.4, pako 3.0.3, sax 1.8.1 and the demo-only UI dependencies.
The [test project](../../test/package.json) uses Playwright 1.66.0 and
QUnit 3.0.0. It installs Daikon 1.2.45 for optional DICOM tests,
Three.js and its declarations for surface tests, and
`@vscode/test-electron` for [isolated editor checks](../guides/webview.md).
Both [geometry](../../src/geometry/README.md) and [viewer](../../src/viewer/README.md)
compile with strict TypeScript 7.0.2, ES2022, NodeNext and declarations.
Their private tarballs are installed offline in isolated consumers.
Keep DOM types and host-specific code outside geometry.

The classic build uses [one deterministic script](../../scripts/build-classic.mjs).
Grunt, Docular and Bower are no longer required. Use the
[archived tasks](https://github.com/dlq/brainbrowser/blob/b9b8b0c/Gruntfile.js)
only when reproducing historical artifacts.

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

The runner serves the scripts named by each classic test page through
Playwright interception and runs both legacy suites. Loader and lifecycle
tests run against source and bundle. QUnit 3 uses scoped assertions and
async completion handles. The transition retained all 3,384 assertions
across 252 tests including repeats. Real HTTP demos use ephemeral loopback
ports. CI runs each browser in its own job.

The [coverage runner](../../test/README.md#runtime-coverage) uses Istanbul
from the test lockfile. Instrumented scripts and bundles live in a temporary
copy. The distributed code and both private packages contain no test tooling.

The [advisory job](../../.github/workflows/geometry-package.yml) queries
the npm registry for all four lockfiles on pushes and pull requests.
It checks development tools too. A reported advisory or a registry error
fails that job independently of the offline candidate checks. To repeat it
locally, run the following from the repository root.

```sh
for project in . test src/geometry test/integrations; do
  npm audit --prefix "$project" --include=dev --package-lock-only --audit-level=low
done
```

Vendored code, historical archives and deployment-specific risks need
independent review.

## 2. Runtime and examples

| Priority and component | Migration and acceptance gate |
| --- | --- |
| Current shared decoder · [pako 3.0.3](https://registry.npmjs.org/pako/3.0.3) | The source, examples and bundles now share a locked build with license text. The GIFTI worker now uses native decompression with declared length checks. Native streaming gzip in the typed viewer has independent compressed and decoded limits. |
| Optional [Three.js 0.187.0](https://registry.npmjs.org/three/0.187.0) | The [indexed adapter](../../src/viewer/surface.mts) accepts a host module. Tests cover six polygon worker formats, four scalar loaders, original IDs, depth, colours, transparency, annotations, wireframe and disposal. The optional r187 AnaglyphEffect has independent stereo checks. Preserve r69 until classic demo controls, effects and host code can migrate. Track [#372](https://github.com/aces/brainbrowser/issues/372). |
| GIFTI XML · [sax 1.8.1](https://registry.npmjs.org/sax/1.8.1) | Replaced the embedded reader, compression and Node shims. A locked SAX browser script occupies the same private worker URL with its full license. [Independent NiBabel fixtures](../../test/gifti-reference/README.md) preserve winding, scalars and label colours. The old bundle still needs review if redistributed. |
| Demo-only · [jQuery 4.1.0](https://registry.npmjs.org/jquery/4.1.0) and [jQuery UI 1.14.2](https://registry.npmjs.org/jquery-ui/1.14.2) | The three classic pages use these pinned packages offline. The build checks both scripts, license files, CSS and twelve theme images. Browser tests cover keyboard, sliders, dialogs, files, playback and atlas controls. Both packages remain outside the library. |

For each change, record the exact dependency graph, known advisories reviewed, upstream source, retained patches, licenses, performance deltas and rollback commit. Review vendored and generated files separately. Registry metadata alone cannot establish which code is inside an existing bundle.
