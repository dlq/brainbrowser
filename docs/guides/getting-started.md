# Open your first scan

[Open your own NIfTI](../../examples/consumer/index.html) or practise with
the sample. You can use the public viewer without installing anything
or creating an account.

## Open a NIfTI file

1. In the [file viewer](../../examples/consumer/index.html), choose
   **Open NIfTI** and select a single `.nii` or `.nii.gz` file.
2. Click or tap in a slice. The other two slices follow the crosshair.
   **Voxel** shows the position in the file, counting from zero.
   **Value** shows the intensity at that position.
3. Press **Tab** until the desired slice has keyboard focus. Use the arrow keys to move within it
   or **Page Up** and **Page Down** to step through slices.
4. For a time series, press **Play** or choose a frame on the plot.
   Choose **Save finding**, move to another point, then choose **Restore
   finding** to return to the saved voxel and frame.
5. Choose **Close scan** to clear the viewer or **Load sample** to
   replace your file. Either action clears the saved finding.

Use **3D cutaway** to look inside the same scan on a browser with WebGL2.
Use **Compare scans** only with a [registered second image](controls.md#compare-scans).
The linked cortical surface demo uses its own data. Check
[formats and limits](formats.md) for supported inputs, the default
256 MiB decoded size limit and browser requirements.

## File privacy

The file viewer reads your scan in this browser tab without uploading
it. A saved finding stays in memory for this load. A PNG you download
may contain identifying features. Loading the public samples downloads example data. Other applications
that embed BrainBrowser decide how they handle your files.

## Run the examples

In the public T1 MRI example, the initial stored voxel is
`(88, 96, 88)` and its value is **48**. In the dev.58 preview, French
readouts separate indices with semicolons.
Focus the axial slice and press **Right Arrow** once. The stored voxel should be
`(89, 96, 88)` and its value should change to **39**. Press **Left Arrow** to return to the centre.

<!-- MRI preview -->

Try [all four views](examples.md), learn the [controls](controls.md) or
[reproduce a finding](reproducibility.md). If the display stays blank,
[check the browser and the file](troubleshooting.md#the-viewer-is-blank).

The offline guide uses a synthetic image with value **144** at stored voxel
`(24, 24, 24)` on the first frame.
See [Verify an installation](installation.md#verify-an-installation) for
the offline checks.

<a id="get-the-viewer-archive"></a>

<a id="install-in-your-app"></a>

<a id="choose-a-recipe"></a>

## Embed in an application

[Get the archive](installation.md#get-the-viewer-archive),
[install it with npm](installation.md#install-in-your-app)
or [choose a recipe](installation.md#choose-a-recipe).
