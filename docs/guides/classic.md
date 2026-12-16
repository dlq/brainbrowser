# Classic viewers

From a Git checkout with Node 24, run `npm run classic`. Open
[the classic examples](http://127.0.0.1:8000/) and choose the Volume Viewer
or Surface Viewer. To change the port on macOS or Linux, run
`PORT=8080 npm run classic`. Stop the server with Ctrl+C.

The local server serves tracked example files, viewer source, workers and
converter scripts on loopback. It serves compressed models and colour maps
at their uncompressed names with the gzip content encoding. A plain static
server needs the same mapping or uncompressed copies. Host the files over
HTTP so workers and image requests share an origin.

## Embed a viewer

The [volume page](../../examples/volume-viewer-demo.html) and
[surface page](../../examples/surface-viewer-demo.html) show the script
order and configuration. After loading the appropriate scripts, create a
container and start the matching viewer.

```html
<div id="slices"></div>
<div id="mesh"></div>
<script>
  BrainBrowser.VolumeViewer.start("slices", function(viewer) {
    // Configure the colour map and volume descriptors here.
  });
  BrainBrowser.SurfaceViewer.start("mesh", function(viewer) {
    // Load a model and its measurements here.
  });
</script>
```

For the classic APIs see the [Volume Viewer](https://brainbrowser.cbrain.mcgill.ca/documentation/brainbrowser/volume-viewer/index)
and [Surface Viewer](https://brainbrowser.cbrain.mcgill.ca/documentation/brainbrowser/surface-viewer/index).
The latter renders meshes with three.js. It does not raycast scalar images.
Both viewers share global configuration and lack complete teardown. See
the [audit](../audit.md) before embedding repeated mounts in a portal.

## Convert MINC files

Install the external MINC tools `mincinfo` and `minctoraw` on PATH.
Choose either converter. Each writes a JSON header and normalized raw
data in the current directory, replacing existing files with the same names.
Use a fresh output directory for important data. A failed final rename
can leave a mismatched pair.

```sh
node scripts/minc2volume-viewer.js -T int16 /path/to/scan.mnc
python3 scripts/minc2volume-viewer.py -T int16 /path/to/scan.mnc
```

The default output type is uint8. Supply `scan.mnc.header` and
`scan.mnc.raw` together to the viewer. The [converter tests](../../test/minc-converter.test.mjs)
use stand-in executables and check timing, arguments and error handling.
A comparison with independent MINC binaries remains a release check.
