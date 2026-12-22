# Examples

Pick a point on one slice and find it on the other two. Drag the
crosshair or use the arrow keys to move one voxel at a time.
[Open your own NIfTI](../../examples/consumer/index.html) in this tab
or [browse the gallery](#example-gallery).

<!-- MRI preview -->

## Example gallery

Choose a title to try the example in your [browser](formats.md#browser-requirements).
**Source code** opens the files beside the running viewer. On the public
site, **Preview** changes the view above. The offline guide uses synthetic scans.

<!-- Example gallery -->

## First image

[Open the viewer](../../examples/consumer/index.html) to try a local scan
with **Open NIfTI**. The file stays in your tab. Try **Compare scans**
with a second image you know is registered to the first, or **Save PNG**
to keep a snapshot. On the public site the default T1 MRI reads **48**
at stored voxel (88, 96, 88). Try
[rotating a 3D cutaway](cutaway.md) or [picking a point on the cortex](surface-link.md).

[Viewer source](../../examples/consumer/index.mjs) · [How to embed it](integrations.md)

## Playback

[Open playback](../../examples/consumer/playback.html), select a point and
watch its value as you move the slider. The public example shows eight
frames of resting-state fMRI recorded two seconds apart, played at
four times that speed. Click the plot to jump to a frame. The slider
starts at 1 and the API starts at 0.

**Show change** compares each voxel with its own eight-frame mean.
The public example overlays fMRI signal changes (3 mm voxels) on a T1
reference (1 mm voxels) already in the fMRI coordinate space. Purple and blue mark decreases, green and yellow mark increases.
Changes below 5 signal units stay grey. The colour scale saturates at
±12 units. These display limits have no statistical meaning. Motion,
physiology and noise can all affect the signal. Turn off the overlay to
see the original images. The line and voxel readout always show the
original values.

At the starting voxel, compare frames 1 and 6. The signal falls from
**174.348** to **160.304**, against a mean of **170.309**. Choose
**Findings** in playback to inspect the same voxel and frame. If you
start in the public fMRI preview, choose **Open full viewer**, then
**Save finding**.

[Playback source](../../examples/consumer/playback.mjs) · [Plot a voxel’s signal](inspection.md) · [Frame timing](../../src/viewer/README.md#frame-timing)

## Reproducible findings

[Save a finding](../../examples/consumer/findings.html), move to a different
point, then restore the finding. Expand **Saved JSON** to
inspect the source revision, coordinates and measured value.

[Reproduce a finding](reproducibility.md) · [Findings source](../../examples/consumer/findings.mjs) · [Verify measurements across hosts](../../src/viewer/README.md#portable-findings)

For a pair of measurements, open the [paired QC demo](../../examples/consumer/review.html).
Compare known changes in synthetic images, save both values, then
[check the result](review.md#compare-two-scans-in-your-browser) after changing the view.

## Scan sources

The public examples use [CC0 MRI scans and a cortical mesh](../../examples/scans/README.md)
from the same participant. The standalone T1 and fMRI use different
coordinate spaces. The T1 reference in playback shares the fMRI space.
T1 MRI, the cutaway and fMRI start at the centre of
the selected scan. The surface view starts at a point on the left cortex
and shows the matching T1 slice.

For a [synthetic check](installation.md#verify-an-installation) online, open
[the viewer](../../examples/consumer/index.html#synthetic),
[playback](../../examples/consumer/playback.html#synthetic) or
[findings](../../examples/consumer/findings.html#synthetic).
At stored voxel (24, 24, 24) the values are **144, 160, 176 and 192**.

## Reuse the examples

To build your own viewer, [start a project](integrations.md#start-a-new-project)
with plain HTML, TypeScript, React or Vue. Each starter generates a local
`sample.nii` with the same four values as the synthetic check above.

### Copy the offline examples

After `npm run docs:build`, run `node build/docs/serve.mjs`. To reuse just
the offline examples, copy `build/docs/examples/` with its generated modules,
`vendor/` and `LICENSE`. Keep the adjacent viewer and geometry directories in
`vendor/` together. Serve `.mjs` as JavaScript. Adjust the navigation links
if you omit the surrounding guides. To reproduce the public examples with the MRI data,
[build the Pages site](../design/pages.md#build-and-verify).
