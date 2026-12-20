# Examples

Drag the crosshair in any slice or use the arrow keys. The three views
follow the same point. Page Up and Page Down step through slices.

<!-- MRI preview -->

Try a [3D cutaway](cutaway.md), [pick a point on the cortex](surface-link.md)
or [plot a voxel’s signal](inspection.md).

## First image

[Open the viewer](../../examples/consumer/index.html) to try a local scan
with **Open NIfTI**. The file stays in your tab. On the public site the
default T1 MRI reads **48** at stored voxel (88, 96, 88). The offline
guide uses the [synthetic scan](#scan-sources) for all three examples.

[Viewer source](../../examples/consumer/index.mjs) · [How to embed it](integrations.md)

## Playback

[Open playback](../../examples/consumer/playback.html), select a point and
watch its value as you move the slider. The public example shows eight
frames of resting-state fMRI recorded two seconds apart. The slider
starts at 1 and the API starts at 0.

[Playback source](../../examples/consumer/playback.mjs) · [Frame timing](../../src/viewer/README.md#frame-timing)

## Reproducible findings

[Save a finding](../../examples/consumer/findings.html), move to a different
point, then restore the finding. Expand **Saved JSON** to
inspect the source revision, coordinates and measured value.

[Findings source](../../examples/consumer/findings.mjs) · [Verify measurements across hosts](../../src/viewer/README.md#portable-findings)

## Scan sources

The public examples use [two CC0 scans and a cortical mesh](../../examples/scans/README.md)
from the same participant. The T1 and fMRI use different grids and
coordinate spaces. Switching scans starts at the centre of each one.

For a [synthetic check](getting-started.md#run-the-examples) online, open
[the viewer](../../examples/consumer/index.html#synthetic),
[playback](../../examples/consumer/playback.html#synthetic) or
[findings](../../examples/consumer/findings.html#synthetic).
At stored voxel (24, 24, 24) the values are **144, 160, 176 and 192**.

## Reuse the examples

After `npm run docs:build`, run `node build/docs/serve.mjs`. To use only
the offline examples, copy `examples/consumer/` and add `vendor/` and `LICENSE`
from `build/docs/examples/`. Keep the adjacent viewer and geometry directories in
`vendor/` together. Serve `.mjs` as JavaScript. Keep the license and source
files with the examples. To reproduce the public examples with the MRI data,
[build the Pages site](../design/pages.md#build-and-verify).
