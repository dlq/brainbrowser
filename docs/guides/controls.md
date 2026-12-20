# Controls and shortcuts

[Open your own scan](getting-started.md) or try the [examples](examples.md).
Click or tap a slice to move the crosshair. Drag with the mouse to follow
a structure. The three slices meet at the selected point.

<!-- MRI preview -->

## Keyboard controls

Press **Tab** to focus a slice. **Shift + Tab** moves focus back.

| With a slice focused | Action |
| --- | --- |
| Arrow keys | Move one voxel in the direction shown on screen. |
| Page Up or Page Down | Step to the previous or next slice. |
| Home or End | Jump to the first or last slice. |

In a lightbox, Page Up and Page Down move between tiles.
Press **Enter** or **Space** to select the focused tile.

Screen reader descriptions include the slice orientation, position and
value. Keyboard selections update a status message. Playback skips
per-frame announcements.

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

The remaining views use the public example data. The offline guide
includes a synthetic sample for practising slice navigation and playback.

## Resting-state fMRI

Choose a point and press **Play**. Click the plot or focus the slider
and use the arrows to inspect a frame. The [colours](examples.md#playback)
show differences from each voxel’s eight-frame mean. Turn off **Show
change** to see the original greyscale image. The plot and the readout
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
