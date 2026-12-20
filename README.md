# BrainBrowser

Explore brain images and cortical surfaces in a browser. Follow a point from
a slice to its stored voxel, world position, time series and registered
surface vertex. Save a finding and check it against the same source revisions.

[Documentation](https://dlq.ca/brainbrowser/) · [Try a scan](https://dlq.ca/brainbrowser/examples/) · [TypeScript and JavaScript API](https://dlq.ca/brainbrowser/api.html) · [Classic API](https://dlq.ca/brainbrowser/classic-api.html)

This is a [development fork](https://github.com/dlq/brainbrowser) of
[aces/brainbrowser](https://github.com/aces/brainbrowser). Use **`dev`**
for the current code and [contributions](CONTRIBUTING.md). The fork’s
`main` branch tracks upstream. The classic viewers remain available.
The ESM and TypeScript packages and research workflows are experimental.
No new public package has been released.

BrainBrowser is part of [CBRAIN](https://github.com/aces/cbrain) at the
[McGill Centre for Integrative Neuroscience](https://mcin.ca/about-mcin/).
See [Citation and contributors](docs/guides/credits.md) for the original
publication and project credits.

## Use BrainBrowser in an application

Start with the [first image guide](docs/guides/getting-started.md) or
[browse the examples](docs/guides/examples.md). The viewer supplies
linked canvases and keyboard navigation. Your application chooses the
file and controls. You can also [measure a scan without a browser](src/geometry/README.md).

[Get the private viewer archive](docs/guides/installation.md#get-the-viewer-archive)
and put it beside your app’s `package.json`. Run this command in that folder.

```sh
npm install ./brainbrowser-viewer-0.0.0-dev.53.tgz
```

Import `createViewer` from `@brainbrowser/viewer`. TypeScript declarations
and geometry are included. See [offline installation and npm usage](docs/guides/installation.md#install-in-your-app).

Build a [first viewer](docs/guides/first-viewer.md), choose a [JavaScript, TypeScript, React or Vue recipe](docs/guides/integrations.md),
check [formats and limits](docs/guides/formats.md) or
follow the [plain HTML example](docs/guides/embedding.md).

## Run the development demos

To work on BrainBrowser, follow the [contributor setup](CONTRIBUTING.md#set-up-a-checkout)
and run `npm run dev` in your checkout. The demos include synthetic scans.
You can try them without a dataset or a portal account.

Leave the server running and open [the volume viewer](http://127.0.0.1:8011/viewer/).
Pick the bright sphere, play the series or try another cutaway.
**Open volume** reads local `.nii`, `.nii.gz`, `.mgh` and `.mgz`
files directly in the tab. Use **Open labels** to add a single-frame
label map. If WebGL2 is unavailable the slices remain interactive.

Open [the local review example](http://127.0.0.1:8011/). Select **Difference**
at the initial point. The two synthetic scans should differ by 80 on frame
zero. Try **Nonlinear shift**, reopen a saved pair or rotate the folded
surface. The [walkthrough](docs/guides/review.md) includes keyboard controls.

Save a TypeScript change to rebuild and reload the page. Press Ctrl+C
to stop the server. For a single build served without watching files,
use `npm run review`.

**Prefer the terminal?** After setup, run `npm run report --silent`.
Stored voxel (1, 2, 3) should measure 321 on frame zero and 3321 on frame
three. The [first contribution walkthrough](CONTRIBUTING.md#your-first-contribution)
shows how to write a regression test without installing a browser.

## Choose an entry point

| I want to… | Start here |
| --- | --- |
| Link cortical surfaces to a volume | See [FreeSurfer and MGH](docs/formats/mgh.md) and [probe a registered mesh](docs/guides/surface-link.md). |
| Embed linked slices, playback and optional WebGL2 | [Install the typed viewer and mount it in a host](src/viewer/README.md). |
| Embed under a strict content security policy | Try the [plain HTML host](docs/guides/embedding.md) or the [VS Code webview](docs/guides/webview.md). |
| Open the original volume or surface viewer | Run `npm run classic` and open [the examples](http://127.0.0.1:8000/). See [embedding and MINC conversion](docs/guides/classic.md). |
| Measure an image without a DOM | [Install the private package locally](src/geometry/README.md) and [read NIfTI-1 or NIfTI-2](docs/formats/nifti-codec.md). |
| Inspect a large scan | [Read selected slices or preview a stream](docs/formats/progressive.md). |
| Evaluate other formats or registered data | See [formats, workflows and limitations](docs/README.md). |
| Review compatibility or prepare a local build | See the [changelog](CHANGELOG.md), [migration guide](docs/guides/migration.md) and [private candidate inventory](docs/guides/candidate-inventory.md). |
| Find the right test for a change | Use the [test map](test/README.md#find-the-right-test) and [contributor guide](CONTRIBUTING.md). |
| Understand the project’s direction | Read the [roadmap](PLANS.md) and [code audit](docs/audit.md). |

See the [license](LICENSE), [asset inventory](docs/research/inventory.md)
and [website maintenance guide](docs/design/pages.md).
