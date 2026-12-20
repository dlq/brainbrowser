# Documentation

Read the guides in [Canadian English](https://dlq.ca/brainbrowser/) or
[français canadien](https://dlq.ca/brainbrowser/fr/), try the
[interactive MRI examples](https://dlq.ca/brainbrowser/examples.html) or search the
[typed API](https://dlq.ca/brainbrowser/api.html) and
[classic API](https://dlq.ca/brainbrowser/classic-api.html).

See [Citation and contributors](guides/credits.md) for the paper, CBRAIN and MCIN project history and GitHub contributors.

<a id="use-the-library"></a>

## Use the viewer

[Open a scan](guides/getting-started.md), learn the [controls and shortcuts](guides/controls.md)
or [check formats and limits](guides/formats.md). Try the [interactive examples](guides/examples.md)
and [reproduce a finding](guides/reproducibility.md). For help, see [Troubleshooting](guides/troubleshooting.md).

## Embed BrainBrowser

[Install the viewer archive with npm](guides/installation.md) and
[build your first viewer](guides/first-viewer.md). The [integration recipes](guides/integrations.md)
cover JavaScript, TypeScript, React and Vue. For a script without a DOM use [geometry](../src/geometry/README.md).

## Contribute to the project

For reporting issues, setup, tests and submitting changes, see [Contributing](guides/project.md).

After setup, `npm run docs:serve` opens a local server for the
[searchable guide](http://127.0.0.1:8012/). Use `npm run docs:build`
to prepare `build/docs/` without starting a server. This folder travels
with its own launcher, synthetic sample, private archives and API reference.
Copy it to a machine with Node 24 and run `node serve.mjs` inside it.
The [GitHub Pages build](design/pages.md) adds [two real MRI examples](../examples/scans/README.md)
and leaves the private downloads and launcher out of the public site.

## Explore further

Start with [the typed viewer](../src/viewer/README.md), [a five-minute comparison](guides/review.md), [the classic
viewers](guides/classic.md) or [the JavaScript and TypeScript package](../src/geometry/README.md).
The [roadmap](../PLANS.md) tracks active work. The
[validation history](research/validation.md) keeps results for earlier builds.
Use the [source guide](design/architecture.md#ownership-and-dependencies)
and [test guide](../test/README.md#find-the-right-test) to trace a change. Run `npm run docs:api`
after setup to generate a browsable offline reference from the emitted
TypeScript declarations in `build/viewer/api.html`.

## Embed and distribute

- [Choose supported imports and find the source and license](guides/support.md)
- [Mount two viewers, replace a load and dispose under a strict CSP](guides/embedding.md)
- [Check the installed package in a VS Code webview](guides/webview.md)
- [Test independent portal panels](guides/portal.md) and [review BIDS Explorer and CBRAIN trial results](research/host-trials.md)
- [Review compatibility changes](../CHANGELOG.md), [migration and rollback](guides/migration.md) and [verify the private candidate](guides/candidate-inventory.md)

## Research workflows

| Task | Guide |
| --- | --- |
| Save and verify a measurement or compare aligned images | [State, findings, reslicing, overlays and QC](guides/review.md) |
| Inspect time series, events, contrasts and gradients | [Measurements and acquisition data](guides/inspection.md) |
| Map a surface pick to a volume or find a nearby vertex | [Registered surface probing](guides/surface-link.md) |
| Use a known nonlinear registration | [Displacement fields, directions and masks](guides/deformation.md) |

## Formats and coordinates

| Input | Guide |
| --- | --- |
| Uncompressed scalar NIfTI-1 or NIfTI-2 | [In-memory codec and restrictions](formats/nifti-codec.md) |
| A large file or remote source | [Paged reads, sequential preview and memory benchmarks](formats/progressive.md) |
| A volume already decoded by the classic NIfTI-1 loader | [Access samples by frame](formats/nifti-volume.md) |
| Spatial metadata | [Affine selection, units and voxel conventions](formats/nifti-affine.md) |
| A regular monochrome DICOM stack | [Optional plugin and rejection rules](formats/dicom.md) |
| MINC, MGH, PNG, FreeSurfer, MNI OBJ or GIFTI | [Classic examples](guides/classic.md) and [baseline format inventory](research/README.md#technical-audit) |

The host supplies data access, registrations, source revisions and sharing
policy. Use synthetic examples in reports. Treat scans, filenames, notes
and saved measurements as sensitive.

## Development and evidence

- [Error handling and recovery](design/errors.md), [private reporting](../SECURITY.md) and [how to cite and reproduce a measurement](research/README.md#cite-and-reproduce-a-measurement)
- [Contributing](../CONTRIBUTING.md), [test guide](../test/README.md) and [current code audit](audit.md)
- [Product direction](design/positioning.md), [target architecture](design/architecture.md), [decision records](design/decisions.md), [dependency migration](design/dependencies.md) and [acceptance criteria](design/acceptance.md)
- [Viewer lifecycle and GPU benchmark](guides/benchmark-viewer.md) and [HTTP loading and playback benchmark](guides/benchmark-remote.md)
- [Historical 2.5.6 assessment](research/README.md), [experiment record](research/evidence.md), [runner comparison](research/test-runner.md), [asset inventory](research/inventory.md) and [DICOM evaluation](../test/dicom/README.md)

The archived Docular build used [its own home page](docular_brainbrowser_home.html).
The module README and test instructions stay next to the code they describe.
