# Controls and shortcuts

[Open your own scan](getting-started.md) or try the [examples](examples.md).
Click or tap a slice to move the crosshair. Drag with the mouse to follow
a structure. The three slices meet at the selected point.

In the examples, focus a slice with the keyboard to hear its position,
voxel value and controls with a screen reader. Changing the language
of this page reloads the example.

## Adjust image contrast

In the public T1 example, pick a voxel and watch its value as you move
**Contrast**. Slide left to bring out small intensity differences. Slide
right to show a wider range. Try **Colour map** to see the same point in
Viridis or Hot. The measured value stays the same.

<!-- MRI preview -->

The slider changes the width of the display window around a fixed level
of 75. **Reset** returns to the centre voxel and the original range of
0 to 150. The [file viewer](../../examples/consumer/index.html) sets
the range automatically. To set your own lower and upper limits in an
app, see [`viewer.setDisplay`](../../src/viewer/README.md#controls-and-state).

To compare measurements from different acquisitions at the same location,
see [registered contrasts](inspection.md#compare-registered-contrasts).

## Keyboard controls

Press **Tab** until the desired slice has keyboard focus. **Shift + Tab** moves focus back.

| With a slice focused | Action |
| --- | --- |
| Arrow keys | Move one voxel in the direction shown on screen. |
| Page Up or Page Down | Step to the previous or next slice. |
| Home or End | Jump to the first or last slice. |

In a lightbox, Page Up and Page Down move between tiles.
Press **Enter** or **Space** to select the focused tile.

Screen reader descriptions include the slice orientation, position,
zero-based frame index and value. Keyboard selections update a status message. Playback skips
per-frame announcements.

## Follow a time series

Open a 4D file in the [scan viewer](../../examples/consumer/index.html).
Press **Play** or use the frame slider. Click the plot to jump to a frame.
The playback slider numbers frames from 1. The API and **Measurement details**
use zero-based frame indices: frame 4 on the slider has index 3. Measurement
details also show the unrounded intensity and world position in millimetres
when available.
**Save finding** keeps one point in memory for the current scan.
**Restore finding** verifies its value and returns to that point and frame
in the slice view. Reopen **3D cutaway** to explore the restored location.

Local playback targets two frames per second. Elapsed time, when available,
comes from the scan. For more than 4,096 frames the plot and sample mean use
up to 4,096 evenly spaced frames. The readout uses the selected frame.

## Compare scans

Choose **Compare scans** with a second scalar image or label map already
registered to the first image. Check that both headers place the same
anatomy at the same coordinates in millimetres. Matching dimensions alone
cannot establish this. Confirm the shared space, then choose **Open image B**.
The viewer samples the nearest voxel in B for each location in A. It does
not compute an alignment.

Try **Intensity**, **Label boundaries** or **Filled labels** and change
the opacity. A single frame stays fixed. A series needs the same number
of frames as A and follows its frame index. Check the acquisition timing
yourself. The overlay appears only on slices. The plot, saved finding
and 3D view use A. Choose **Remove B** before opening another comparison.
For checkerboard, flicker and verified pairs, try the
[paired QC demo](../../examples/consumer/review.html) with known test images.

## Save a PNG

In the [scan viewer](../../examples/consumer/index.html) choose **Save PNG**
to download the visible scan panels, including the cutaway when active.
Check for identifying details before sharing. The PNG omits the signal plot
and the public fMRI sample’s 1 mm anatomical backdrop.
Use **Save finding** to retain the measured position and frame in this tab.

## Read the voxel value

**Voxel** gives the three positions along the file’s stored axes, counting
from zero. **Value** is the image intensity at that point in the current
frame. Changing the display contrast leaves the measurement unchanged.

Read the edge labels for left and right (L/R), front and back (A/P) and
top and bottom (S/I). If you see **i**, **j** and **k** instead, the viewer
could only establish storage order. Check the [image coordinates](../formats/nifti-affine.md)
before comparing locations across scans.

## T1 MRI

On the public [Examples page](examples.md), **Reset** returns to the
centre of the T1 sample. In the [file viewer](../../examples/consumer/index.html),
**Load sample** replaces your scan with the sample. **Close scan** clears
the display and cancels a pending load.

The public site also offers **Load fMRI sample**. The offline guide
includes a synthetic sample for practising slice navigation and playback.

## Resting-state fMRI

Choose a point and press **Play**. Click the plot or focus the slider
and use the arrows to inspect a frame. The [colours](examples.md#playback)
show differences from each voxel’s eight-frame mean. Turn off **Show
change** to hide the matched 1 mm T1 anatomy and see the original 3 mm
greyscale image. Comparing a second scan temporarily hides this change map. The plot and the readout
always show the original signal.

## 3D cutaway

Drag to rotate, use the wheel to zoom and click or tap to pick a point.
Move the crosshair in a linked slice to shift the [cut planes](cutaway.md).
**Reset view** restores the initial angle, cut and selection.

With the volume focused, use the arrows to rotate and **+** or **−** to
zoom. Press **Enter** to aim, move the ring with the arrows and press
**Enter** again to pick. **Escape** cancels aiming.

## Linked cortical surfaces

Drag the cortex or use the arrows to rotate without changing the
selection. Click, tap or choose **Next point** to move the sagittal
slice. A dashed ring marks a point hidden behind the visible surface.
Moving the crosshair in the slice highlights the [nearest vertex](surface-link.md)
on the left cortex within 4 mm.
