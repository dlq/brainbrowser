<a id="brainbrowser-for-developers"></a>

<a id="explore-brain-scans-in-your-browser"></a>

# Explore a scan. Reproduce a finding.

Pick a point in a brain scan. Follow its signal over time or find the
same point on the cortex. BrainBrowser is an open-source library for
neuroimaging research.

- [Open your own NIfTI](../../examples/consumer/index.html)
- [Embed BrainBrowser in your app](installation.md)

<!-- MRI preview -->

## Open a scan

Choose **Open NIfTI** in the [scan viewer](../../examples/consumer/index.html)
to read a `.nii` or `.nii.gz` file in this tab. Your file stays on your
device. You can also [try the examples](examples.md) without a file.

Drag the crosshair to see where the slices meet. Use the arrow keys to
move one voxel at a time. See the [controls and shortcuts](controls.md)
or check the [file formats and size limits](formats.md).

## Reproduce a finding

Try the [T1 measurement](reproducibility.md). Move one voxel to the right
in the axial slice, save the reading and explore another part of the scan.
When you restore the finding, BrainBrowser checks the image revision,
the grid and the value at the saved location.

To check two measurements together, open the
[paired QC demo](../../examples/consumer/review.html). The images store
their voxels in different orders. Compare the values at one physical point.

<a id="install-the-viewer"></a>

## Embed the viewer

The modern viewer is a private preview. [Get the viewer archive](installation.md#get-the-viewer-archive)
and put it beside your app’s `package.json` before installing it with npm.

```sh
npm install ./brainbrowser-viewer-0.0.0-dev.61.tgz
```

<a id="show-a-scan"></a>

[Start a project](integrations.md#start-a-new-project) with HTML, TypeScript,
React or Vue. To add the viewer to an existing page, follow the
[first viewer guide](first-viewer.md). Your app chooses the files and controls.
BrainBrowser draws the images and keeps the views in sync.

## Credit the work

[Trace the example data](examples.md#scan-sources) from the original
scans to the images on this page. When you share your results,
[cite BrainBrowser and the data](credits.md).

BrainBrowser is part of [CBRAIN](https://github.com/aces/cbrain) at the
[McGill Centre for Integrative Neuroscience (MCIN)](https://mcin.ca/about-mcin/).
