# Examples

Drag the crosshair or use the arrow keys to move through the scan.
[Open your own NIfTI](../../examples/consumer/index.html) to view a file in this tab
without uploading it. The public site offers four views of the example data.

<!-- MRI preview -->

On the public site, choose **3D cutaway** to [rotate the brain and move the cut planes](cutaway.md)
or **Linked cortical surfaces** to [rotate the cortex and pick a point](surface-link.md).
Choose **Resting-state fMRI** to [plot a voxel’s signal](inspection.md).

## First image

[Open the viewer](../../examples/consumer/index.html) to try a local scan
with **Open NIfTI**. The file stays in your tab. On the public site the
default T1 MRI reads **48** at stored voxel (88, 96, 88). The offline
guide uses the [synthetic scan](#scan-sources) for all three examples.

[Viewer source](../../examples/consumer/index.mjs) · [How to embed it](integrations.md)

## Playback

[Open playback](../../examples/consumer/playback.html), select a point and
watch its value as you move the slider. The public example shows eight
frames of resting-state fMRI recorded two seconds apart, played at
four times that speed. Click the plot to jump to a frame. The slider
starts at 1 and the API starts at 0.

**Show change** compares each voxel with its own eight-frame mean.
Purple and blue mark decreases, green and yellow mark increases.
Changes below 5 signal units stay grey. The colour scale saturates at
±12 units. These display limits have no statistical meaning. Motion,
physiology and noise can all affect the signal. Turn off the overlay to
see the original images. The line and voxel readout always show the
original values.

At the starting voxel, compare frames 1 and 6. The signal falls from
**174.348** to **160.304**, against a mean of **170.309**.

[Playback source](../../examples/consumer/playback.mjs) · [Frame timing](../../src/viewer/README.md#frame-timing)

## Reproducible findings

[Save a finding](../../examples/consumer/findings.html), move to a different
point, then restore the finding. Expand **Saved JSON** to
inspect the source revision, coordinates and measured value.

[Reproduce a finding](reproducibility.md) · [Findings source](../../examples/consumer/findings.mjs) · [Verify measurements across hosts](../../src/viewer/README.md#portable-findings)

## Scan sources

The public examples use [two CC0 scans and a cortical mesh](../../examples/scans/README.md)
from the same participant. The T1 and fMRI use different grids and
coordinate spaces. T1 MRI, the cutaway and fMRI start at the centre of
the selected scan. The surface view starts at a point on the left cortex
and shows the matching T1 slice.

For a [synthetic check](installation.md#verify-an-installation) online, open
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
