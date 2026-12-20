<a id="brainbrowser-for-developers"></a>

# Explore brain scans in your browser

BrainBrowser is an open-source library for viewing brain scans and cortical
surfaces. Try a sample here or add the viewer to your app with JavaScript
or TypeScript.

- [Open your own NIfTI](../../examples/consumer/index.html)
- [Embed BrainBrowser in your app](installation.md)

<!-- MRI preview -->

## Open a scan

Choose **Open NIfTI** in the [file viewer](../../examples/consumer/index.html)
to open a `.nii` or `.nii.gz` file. The viewer reads your file in this tab
without uploading it. No account or installation is required.

Drag the crosshair or use the arrow keys to explore three linked slices.
Play a time series, inspect a 3D cutaway, compare a registered scan or
save a finding without reopening the file.
See [controls and shortcuts](controls.md), check [formats and limits](formats.md)
or [try the examples](examples.md).

<a id="install-the-viewer"></a>

## Embed the viewer

The modern viewer is a private preview. [Get the viewer archive](installation.md#get-the-viewer-archive)
and put it beside your app’s `package.json` before installing it with npm.

```sh
npm install ./brainbrowser-viewer-0.0.0-dev.53.tgz
```

<a id="show-a-scan"></a>

BrainBrowser draws the images and handles navigation. Your app provides
the file picker and toolbar. [Build your first viewer](first-viewer.md)
or choose a [JavaScript, TypeScript, React or Vue recipe](integrations.md).

## Reproduce a finding

[Save and restore a measurement](reproducibility.md) with the scan revision,
voxel and frame. Try the [paired QC demo](../../examples/consumer/review.html)
to verify two measurements after changing the view. See the [example data and processing steps](examples.md#scan-sources)
and [how to cite BrainBrowser](credits.md).

BrainBrowser is part of [CBRAIN](https://github.com/aces/cbrain) at the
[McGill Centre for Integrative Neuroscience (MCIN)](https://mcin.ca/about-mcin/).
