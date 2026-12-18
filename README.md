# BrainBrowser

Explore brain images and cortical surfaces in a browser. Follow a point from
a slice to its stored voxel, world position, time series and registered
surface vertex. Save a finding and check it against the same source revisions.

This is a [development fork](https://github.com/dlq/brainbrowser) of
[aces/brainbrowser](https://github.com/aces/brainbrowser). The classic
viewers remain available. The ESM and TypeScript packages and research
workflows are experimental. No new public package has been released.

## Try the viewer and compare scans

With Git, Node 24 and npm 11, run these commands from the repository root.

```sh
npm run setup
npm run review
```

Open [the volume viewer](http://127.0.0.1:8011/viewer/). Pick the bright
sphere, play the series or try another cutaway. **Open volume** reads local
`.nii`, `.nii.gz`, `.mgh` and `.mgz` files directly in the tab. Use
**Open labels** to add a single-frame label map. If WebGL2 is unavailable
the slices remain interactive.

Open [the local review example](http://127.0.0.1:8011/). Select **Difference**
at the initial point. The two synthetic scans should differ by 80 on frame
zero. Try **Nonlinear shift**, reopen a saved pair or rotate the folded
surface. The [walkthrough](docs/guides/review.md) includes keyboard controls.

To reproduce a measurement without a browser, run `npm run report --silent`
in a second terminal. The sample at stored voxel (1, 2, 3) should be 321
on frame zero and 3321 on frame three.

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
| Run the tests or propose a change | Read [Contributing](CONTRIBUTING.md), the [roadmap](PLANS.md) and the [original fork audit](docs/audit.md). |

The [BrainBrowser project website](https://brainbrowser.cbrain.mcgill.ca/)
hosts the original demonstrations and API documentation. See the repository
[license](LICENSE) and [asset inventory](docs/research/inventory.md).
