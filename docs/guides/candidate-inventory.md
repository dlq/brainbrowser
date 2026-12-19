# Inspect a private distribution candidate

Run these commands from the repository root after [setup](../../README.md).
The classic check compares tracked assets with a clean build in memory.
Packing builds both private packages. The [inventory](../../scripts/candidate-inventory.mjs)
reads the resulting files and writes one JSON document to standard output.

```sh
npm run test:classic
npm run pack:local
node scripts/candidate-inventory.mjs > /tmp/brainbrowser-candidate.json
```

From a clean committed revision, `npm run test:candidate` repeats the
classic and pack steps and requires all covered inputs to match Git HEAD.
It prints the content digest and both archive hashes. The [package workflow](../../.github/workflows/geometry-package.yml)
runs this check on Linux and Windows. Its `compare-builds` job requires
both platforms to report the same 64-character `contentSha256`. To verify
a local rebuild, compare that value with the digest from the same revision.

The `--check` step also runs the installed TypeScript compiler in a clean
temporary directory for each package. It copies the source files and
configuration from the checkout, then compares every emitted JavaScript
module, declaration and source map byte for byte with the corresponding
`dist` file. This catches stale generated files even if the same bytes
also appear in the archive. To check existing local builds and archives
without repacking, run `node scripts/candidate-inventory.mjs --check`.

A nonzero exit means the report is incomplete. Repack after editing
package sources, manifests or documentation. Run the classic check again
after edits to the classic viewer. Without `--check`, the inventory only
reads existing files and Git metadata. Neither mode installs packages,
extracts archives or contacts a registry.

## Reproduce the private ZIP

The [dev.41 recipe](../../test/private-build/reproduce.py) checks the
complete 21-file evaluation archive, including the [original evaluation
note](../../test/private-build/evaluation.md), license, workers, checksums
and inventory. It reads the packages from a second checkout so the
inventory records the exact build revision. Use Node 24.24.0, npm 11.21.3
and Python 3.9 or later. From the current fork checkout with Git history,
choose a new directory and output path.

```sh
git clone --no-checkout . ../brainbrowser-baseline
git -C ../brainbrowser-baseline checkout --detach a3e563a513b9c25f0171b7b401709dc44cc2daee
npm --prefix ../brainbrowser-baseline run setup
npm --prefix ../brainbrowser-baseline run test:candidate
python3 -I test/private-build/reproduce.py ../brainbrowser-baseline ../brainbrowser-private-a3e563a.zip --check-consumers
```

Omit the output path to skip saving the ZIP. The script writes only
to a new file after verifying SHA-256
`93b0dd9ec3944927686b305a3165cf7f7ffae381f3806ec2a3edb84aed79aa6e`.
To compare a copy you already have, use `shasum -a 256` on macOS,
`sha256sum` on Linux or `Get-FileHash` in PowerShell.

