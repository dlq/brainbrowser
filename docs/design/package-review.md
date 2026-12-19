# Private npm archive review

This review covers two local previews. Keep both private pending the
[release decisions](../../PLANS.md#npm-release-strategy). The viewer
includes geometry, so its review covers both source trees even if
the standalone package ships later.

| Archive | Bytes | Files | SHA-256 |
| --- | ---: | ---: | --- |
| `build/viewer/brainbrowser-viewer-0.0.0-dev.51.tgz` | 330,974 | 241 | `8a98937bc0d8736669f5d131723adcee5556c38692ff12b9adb35a0f8b0b6e81` |
| `build/geometry/brainbrowser-geometry-0.0.0-dev.36.tgz` | 171,014 | 150 | `65f250eb90fe1e37f11bfeb7c2d3c70ff5aae31726883e34fe2a89ffc1b47529` |

Compared with viewer dev.50 and geometry dev.35 from
[the previous checkout](https://github.com/dlq/brainbrowser/tree/157594f7e3918b2bbe798e032199633135707c99),
only `package.json`, `README.md` and `dist/api.html` changed in each archive.
All source modules, runtime JavaScript, type declarations and maps match
their predecessors byte for byte. The new metadata points to the fork,
the package guide and the [reporting instructions](../guides/troubleshooting.md#ask-for-help).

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
  the license bytes and rejects missing or changed source notices.
- Neither archive declares runtime dependencies or install hooks. The
  [surface adapter](../../src/viewer/surface.mts) accepts Three.js from
  the host. Neither contains Three.js, classic bundles or workers, sample
  scans, meshes or host code. Review any added assets separately.

## Before a public beta

1. Ask maintainers to confirm attribution and change notices for the typed
   sources, including the [NIfTI reader](../../src/geometry/nifti-codec.mts).
   The [historical quaternion investigation](../research/provenance.md#nifti-quaternion-translation)
   covers only the classic loader. Confirm the intended license text and
   version choice with the responsible reviewers.
2. Check notice delivery in an actual bundled application. Only 29 of 47
   viewer JavaScript files and 22 of 29 standalone JavaScript files retain
   the SPDX line. No generated declaration retains it. Decide how to provide
   notices, matching source and build instructions for each distribution
   and hosted deployment. The package build scripts depend on the repository.
3. Save the [candidate inventory](../guides/candidate-inventory.md) with
   the exact archives and source revision. Run `node scripts/candidate-inventory.mjs --check`
   from a clean, built checkout. Require matching digests and an empty
   `source.differingPaths` list. Repeat the content and notice review on
   the final archive after changing any files, including release metadata.
