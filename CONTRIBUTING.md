# Contributing to BrainBrowser

Start with [the roadmap](PLANS.md), [the audit](docs/audit.md) or a
reproducible issue. Keep related fixes small enough to test independently.
See the [documentation index](docs/README.md) for API and format guides.

## Set up a checkout

Use Git with symlink support, [Node 24.24.0](test/.nvmrc) and
[npm 11.21.3](test/package.json) to reproduce the CI packages.
The converter checks also use Python 3 and a POSIX shell. Run from the root.

```sh
npm run setup
npm run browsers -- chromium
npm test
```

Run `npm run test:boundaries` to check [module dependencies](docs/design/architecture.md#module-boundaries)
without compiling or launching a browser. The unit suite runs it too.

For a quick check before installing browsers, run `npm run report --silent`
after setup. The synthetic voxel should measure 321 on frame zero and
3321 on frame three. See the [test map](test/README.md#find-the-right-test)
to rerun just the affected component.

Setup installs the root build tools, browser tests and geometry compiler
from three lockfiles with lifecycle scripts disabled. On Linux, Playwright may also need system
libraries. CI shows its [browser installation](.github/workflows/browser-tests.yml).

| Command | What it exercises |
| --- | --- |
| `npm run build` | Rebuild classic scripts and workers plus both ESM packages |
| `npm run docs:api` | Generate the offline reference in `build/viewer/api.html` from the package declarations |
| `npm run test:classic` | Compare both tracked bundles, pako and every worker against a build in memory |
| `npm run review` | [Volume viewer](http://127.0.0.1:8011/viewer/) and synthetic comparison demo at [port 8011](http://127.0.0.1:8011/) |
| `npm run classic` | [Original viewers](http://127.0.0.1:8000/) including workers and gzip assets |
| `npm run report --silent` | A headless measurement as JSON |
| `npm run test:unit` | Strict TypeScript, Node tests, retention checks and POSIX converter tests |
| `npm run test:coverage` | [Runtime coverage](test/README.md#runtime-coverage) by component from Node, Chromium and workers |
| `npm run test:candidate` | Check the classic outputs, repack both private modules and verify their [inventory](docs/guides/candidate-inventory.md) against the committed inputs |
| `npm run test:docs` | Local Markdown links and section references |
| `npm run test:package` | Rebuild twice, compare hashes, install both tarballs offline and run JavaScript and TypeScript clients |
| `npm test` | Classic output and documentation checks, unit tests, browser workflows, remote loading checks and offline package tests |

Install more engines with `npm run browsers -- firefox webkit`, then set
`BROWSER_ENGINE=firefox` or `BROWSER_ENGINE=webkit` when running `npm test`.
See the [test guide](test/README.md) for targeted checks and benchmarks.

Run coverage and API reference generation separately. For local tarballs,
use `npm run pack:local`. To verify a candidate, run `npm run test:candidate`
after committing the build inputs. To reproduce the pinned private ZIP,
follow the [two-checkout recipe](docs/guides/candidate-inventory.md#reproduce-the-private-zip).
Review the [migration and release checklist](docs/guides/migration.md) before sharing a build.

## Work in the right layer

Start with the [source map](docs/design/architecture.md#ownership-and-dependencies)
and [test map](test/README.md#find-the-right-test). Edit the source under
`src/`. Run `npm run build:classic` after changing a classic viewer or
worker. Review the generated diff under `build/brainbrowser-2.5.6/`
separately. Keep historical distributions in `release/` intact.

- Keep geometry and sampling independent of the DOM. Use strict TypeScript
  in [src/geometry](src/geometry/). Match existing files, including explicit
  coordinate spaces, frame indices, units, invalid samples and ownership.
  Exercise exports in both the package and consumer tests.
- Put DOM and graphics code in [src/viewer](src/viewer/). Keep optional
  renderers separate. Verify selections numerically and exercise failure,
  cancellation and disposal in a browser. Both ESM packages use strict
  NodeNext TypeScript, explicit .mjs import paths and two-space indentation.
- Follow the [classic style guide](STYLE.md) inside [src/brainbrowser](src/brainbrowser/).
  Keep the callback and script-global APIs working. Optional format plugins
  live in [src/plugins](src/plugins/). Keep host policy in the host.
- Treat [BIDS Explorer and CBRAIN](PLANS.md#compatibility-with-host-applications)
  as read-only references. Exercise installed packages with isolated fixtures.
  Reproduce library bugs with a minimal public API example. Application
  adapters, controls, deployment and backend selection belong in each host.
- Prefer small, synthetic, asymmetric fixtures with expected values calculated
  independently. Check forward and inverse landmarks, failure paths and edge
  pixels. Include a failing test before a correction when practical.
- Follow the [review requirements](docs/design/acceptance.md#release-gates-and-project-practice).
  Coordinate changes require review by someone familiar with neuroimaging.
  Renderer changes require a graphics reviewer.
- Keep identifiers, private notes, image paths and clinical data out of
  logs and fixtures. Confirm provenance before adding redistributable data.
- Update the relevant guide when an API changes. Keep one active plan and
  preserve the historical baseline. Do not edit minified files by hand.
  For classic changes, [verify the generated bundle](test/README.md#classic-volume-bundle).

## Prepare an upstream change

Keep changes on the personal fork during stabilization. [Upstream submissions
are deferred](PLANS.md#upstream-contributions). Use this checklist when they resume.

The fork uses `origin` for personal branches and `upstream` for
[aces/brainbrowser](https://github.com/aces/brainbrowser). Check those
remotes first. Start from a clean checkout with your integration work saved.
The following example creates a new topic from the current upstream default.

```sh
git remote -v
git fetch upstream
git remote set-head upstream --auto
git switch --no-track -c fix/volume-keyboard-bounds upstream/HEAD
```

1. Check open issues and the [PR sequence](PLANS.md#upstream-contributions).
   Keep administrative and infrastructure work separate from imaging fixes.
2. Port only the smallest relevant source change and a standalone regression.
   Upstream may lack the fork's harness. Use the tests available on that base
   and record the command and exact versions. Demonstrate failure before the
   change and success after it.
3. Inspect `git diff --check upstream/HEAD...HEAD` and
   `git diff --stat upstream/HEAD...HEAD`. Check the actual diff too.
   Exclude generated files unless requested by upstream. If required,
   regenerate in a separate commit and record how.
4. Push the topic branch to your fork. Open a PR against the verified upstream
   base when ready. Include the symptom, expected and observed result, fixture,
   compatibility impact, checks and remaining limits. Link related work.
5. Reserve that branch for review changes. Keep new experiments on the fork.
   After merge, synchronize the fork and rerun its integration suite.
