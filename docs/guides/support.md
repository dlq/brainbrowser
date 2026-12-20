<a id="api-support-and-license"></a>

# API support and licence

For a browser app, install the [private viewer archive](installation.md#get-the-viewer-archive).
It includes geometry and TypeScript declarations. Pin the exact archive while
the library is in preview. The following decisions describe this fork.

## Which imports should I use?

| Import | Intended use |
| --- | --- |
| `@brainbrowser/viewer` | Start here for loading, linked slices, navigation, playback, overlays, saved findings, PNG export and disposal. |
| `@brainbrowser/viewer/geometry` | Use for coordinates, measurements, comparisons and registration in a viewer app. |
| `@brainbrowser/viewer/locales` | Use the [English and French messages](../../src/viewer/README.md#change-the-viewer-language) or translate a catalogue for your app. |
| `@brainbrowser/viewer/slices` | Advanced use when your app manages drawing and disposal directly. |
| `@brainbrowser/viewer/surface` | Advanced use with decoded meshes and a [host-supplied Three.js engine](../../src/viewer/README.md#optional-surface-adapter). |
| `@brainbrowser/viewer/volume3d` | Experimental, including 3D controls on the main viewer. Keep slices available on devices where WebGL2 fails. |
| `@brainbrowser/geometry` | Separate private preview for headless clients. Import from the package root. |

Use **one geometry instance** for live operations. For example, a displacement
field created by a separate copy of the geometry package cannot be verified
by the viewer. Create it with `@brainbrowser/viewer/geometry`. When transferring
a [finding](deformation.md) between apps, resolve its references and reconstruct
the field from the matching data in the receiving app.

The standalone package's 19 subpaths still work for existing code. New code
should import names from its root. The [implementation helpers](../design/public-api.md#implementation-helpers)
on eight of those paths have no compatibility guarantee. An entry in the API
reference describes a name you can import. It does not guarantee stability.

## Beta compatibility

The proposed beta covers the viewer, including its bundled geometry.
Use the [example checks](../../test/consumer-examples.mjs) and the
[validation history](../research/validation.md) to reproduce the evidence.
The environments below describe the evaluation. A minimum supported
browser version and maintenance window still need maintainer approval.

| Environment | Scope of checks | Limits |
| --- | --- | --- |
| Chromium 160, Firefox 162, WebKit 27.2 | Playback, linked slices, saved records, rollback, disposal and file handling | Playwright engines. Browser-specific graphics and screen readers require separate checks. |
| Safari on hosted macOS | Registered picks, PNG, readouts, saved findings and teardown | Smoke test only. WebKit automation cannot confirm VoiceOver speech. |
| Linux, Windows, macOS | Offline npm installs, clean reinstall, TypeScript imports, plain HTML, React and Vue examples | Node 24.24.0 and npm 11.21.3 are the build pins. The viewer requires a browser DOM. |
| Editor webview and portal | [VS Code](webview.md) and [CBRAIN](portal.md) compatibility fixtures | Host deployment, access control and choice of default viewer stay with the application. |
| WebGL2 volume rendering | Numeric rays, cutaway, picking, context recovery and slice fallback | Experimental. Discrete GPU and physical sleep and resume trials remain open. |

The four standalone [examples](examples.md) support keyboard navigation. Automated
tests use the [synthetic scan](../../examples/consumer/index.html#synthetic)
to check narrow layouts and visible focus. Independent
anatomy, screen-reader and first-use trials remain open. Keep the
[private reporting instructions](../../SECURITY.md) with evaluation builds.

## What changes between versions?

The viewer is first in line for a beta. Standalone geometry stays private.
For now, use the [migration guide](migration.md) to check saved data and
roll back with the previous archive and lockfile. From the first stable
version, breaking changes to supported APIs, coordinate conventions or saved
records require a major release. See the [deprecation policy](../design/public-api.md#versioning-and-deprecation).

<a id="source-and-license"></a>

## Source and licence

[How to cite BrainBrowser](credits.md) includes the original paper and
the CBRAIN, MCIN and contributor credits.

BrainBrowser uses [AGPL-3.0-or-later](../../LICENSE). You may copy, modify
and redistribute the software under those terms. It comes without warranty.
Read the [full licence and application instructions](https://spdx.org/licenses/AGPL-3.0-or-later.html).

- Look for `NOTICE.txt` and `LICENSE` in the installed package directory.
  The viewer includes TypeScript sources in `dist/source/`. Standalone
  geometry includes them at the package root. Use the kit's `inventory.json`
  to match the archive hash and find the source commit for build scripts.
- [Download the source ZIP](https://github.com/dlq/brainbrowser/archive/refs/heads/dev.zip)
  for this documentation build. Follow the [setup instructions](../../CONTRIBUTING.md#set-up-a-checkout),
  then run `npm run docs:pages` to rebuild the public examples. A local
  build without `GITHUB_SHA` links to the default branch. For a private
  archive, use the exact source revision recorded in its [inventory](candidate-inventory.md).
- The [original project notice](../../license-header.txt) credits The Royal
  Institution for the Advancement of Learning, McGill University, © 2011.
  The dlq fork added the TypeScript geometry library, viewer and examples
  on 16–19 December 2026. See the [change log](../../CHANGELOG.md).
- The viewer approximates Viridis with nine colour stops. Credit for the
  [CC0 colour data](https://github.com/BIDS/colormap/blob/bc549477db0c12b54a5928087552ad2cf274980f/colormaps.py#L1-L13)
  goes to Nathaniel J. Smith, Stefan van der Walt and Eric Firing.
- The public examples use a brain-extracted T1 image and eight frames
  of masked resting-state fMRI, plus the matching left cortical surface
  from the [CC0 dataset](https://github.com/dfsp-spirit/sub-01-derived#license).
  The fMRI frames were acquired two seconds apart.
  See the [scan sources, processing steps and checksums](../../examples/scans/README.md).
  The npm packages and offline guide contain no MRI data or cortical mesh.

## Shipping a host application

Check the files your users actually receive. An app bundler can remove the
licence comments from every output file. Include a visible source and licence
link, keep credits and dated modification notices, and provide matching
source and build instructions. Check lazy chunks as well as the main script.

Review the [distribution and remote interaction terms](https://spdx.org/licenses/AGPL-3.0-or-later.html)
for your deployment. Sending JavaScript to a browser supplies a copy.
Section 13 separately addresses remote users of a modified program that
supports network interaction. Have the responsible reviewers determine the
scope of the covered work for your integration. The [package review](../design/package-review.md)
records the tested build and its limits.
