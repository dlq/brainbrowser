# Reproduce a finding

A finding ties a measured value to one image revision, voxel and frame.
Try restoring a point in the sample scan, then check how the frame
number affects a measurement.

<!-- MRI preview -->

## Save and restore a voxel

1. Open [Findings](../../examples/consumer/findings.html). On the public
   site, the T1 starts at stored voxel **(88, 96, 88)** with value **48**.
2. Focus the axial slice with Tab and press Right Arrow once. The
   readout should show **(89, 96, 88)** with value **39**.
3. Choose **Save finding**. Expand **Saved JSON** to inspect the source
   revision, stored voxel, frame and value. Voxel and frame indices start
   at zero.
4. Click elsewhere, then choose **Restore finding**. Check that the
   crosshair and readout return to the saved point. The viewer checks
   the source, grid and sample. Reloading the page clears the record.

**Offline check.** The [synthetic sample](../../examples/consumer/findings.html#synthetic)
starts at **(24, 24, 24)**. The same arrow key moves to **(25, 24, 24)**.
Both values are **144**, so compare the coordinates too.

## Check a frame in playback

Open [Playback](../../examples/consumer/playback.html) and leave the
crosshair at the centre. The slider counts from 1. In the public fMRI
sample, frames are two seconds apart. At voxel **(26, 32, 28)** the
readout falls from **174.348** on frame 1 to **160.304** on frame 6
(index 5, ten seconds later).

Turn **Show change** off and on at frame 6. The readout stays **160.304**.
The colour shows a change of **−10.005** from the eight-frame mean of
**170.309**. These colours alone cannot establish brain activation.
The T1 and fMRI have different grids and coordinate spaces. Comparing
the same anatomy requires a known mapping.

**Offline check.** At **(24, 24, 24)** the synthetic series runs from
**144** on frame 1 to **192** on frame 4 (index 3).

## Share a reproducible measurement

- Record the data revision, processing steps, coordinate convention,
  units, frame index and value. Include any registration, its direction
  and the sampling method. Check the [example data and checksums](../../examples/scans/README.md).
- Record the viewer version in the footer and the exact Git revision.
  On the published site, **View source** links to the deployed revision.
  [Cite BrainBrowser](credits.md#cite-brainbrowser) and credit the data separately.
- Keep private records, filenames and notes out of public reports.
  Share a synthetic reproduction when data access is restricted.
  To reopen a [portable finding](../../src/viewer/README.md#portable-findings)
  in another app, the recipient needs independent access to the same
  image revision. The record grants no access and cannot prove authorship.
