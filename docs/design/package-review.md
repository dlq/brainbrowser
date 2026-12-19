# Private npm archive review

19 December 2026 · [Evaluation kit](../guides/candidate-inventory.md#assemble-the-dev53-evaluation-kit) · [Consumer guide](../guides/support.md)

**Keep AGPL-3.0-or-later for this fork.** The evidence below covers two
private archives and a sample build. It cannot establish rights ownership
or clear a particular host application for distribution. Both packages
remain private pending the [release decisions](../../PLANS.md#npm-release-strategy).

| Archive | Bytes | Files | SHA-256 |
| --- | ---: | ---: | --- |
| `build/viewer/brainbrowser-viewer-0.0.0-dev.53.tgz` | 332,888 | 242 | `27fb4485e0c803dd152d1a9218eab0946001116aa46bbcb3a2c0051f99550312` |
| `build/geometry/brainbrowser-geometry-0.0.0-dev.37.tgz` | 172,251 | 151 | `3e9ead57b609ae0a6810c0170c43802000cae34b9cdd9bfc6d0dc73654d6a7be` |

Compared with [viewer dev.52](https://github.com/dlq/brainbrowser/tree/18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5),
the viewer changes the playback module, its TypeScript source and both
maps, `package.json`, `README.md` and the version in `dist/api.html`.
Runtime exports and declarations are unchanged. Standalone geometry
dev.37 is byte-identical to the comparison archive. The classic surface
privacy fix is outside both npm packages.

The [source download check](../guides/candidate-inventory.md#verify-the-source-download)
rebuilds both packages from verified inputs without Git and compares
their hashes. It tests the build inputs and current availability. Review
the actual source offer and retention arrangements separately.

## Contents and attribution

- The [viewer](../../src/viewer/package.json) ships 18 viewer and 29 geometry
  TypeScript modules under `dist/source/`. The [standalone package](../../src/geometry/package.json)
  ships those 29 geometry modules at its root. The shared sources, compiled
  modules and declarations match across packages. Their maps point to
  the respective source locations.
- Both include compiler configuration, a README, an offline API reference
  and the same 32,349-byte [LICENSE](../../LICENSE). Both declare
  `AGPL-3.0-or-later`, matching every shipped TypeScript source header.
  The [independent build check](../../scripts/package-contents.mjs) pins
  the license and both notice files and rejects missing or changed
  source notices.
- Neither archive declares runtime dependencies or install hooks. The
  [surface adapter](../../src/viewer/surface.mts) accepts Three.js from
  the host. Neither contains Three.js, classic bundles or workers, sample
  scans, meshes or host code. Review any added assets separately.
  The viewer embeds a small colour table described below.

## License text and provenance

The [repository header](../../license-header.txt) identifies the 2011
McGill copyright and allows later AGPL versions. The [2014 edit](https://github.com/aces/brainbrowser/commit/e055934a2d36339c2017de0d0e86bf4631cb098e)
left sections 0–17 in `LICENSE` and dropped the closing marker and
application instructions. Compare the [earlier copy](https://github.com/aces/brainbrowser/blob/e0d37adecae1055fbc34d7bb3b59b2de67393b73/LICENSE)
and [SPDX text](https://spdx.org/licenses/AGPL-3.0-or-later.html). The hash
check preserves the current bytes. It does not decide which copy to
distribute. The [viewer notice](../../src/viewer/NOTICE.txt) and
[geometry notice](../../src/geometry/NOTICE.txt) preserve the historical
credit, warranty disclaimer and dated changes. Both identify the NIfTI
reference and point to the kit's source commit and rebuild commands.
Only the viewer includes the Viridis table and credit.

| Material | Evidence and limit of the review |
| --- | --- |
| Typed sources | All 47 module paths first appear in fork history on 16–19 December 2026. Start with the [geometry commit](https://github.com/dlq/brainbrowser/commit/ebbc2ca83621cddad4c1dd6b7dbcc38f785372a4). A Git author or SPDX header alone cannot establish authorship or permission. |
| NIfTI | The [typed reader](https://github.com/dlq/brainbrowser/commit/5a8c898e6ecdedac6a2d42ed4eaa1d61866fa444) uses precision-dependent quaternion handling and different diagonal expressions in [the codec](../../src/geometry/nifti-codec.mts). It does not import the classic translation. The [classic investigation](../research/provenance.md#nifti-quaternion-translation) cannot establish independent origin for this implementation. Verify any reused code with the authors. |
| MGH and graphics | The [MGH decoder](https://github.com/dlq/brainbrowser/commit/c142fa94507967998970d972c80fc7c8e9e1ccd6), [WebGL2 renderer](https://github.com/dlq/brainbrowser/commit/e33183dd1f1f6f16ac97cc44638f86c31d7c6877) and [surface adapter](https://github.com/dlq/brainbrowser/commit/626dfc4269d4fdc5256b75ce987125fa7a9ac30b) are typed fork modules. A host must separately inventory its rendering engine, optional decoders and datasets. |
| Viridis | All nine [viewer stops](../../src/viewer/palette.mts) match [the original data](https://github.com/BIDS/colormap/blob/bc549477db0c12b54a5928087552ad2cf274980f/colormaps.py#L788-L1043) at indices 0, 32, 64, 96, 128, 160, 192, 224 and 255, with each channel multiplied by 255 and rounded. The authors [dedicated the data under CC0](https://github.com/BIDS/colormap/blob/bc549477db0c12b54a5928087552ad2cf274980f/colormaps.py#L1-L13). Retain the credit to Nathaniel J. Smith, Stefan van der Walt and Eric Firing. |

## Bundle experiment

Only 29 of 47 viewer JavaScript modules and 22 of 29 standalone modules
retain SPDX comments. No declaration retains one. Every source map points
to the corresponding shipped source. The tarballs omit repository build
scripts and the build dependency locks. Keep the exact checkout available.

After [setup](../../CONTRIBUTING.md#set-up-a-checkout), repeat the
[offline host test](../../test/integrations/check-notices.mjs).

```sh
npm run pack:local
npm ci --prefix test/integrations --ignore-scripts
npm run test:notices
```

The [locked bundler](../../test/integrations/package.json) uses esbuild
0.28.2 with browser ESM, splitting and minification. Each client installs
one local archive. The default build retained no BrainBrowser SPDX line.
The second build adds a banner to each chunk and includes the license,
the notice copied from the installed package and matching package sources.

| Package | Default chunks with SPDX | With explicit banner | Verified typed sources | Centre voxel |
| --- | ---: | ---: | ---: | ---: |
| Viewer including lazy 3D | 0/3 | 3/3 | 47 | 144 |
| Geometry | 0/1 | 1/1 | 29 | 144 |

This checks what a host can preserve. The test does not modify the
tarballs or verify a production host's source offer. The
[documentation build](../../scripts/build-docs.mjs) links the runnable
examples to the license, credits, source archive and rebuild instructions.
Pages uses the workflow revision. A local build without `GITHUB_SHA`
links to a moving HEAD, so retain the inventory and exact revision.

## Before a public beta

1. **Review the final notices.** Resolve attribution and reused code,
   including the NIfTI question above. Confirm the license copy,
   credits, change dates and warranty text against the final packages.
   Review interface notices under [sections 4 and 5](https://spdx.org/licenses/AGPL-3.0-or-later.html).
   Version any changed archive and repeat the checks.
2. **Test access to matching source.** For downloadable code, including
   JavaScript served to browsers, check the [sections 1 and 6](../../LICENSE)
   source delivery route. Supply the matching source, build and installation
   scripts, configuration and instructions. Test the offered download from
   a clean environment. Verify availability for the required period. A
   source map, a floating branch link or copying TypeScript alone does not
   demonstrate this.
3. **Review each deployment separately.** [Section 13](https://spdx.org/licenses/AGPL-3.0-or-later.html)
   requires a prominent, no-charge source offer to remote users of a
   modified version that supports network interaction. Check the actual
   delivery and integration with responsible reviewers. Determine which
   parts of a combined application are covered before drawing conclusions
   about host code or services.
4. **Retain evidence.** Save the [inventory](../guides/candidate-inventory.md),
   final archive, source revision and delivery checks. Require matching
   digests and no differing source paths. Revisit [historical assets](../research/inventory.md)
   separately if the distribution expands beyond these typed packages.