For the previous classic scripts and workers, use the
[earlier dev.41 recipe](https://github.com/dlq/brainbrowser/tree/1c878f83c9c92ecc6d154f7f4a9d58fa430327ff/test/private-build)
with [`8ae0c45`](https://github.com/dlq/brainbrowser/tree/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82).
Its ZIP has SHA-256
`e3093f71883eff56cf9974d35397e4c93e91465964f74ecf6fbf869f2b2d2c59`.
The two npm archives are unchanged. The earlier classic viewer can show
incorrect colours for sparse GIFTI labels.

For a viewer package rollback, use the [dev.40 recipe](https://github.com/dlq/brainbrowser/tree/8ae0c458b60d817b2bc9666beeeff2d71a8d8a82/test/private-build)
with the [dev.40 checkout](https://github.com/dlq/brainbrowser/tree/11a70b2c005ebb9e019950cacf81eddea2351b7b).
Its ZIP has SHA-256
`da1afe6cb713478e381b3c5bc33457da2a9c65a0a02aabf944e6288670532eb4`.

After the ZIP hash matches, `--check-consumers` extracts it in a temporary
directory and verifies every file against `SHA256SUMS`. It installs each
tarball offline in a separate project with its own empty npm cache.
The [consumer](../../test/private-build/consumer.mjs) imports every public
entry point. Geometry reads ranges and the viewer reads gzip bytes from
the same reflected scan. Both must recover (4, 26, 42) mm and the four
samples 323, 1323, 2323 and 3323. Omit the flag to skip extraction and installation.

The [private build workflow](../../.github/workflows/private-build.yml)
repeats the pinned build and offline checks on Linux, Windows and macOS
when the recipe changes or on manual dispatch. The ordinary
package workflow continues to test the current branch on every push.

## Reading the report

- `source.commit` records Git HEAD when available. `source.differingPaths`
  lists differing inputs and tracked classic and demo outputs, including
  added or missing loaders. Both fields are null outside a Git checkout. For handoff, use a
  clean revision and check that the list is empty.
- `source.files` records byte lengths and SHA-256 hashes for classic scripts,
  TypeScript sources, package metadata, locks, licences and build inputs.
  Paths are relative to the repository root. `source.sha256` hashes their
  sorted JSON array.
- `classic` includes the project license, both viewer bundles and all
  workers in the current version directory. `demo` covers generated jQuery and jQuery UI assets,
  their notices, the theme stylesheet and its local images.
- `packages` identifies each private archive by name, version, size and
  SHA-256. Each member has its own path, size and SHA-256. The checker
  compares every member with its intended source, licence or compiled
  output. Each public entry point must name an emitted JavaScript module
  with a matching declaration. The package root must use its own index
  and point to that index's types.
  The [offline consumer tests](../../scripts/check-tarball.mjs) use the
  same [file list and independent build](../../scripts/package-contents.mjs)
  and compare all installed bytes before running an import.
- `dependencies` lists all three npm lockfiles by installation path,
  including optional binaries for other platforms. The checker verifies
  the version, OS and CPU of each compiler binary that TypeScript declares.
  The [lockfile tests](../../test/locked-dependencies.test.mjs) compare
  both build trees with the installed compiler's platform list. Each row records
  version, source, SHA-512 integrity, direct or transitive status and
  the observed license expression. Roles distinguish the classic viewer,
  demo, build tools and tests. The two private packages have no runtime
  dependencies. A role describes use here and conveys no licensing decision.
  Daikon's test dependency `xss@0.0.9` lacks an expression, so the row
  keeps `license: null` and gives the expected path and SHA-256 of its
  MIT notice. `--check` verifies that notice in the installed test tree.
  [Lockfile tests](../../test/locked-dependencies.test.mjs) reject new
  metadata gaps, unexpected registry paths and invalid integrity fields.
- `contentSha256` binds those inputs and outputs. It hashes compact
  UTF-8 JSON of `[source.files, classic, demo, packages.map(p => p.sha256)]`.
  The same files yield the same content digest across checkouts. Git
  metadata and review notes are excluded. Store the full report alongside
  the exact archives when comparing candidates.

The checker accepts the regular, short-path USTAR files produced by the
current npm build. It rejects unexpected names, duplicate members,
symlinks, checksum failures, invalid padding, extra payloads, executable
modes and unapproved dependency or installation hooks. A 32 MiB ceiling
applies per input file and per decompressed archive. A packaging change
that crosses these limits needs a corresponding checker review.

Run `node --test test/package-contents.test.mjs test/archive-contents.test.mjs` after installing the test
dependencies to repeat the [rejection checks](../../test/package-contents.test.mjs)
with a temporary two-module fixture and [malformed archives](../../test/archive-contents.test.mjs)
constructed in memory.

## Remaining review

`notices` records the [checked hashes](../../scripts/classic-notices.mjs)
of complete pako, SAX and Three.js comment blocks, the
[NIfTI translation credit](../research/provenance.md#nifti-quaternion-translation)
and standalone jQuery and jQuery UI notices. The Three.js comparison ignores trailing spaces
stripped by the minifier. The classic build copies the project license
with one final newline.

Pako 3.0.3 supplies MIT text in `LICENSE` and Zlib notices in the port's
sources. The builder reads the source map for the locked UMD file, checks
that its Zlib modules agree and preserves their shared notice alongside
the MIT text in both viewer bundles. Review notice changes on upgrades.
Run [the rejection tests](../../test/classic-notices.test.mjs) with
`node --test test/classic-notices.test.mjs`.

Check the full terms, upstream revisions and local patches before
redistribution. A matching digest alone cannot establish authorship,
permission or code safety. The [historical inventory](../research/inventory.md)
and [baseline manifest](../research/baseline.json) cover a broader set of
assets at the upstream research revision. Their findings about old bundles
must be rechecked on the current files.

The replacement SAX dependency ships with its full license. The historical
GIFTI reader, modified Three.js r69 and translated NIfTI routines still
require review wherever they are distributed. Example datasets,
icons, colour maps, optional decoders such as Daikon, host-supplied libraries
and older builds are outside this candidate. See the
[dependency review](../design/dependencies.md) before adding them.
