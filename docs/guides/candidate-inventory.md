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

Each package includes `dist/api.html` generated from its own declarations.
The root `npm run pack:local` also refreshes the combined reference at
`build/viewer/api.html`. Open it to check the two package versions.

The `--check` step also runs the installed TypeScript compiler in a clean
temporary directory for each package. It copies the source files and
configuration from the checkout, then compares every emitted JavaScript
module, declaration, source map and package reference byte for byte with the corresponding
`dist` file. This catches stale generated files even if the same bytes
also appear in the archive. To check existing local builds and archives
without repacking, run `node scripts/candidate-inventory.mjs --check`.

A nonzero exit means the report is incomplete. Repack after editing
package sources, manifests or documentation. Run the classic check again
after edits to the classic viewer. Without `--check`, the inventory only
reads existing files and Git metadata. Neither mode installs packages,
extracts archives or contacts a registry.

## Rehearse a private release

Use a clean Git checkout with the [pinned tools](../../CONTRIBUTING.md#set-up-a-checkout).
After setup, run the following from the repository root.

```sh
npm run test:release
node scripts/candidate-inventory.mjs > build/candidate-inventory.json
```

The [package workflow](../../.github/workflows/geometry-package.yml) runs
the rehearsal on Linux and Windows with read-only repository permissions.
Keep the inventory, logs and two archives together outside the public site.
Record the source commit, platform, Node and npm versions, and compare
the content and archive hashes across builders.

1. The candidate check above rebuilds the packages and verifies their file
   inventories, source, declarations, license and source notices. The
   [API check](../design/public-api.md) compares runtime exports and typed
   signatures with the reviewed baseline.
2. The [private rehearsal](../../scripts/check-private-release.mjs) checks
   fork metadata and requires private development versions. It runs npm's
   publication dry run on each exact tarball with the `next` tag, offline
   mode, disabled scripts, isolated settings and a reserved invalid registry.
   It compares npm's file list, sizes and integrity with the verified bytes.
   It cannot check scope access, name availability or registry provenance.
3. Each package goes into a separate empty application. The test moves
   only the manifest, lockfile and tarball to a new directory and runs
   `npm ci` with a fresh cache. It verifies a reflected 4D scan, every
   import path and strict TypeScript resolution. Run the [browser and
   framework checks](../../test/README.md#library-consumers) separately.

Reject mismatched bytes or a broken consumer. Keep the last verified pair
and its lockfiles available. To roll back, restore the matching archives,
manifest and lockfile together, reinstall and repeat the
[saved-state checks](migration.md#rehearse-an-upgrade-and-rollback).

### Rehearse the viewer beta offline

The release test also creates a temporary `@brainbrowser/viewer@1.0.0-beta.1`
from the checked preview. It keeps `private: true` and replaces the version
in the manifest, README and offline reference. Every other packed file
must match the preview. It repeats the offline dry run under `next`,
fresh install, relocated clean reinstall, five imports, reflected voxel
check and TypeScript client. The temporary archive is discarded. Standalone
geometry remains a private development package.

### Rehearse a named installation

After `npm run test:release`, run `npm run test:registry` on a machine
that permits loopback connections. The [local registry](../../scripts/check-private-registry.mjs)
serves only metadata and temporary private viewer archives. It accepts
no writes. npm runs in isolated directories with install scripts disabled.

Check `@brainbrowser/viewer@next`, withdraw the first tag, install by
exact version, switch `next` to a second beta, and reinstall from the
first lockfile with an empty cache. Restoring `next` must reproduce the
original manifest and lockfile. An invalid integrity value must stop
installation. Each successful install checks the public imports and a
reflected 4D image. Nothing is published. Real scope access, authentication
and trusted publishing still need release owners.

### Verify the source download

After setup and `npm run test:release`, download the source ZIP for the
same commit from the [support page](support.md#source-and-license).
Use the ZIP outside the checkout. The [check](../../test/private-build/source.py)
compares the build inputs against the trusted local inventory before
writing them to an empty directory. It rebuilds both packages there
without Git or a network connection using the warmed npm cache, then
compares the complete tarball hashes. Keep the checkout and its package
cache on the same platform. A different commit or a missing input fails.

```sh
python3 -I test/private-build/source.py /path/to/source.zip
python3 -I test/private-build/test_source.py
```

The second command checks rejection of a changed checkout, a missing or
duplicate entry, a wrong size and a wrong digest before npm starts. Every
push and pull request runs the private build checks. A public repository
push or manual run also downloads the matching GitHub source ZIP on Linux.
PR and private repository runs skip that network step.

### Assemble the dev.53 evaluation kit

Use the [frozen source](https://github.com/dlq/brainbrowser/tree/3888a226a79d40d6482b5cde644ae32f7650822b)
in a separate checkout for the exact evaluation ZIP. Compare its SHA-256
with `48b011fcb7ddcc4896e0cb0c128da71a380973eb20510e6fd15f88f43bc4a71d`.
Keep the [stable dev.43 ZIP](#reproduce-the-private-zip) intact.
Later guide and test changes produce a different working ZIP. Label it
with its own commit. The [reference hashes](../../test/private-build/references.json)
guard against reusing a frozen npm version with different package bytes.
After `npm run test:release`, use Python 3.9 or later from a clean
checkout of the candidate. Choose a new output path outside the checkout.

```sh
python3 -I test/private-build/candidate.py ../brainbrowser-dev53.zip
python3 -I test/private-build/candidate.py --verify ../brainbrowser-dev53.zip
```

Record the ZIP's SHA-256 separately. The [builder](../../test/private-build/candidate.py)
checks both package hashes, the example modules and the pinned source
link. The [workflow](../../.github/workflows/private-build.yml) compares
digests across Linux, Windows and macOS. No ZIP is uploaded.

Extract privately and follow the included `README.md`. Run
`node docs/serve.mjs` in the extracted directory for the offline guide
and three synthetic examples. The two local npm archives live in `docs/`.
Use `inventory.json` to identify the exact source commit. The inventory
also describes classic build files that are outside this kit. Keep
independent anatomy, screen-reader, onboarding and physical GPU trials
separate from automated build results.

### Collect the release report

For a complete report, collect [all seven workflows](../../scripts/release-report.mjs)
at the same commit. A documentation-only push may skip
[registration](../../.github/workflows/atlas.yml),
[external browsers](../../.github/workflows/reference-browsers.yml) and
[VS Code](../../.github/workflows/webview.yml). If needed, run those workflows
manually while the branch still points to the tested commit. A complete
result also requires the [Pages deployment](../design/pages.md#enable-publication-in-a-repository)
on the default branch. Leave the report incomplete where deployment is disabled.

After the workflows finish, use a clean checkout of that commit and run
`npm run test:release`. Save the following output outside the checkout
with the inventory and kit checksum.

```sh
npm run report:release --silent -- --github dlq/brainbrowser > ../release-report.json
```

The [report generator](../../scripts/release-report.mjs) uses the GitHub
CLI for read-only queries. It selects the latest push or manual run
for each workflow at the current commit and checks the installed viewer's
[whole-image results](../../test/registration/README.md#verify-every-sample).
Save the report before CI artifacts expire. To supply retained results,
add `--samples /path/to/verified-samples.json`. Include a separate replay
from the original dev.53 archive with `--frozen-samples /path/to/frozen.json`.
That evidence can never substitute for current results. Omit `--github` for an
offline report. Missing CI records then leave automation incomplete.

Check `tested` for the checkout and package hashes. `references` identifies
the stable and frozen kits separately. `ci` retains job links, results and
non-successful steps, including expected platform skips. `checks` distinguishes
a missing or skipped source download from a successful rebuild. `science`
holds verified tools, inputs and digests. A failed check or a requested
GitHub report with incomplete automation returns a nonzero exit code.
Inspect the JSON even on failure. The `open` list requires separate
[review evidence](../../PLANS.md#record-the-outcome). A passing automated report grants no publication authority.

### Before a future public beta

Keep both manifests private during rehearsal. Resolve the [package review](../design/package-review.md)
and [release decisions](migration.md#release-decisions-still-required) first.
After ownership is agreed, review a separate release workflow that binds
the approved repository, tag, workflow and environment to an npm
[trusted publisher](https://docs.npmjs.com/trusted-publishers/). Require
approval for the exact archive and restrict identity permissions to that
job. Verify the registry integrity, provenance and fresh installation
before announcing the beta. If verification fails, pause promotion,
restore the previous verified tag when available and document the affected
version. Issue a corrected build under a new version.

## Reproduce the private ZIP

The [dev.43 recipe](../../test/private-build/reproduce.py) checks the
complete 21-file evaluation archive, including the [original evaluation
note](../../test/private-build/evaluation.md), license, workers, checksums
and inventory. It reads the packages from a second checkout so the
inventory records the exact build revision. Use Node 24.24.0, npm 11.21.3
and Python 3.9 or later. From the current fork checkout with Git history,
choose a new directory and output path.

```sh
git clone --no-checkout . ../brainbrowser-baseline
git -C ../brainbrowser-baseline checkout --detach 7b02c3b6d4fa727818a26e9236eb9269eb69973a
npm --prefix ../brainbrowser-baseline run setup
npm --prefix ../brainbrowser-baseline run test:candidate
python3 -I test/private-build/reproduce.py ../brainbrowser-baseline ../brainbrowser-private-7b02c3b.zip --check-consumers
```

Omit the output path to skip saving the ZIP. The script writes only
to a new file after verifying SHA-256
`4d60ffce6392265fb6c81aff11b63b98a0e957b324717bfa00133e3ce9f54e91`.
To compare a copy you already have, use `shasum -a 256` on macOS,
`sha256sum` on Linux or `Get-FileHash` in PowerShell.

For rollback use the [dev.42 recipe](https://github.com/dlq/brainbrowser/tree/9a2a922cc99fa74fa1db343b9ea5dfa6da1f2218/test/private-build)
with [`c8a6095`](https://github.com/dlq/brainbrowser/tree/c8a60953eb0c81d85a543e519e8558906778d61d).
Its ZIP has SHA-256
`7a0a4307de748617fcfedc922f150d53143aa59d25e09b891780eacec7c25a6c`.
The geometry package and classic files are identical. On dev.42, check
the exported image for blank panels and hide annotation objects directly.
The [previous inventory guide](https://github.com/dlq/brainbrowser/blob/9a2a922cc99fa74fa1db343b9ea5dfa6da1f2218/docs/guides/candidate-inventory.md#reproduce-the-private-zip)
also records the dev.41 rollback build.

After the ZIP hash matches, `--check-consumers` extracts it in a temporary
directory and verifies every file against `SHA256SUMS`. It installs each
tarball offline in a separate project with its own empty npm cache.
The [consumer](../../test/private-build/consumer.mjs) imports every public
entry point. Geometry reads ranges and the viewer reads gzip bytes from
the same reflected scan. Both must recover (4, 26, 42) mm and the four
samples 323, 1323, 2323 and 3323. Omit the flag to skip extraction and installation.

The [private build workflow](../../.github/workflows/private-build.yml)
repeats the pinned build and offline checks on Linux, Windows and macOS
on every push, pull request and manual run. The [package workflow](../../.github/workflows/geometry-package.yml)
tests the current checkout on the same events.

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
require review wherever they are distributed. The viewer includes
[Viridis colour stops](../design/package-review.md#license-text-and-provenance).
Example datasets, icons, external colour maps, optional decoders such as
Daikon, host-supplied libraries and older builds are outside this candidate. See the
[dependency review](../design/dependencies.md) before adding them.
