![LOGO](https://brainbrowser.cbrain.mcgill.ca/img/bb-logo-white-mini-cropped.png)

[![Build Status](https://travis-ci.org/aces/brainbrowser.svg?branch=master)](https://travis-ci.org/aces/brainbrowser)


BrainBrowser is a JavaScript library for exploring brain images and cortical surfaces on the web. Use the **Volume Viewer** to inspect slices and voxel values in MINC, NIfTI-1 and MGH images, or the **Surface Viewer** to pick points and display measurements on 3D meshes.

This fork is working toward a simple goal. **Follow a point through the brain and see where each measurement comes from.** The [project direction](docs/modernization/positioning.md) explains how we plan to connect slices, time series and registered surfaces. The [roadmap](docs/modernization/roadmap.md) separates working prototypes from planned features.

Try the [local TypeScript and ESM package](src/geometry/README.md), [inspect a loaded NIfTI-1 image](docs/nifti-volume.md) or [load an experimental DICOM stack](docs/dicom.md). The [test guide](test/README.md) explains how to reproduce the landmark checks.

### Try the research review example

Pin a reference, compare two candidate scans and reopen a [paired finding](docs/review.md).
Inspect a shifted feature with checkerboard, flicker, signed differences or
segmentation outlines. Explore the [time series and acquisition data](docs/inspection.md),
pick a [registered surface vertex](docs/surface-link.md) or try a
[progressive NIfTI preview](docs/progressive.md). From the repository root
with Node 24 and npm 11, run

```sh
npm ci --prefix test --ignore-scripts
npm run review --prefix test
```

Open [the local example](http://127.0.0.1:8011/). It uses synthetic images
and a loopback HTTP server. For the same measurement without a browser,
run `npm run report --prefix test --silent` and compare the result to the
progressive sample's report at column 1.

BrainBrowser uses open web-standard technologies such as HTML5, CSS, JavaScript and WebGL. The Surface Viewer uses [three.js](http://threejs.org/) for 3D rendering.

Demonstrations of available functionality can be found at the [BrainBrowser website](https://brainbrowser.cbrain.mcgill.ca/).

Getting Started
---------------

To try out some BrainBrowser sample applications, simply clone this git repo, and make the **examples** directory available over HTTP. This can be done using [nano-server](https://www.npmjs.org/package/nano-server):

```Shell
  $ git clone https://github.com/aces/brainbrowser.git
  $ npm install -g nano-server
  $ nano-server 5000 brainbrowser/examples
```

Note that [nano-server](https://www.npmjs.org/package/nano-server) is recommended because it can send **gzip** compressed versions of requested files. If a server without this functionality is used, files in **brainbrowser/examples/models/** and **brainbrowser/examples/color-maps/** will have to be **gunzipped**.

Once the server is running, navigate to to appropriate address (localhost:5000 in the above example) in your browser and select either of the **Surface Viewer** or **Volume Viewer** sample applications.

Surface Viewer
--------------

The BrainBrowser Surface Viewer allows users to display and manipulate 3D surface data. The Surface Viewer is invoked by calling **BrainBrowser.SurfaceViewer.start()** with the id of the HTML element into which the viewer will be inserted, and a callback function to which a [viewer object](https://brainbrowser.cbrain.mcgill.ca/documentation/brainbrowser/surface-viewer/viewer) will be passed:

```JavaScript
  BrainBrowser.SurfaceViewer.start("viewer-div", function(viewer) {
    // Manipulate viewer object here.
  });
```

Full documentation of the Surface Viewer API can be found [here](https://brainbrowser.cbrain.mcgill.ca/documentation/brainbrowser/surface-viewer/index).

Volume Viewer
--------------

The BrainBrowser Volume Viewer allows users to display and manipulate volumetric data in a slice-by-slice manner. The Volume Viewer is invoked by calling **BrainBrowser.VolumeViewer.start()** with the id of the HTML element into which the viewer will be inserted, and a callback function to which a [viewer object](https://brainbrowser.cbrain.mcgill.ca/documentation/brainbrowser/volume-viewer/viewer) will be passed:

```JavaScript
  BrainBrowser.VolumeViewer.start("viewer-div", function(viewer) {
    // Manipulate viewer object here.
  });
```

Full documentation of the Volume Viewer API can be found [here](https://brainbrowser.cbrain.mcgill.ca/documentation/brainbrowser/volume-viewer/index).

Contributing
------------

Please see the [Contribution Guidelines](https://github.com/aces/brainbrowser/blob/master/CONTRIBUTING.md).
