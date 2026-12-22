# Contributing to BrainBrowser

Base changes on **`dlq/brainbrowser:dev`**. The fork keeps `main` for
tracking [upstream](https://github.com/aces/brainbrowser). For a first change,
try the [worked example](#your-first-contribution). For an existing issue,
jump to the [source map](#work-in-the-right-layer) or [test map](test/README.md#find-the-right-test).

## Set up a checkout

Use Git, Node 24 and npm 11. The root
[.nvmrc](.nvmrc) and [packageManager](package.json) pin the versions
used in CI. If you already have a checkout on `dev`, start at
`npm run doctor`. Run commands from the repository root.

```sh
git clone --branch dev https://github.com/dlq/brainbrowser.git
cd brainbrowser
npm run doctor
npm run setup
npm run doctor -- --ready
npm run report --silent
```

Setup installs the build tools, test tools and standalone geometry compiler
from three lockfiles with lifecycle scripts disabled. Setup needs access to
the npm registry or a complete local npm cache. The second doctor check
verifies the installed versions. If Git checked
out symlinks as text files, use `npm run classic` to serve the classic demos.

The report measures a synthetic scan at stored voxel `[1, 2, 3]`
(world coordinates `[12, 26, 42]` mm). Expect **321** at frame zero and
**3321** at frame three. No browser or external data is needed for this
check or the first-contribution exercise below. Install the test browser
separately when you need browser checks.

For interactive work, run `npm run dev` and open the [viewer](http://127.0.0.1:8011/viewer/)
or [comparison demo](http://127.0.0.1:8011/). Save an edit in
`src/geometry/`, `src/viewer/` or `examples/review/` to rebuild and reload.
Try changing **Inspect volume** in [viewer.html](examples/review/viewer.html).
Check the new heading in the viewer, then undo the edit and save.

If compilation fails, check the terminal, fix the error and save again.
For a busy port, use `npm run dev -- --port 0` and open the printed URL.
Stop the server with Ctrl+C.

## Your first contribution

A time-series plot groups samples into bins. When the minimum occurs
twice in one bin, the plot should point to the **earliest frame**. The
current implementation handles this correctly. Prove that a new test
can catch a regression by briefly introducing the mistake yourself.

Start in a clean checkout with `git switch -c test/earliest-minimum`.
Append this case to [test/temporal.test.mjs](test/temporal.test.mjs).
The file already imports the function and assertion helpers.

```js
test("a repeated minimum keeps its first frame", () => {
  const [bin] = temporalEnvelope([5, 2, 8, 2], 1);
  assert.deepEqual(bin.min, { frame: 1, value: 2 });
});
```

In [src/geometry/temporal.mts](src/geometry/temporal.mts), temporarily
change `value < min.value` to `value <= min.value`. Rebuild and run just
this test file.

```sh
npm run build:geometry --prefix test
node --test test/temporal.test.mjs
```

The new case should fail. Frames 1 and 3 both contain 2, but the extra
equals sign lets frame 3 replace frame 1. Restore `value < min.value`
and rerun **both commands**. All cases should pass. Check `git diff` to
confirm that only the new test remains. This is a practice exercise.
Check for existing coverage before proposing a similar change. To finish
the exercise and discard only the practice test, review the diff and run
`git restore test/temporal.test.mjs` in the practice branch. Do not run
that command if the file contains unrelated edits you want to keep.

## Work in the right layer

| What you are changing | Where to start |
| --- | --- |
| Geometry, sampling or decoding | [src/geometry](src/geometry/) runs without a DOM. Specify coordinate space, units, frame indices and missing values explicitly. |
| DOM, canvas or WebGL | [src/viewer](src/viewer/) owns rendering. Keep optional renderers separate. Exercise cancellation, failures and disposal. |
| Classic scripts or workers | [src/brainbrowser](src/brainbrowser/) preserves script globals and callbacks. Run `npm run build:classic` and inspect the [bundle changes](test/README.md#classic-volume-bundle) separately. |
| Optional format support | [src/plugins](src/plugins/) holds plugins such as DICOM. |
| Guides, example labels or API descriptions | Update [both language editions](docs/design/pages.md#maintain-both-languages). Check terms against the [Canadian English and French glossary](docs/design/localization.md#shared-glossary). |
| Host applications | Keep [BIDS Explorer and CBRAIN](PLANS.md#compatibility-with-host-applications) read-only here. Use isolated fixtures to reproduce library issues through the public API. Hosts own navigation, deployment and backend selection. |

For a concrete code path, follow [a scan from load to selection](docs/design/architecture.md#trace-a-viewer-action).
The [architecture](docs/design/architecture.md#ownership-and-dependencies)
explains the boundaries; the [style guide](STYLE.md) explains naming.
The typed packages use strict NodeNext TypeScript with explicit `.mjs` imports. Keep historical distributions
under `release/` intact. Regenerate bundles from source instead of
editing minified files by hand.

## Choose your checks

| Goal | Command |
| --- | --- |
| Check [module boundaries](docs/design/architecture.md#module-boundaries) without a build | `npm run test:boundaries` |
| Check style and lint | `npm run format:check` and `npm run lint` |
| Apply formatting and review the changes | `npm run format` followed by `git diff` |
| Check documentation links | `npm run test:docs` |
| Find and check [translation changes](docs/design/localization.md#update-a-translation) | `node scripts/docs.mjs status` then `node scripts/docs.mjs check` |
| Exercise [the installed guides and recipes](test/README.md#library-consumers) | `npm run test:consumer` |
| Run the compiler and Node tests | `npm run test:unit` |
| Exercise viewer interactions in Chromium | `npm run test:browser` |
| Check installed packages and synthetic streams | `npm run test:integration` |
| Run the default suite | `npm test` |
| Exercise three browsers and measure coverage | `npm run test:extended` |

Before browser tests, run `npm run browsers -- chromium`. For extended
checks, install all three with `npm run browsers -- chromium firefox webkit`.
Linux may need additional [Playwright system libraries](.github/workflows/browser-tests.yml).
Converter checks also use Python 3 and a POSIX shell. See the
[test guide](test/README.md) for individual engines, optional tools,
[coverage](test/README.md#runtime-coverage) and external checks.

## Send a change for review

1. Branch from `dev`. Keep the diff small. For a bug, add a failing
   test first when practical. Use small asymmetric synthetic fixtures
   and calculate expected results independently. Include edge pixels,
   forward and inverse landmarks or failure paths as appropriate.
2. Keep identifiers, private notes, image paths and clinical data out of
   fixtures and logs. Confirm provenance before adding redistributable data.
3. Update the relevant [guide](docs/README.md) for API changes. Test public
   exports in a consumer. For documentation changes, list the sections
   reviewed in both languages and any AI assistance. Include only the
   [baseline updates](docs/design/localization.md#update-a-translation)
   for those sections. Check `git diff --check` and review generated files.
4. Push the topic branch to a fork you can write to. Open a pull request
   with **base repository `dlq/brainbrowser` and base branch `dev`**.
   Describe the problem, expected behaviour, evidence and any skipped checks.
5. Follow the [review requirements](docs/design/acceptance.md#release-gates-and-project-practice).
   Coordinate changes need a reviewer familiar with neuroimaging.
   Renderer changes need a graphics reviewer.

## Build and package

Use `npm run classic` for the [original viewers](http://127.0.0.1:8000/).
Run `npm run build` to rebuild the classic scripts, workers and both typed
packages. `npm run docs:api` generates `build/viewer/api.html`.
Run `npm run docs:serve` for the [consumer site](docs/README.md#use-the-library).
Edit the Markdown guides and examples in the checkout and restart after changes.
For local tarballs use `npm run pack:local`. After committing build inputs,
verify the [inventory](docs/guides/candidate-inventory.md) with
`npm run test:candidate`. See the [private ZIP recipe](docs/guides/candidate-inventory.md#reproduce-the-private-zip)
and [migration checklist](docs/guides/migration.md) before sharing builds.

## Prepare an upstream change

[Upstream submissions are deferred](PLANS.md#upstream-contributions).
When they resume, start from a clean checkout with your integration work
saved. Verify that `origin` points to your fork and `upstream` points to
`aces/brainbrowser`. Branch from the current upstream default.

```sh
git remote -v
git fetch upstream
git remote set-head upstream --auto
git switch --no-track -c fix/volume-keyboard-bounds upstream/HEAD
```

Check the [upstream queue](PLANS.md#upstream-contributions). Separate
administrative and infrastructure changes from imaging fixes. Port the
smallest relevant fix and a standalone regression. Record the commands,
versions, failure and success using the tests available on that base.

Review `git diff --check upstream/HEAD...HEAD`, `git diff --stat upstream/HEAD...HEAD`
and the full diff. Include generated files only if requested, in a
separate commit with reproduction instructions. Send the topic branch
for review against the verified upstream base. Include the fixture,
compatibility impact and remaining limits. Reserve the branch for review
changes. After merge, synchronize the fork and rerun integration tests.
