# Formats and limits

## Supported NIfTI files

In the [file viewer](../../examples/consumer/index.html), choose **Open NIfTI**
and select one `.nii` or `.nii.gz` file. The viewer reads it in this tab
without uploading it. You can [open a scan](getting-started.md) this way
on the public site or in the offline guide. Other applications using
BrainBrowser decide how they handle files.

The file picker accepts single-file NIfTI-1 and NIfTI-2 images with one
number per voxel. Explore linked slices or a 3D cutaway. For a 4D series
use playback, a frame slider and the voxel signal plot. You can also
[overlay a registered image](controls.md#compare-scans) in the slices.
A separate header and image pair, colour data and complex values
are unsupported. See the [full list of voxel types](../formats/nifti-codec.md#supported-inputs).

## File size limits

The default loader budget is **256 MiB**. A small compressed file can
exceed it once decoded. For example, a 128 × 128 × 64 scan with 100
frames and 4 bytes per voxel needs 400 MiB for the image values alone.
The loader also needs working space, and the browser and display use
additional memory.

If a scan fails, try **Load sample**, then check that you have the complete
file. For a long series, an application can [load individual frames](../formats/progressive.md)
from an uncompressed file. The example reads the series sequentially.

## Browser requirements

Use a current desktop browser with JavaScript enabled. The examples use
modern JavaScript modules, Canvas 2D and `AbortSignal.any`. Compressed
files and the public MRI samples need `DecompressionStream`.

The **3D cutaway** also needs WebGL2 and `ResizeObserver`. If the graphics
context fails, keep exploring the linked slices or choose **Retry 3D**.
The linked cortical surface example uses Canvas 2D. See
[tested environments](support.md#beta-compatibility) and
[troubleshooting](troubleshooting.md#the-viewer-is-blank).

## Other formats

To open these formats, use an application that provides the appropriate
loader. The **Open NIfTI** button handles NIfTI files only.

- [FreeSurfer MGH and MGZ](../formats/mgh.md) need the viewer’s MGH option
  and scanner geometry.
- [MINC](classic.md) uses the classic volume loader.
- [DICOM](../formats/dicom.md#scope-and-limits) has an experimental plugin
  for regular monochrome image stacks. It does not de-identify files.
- [Cortical meshes](surface-link.md) need a surface reader. Linking a mesh
  to a scan also requires a verified mapping between their coordinates.
