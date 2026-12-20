# Public API support policy

These are the fork's decisions for the [private previews](../guides/support.md).
The [baseline](../../test/public-api.txt) records everything a consumer can
import. The supported subset is narrower.

## Support boundary

**Prepare the viewer for a beta first.** Keep the standalone geometry
package private for headless evaluation. Defer a separate public package
until a consumer needs independent releases and a maintainer can support
them. Package names and release authority remain provisional.

| Entry point | Decision |
| --- | --- |
| `@brainbrowser/viewer` | Support the documented types, functions and viewer members, subject to the 3D exception below. Include disposal, ownership, cancellation, coordinate conventions and saved records in compatibility reviews. |
| `@brainbrowser/viewer/geometry` | Support the whole root, including its 45 functions and 77 exported types. Use this instance for live fields passed to the viewer. |
| `@brainbrowser/viewer/locales` | Support complete enCA and frCA catalogues for the typed viewer. Keep message keys and placeholder names stable across translations. |
| `@brainbrowser/viewer/slices` | Support direct slice drawing for hosts that manage rendering and disposal. Use `viewer.setOverlay` for overlay preparation. |
| `@brainbrowser/viewer/surface` | Support the indexed mesh adapter with the [tested Three.js r187 host](../../src/viewer/README.md#optional-surface-adapter). No general Three.js version guarantee. |
| `@brainbrowser/viewer/volume3d` | Experimental. This also applies to `viewer.setVolume`, `viewer.volumeMode`, 3D camera, cutaway and tint settings. Keep testing saved scenes and slice fallback while [device validation](../../PLANS.md#milestone-status) is pending. |
| `@brainbrowser/geometry` | Mirror the bundled root in the private standalone package. Preserve its 19 subpaths for existing preview users. Direct new code to the root. |

Together the packages expose 25 paths, 70 runtime values and 110 named
types. Of these, the five viewer entry points reach 57 runtime values and
all 110 types. The viewer object has 25 members. Preserve the structures
consumers see in signatures. Unexported declarations, renderer hooks such
as `OverlayFrame` and `VolumeTint`, and paths inside `dist/` are outside
the import contract.

The roots have matching exports. Separate installations have separate
[registries of validated fields](../../src/geometry/deformation.mts).
Reconstruct a displacement field with the receiving package from matching
data. Keep [portable references](../guides/deformation.md) separate from
live objects.

## Implementation helpers

Keep these 13 functions importable in the standalone preview only. They are
outside the supported API. Do not promote them to either geometry root or
a viewer path. The first three carry `@internal`. The other ten are
implementation details despite their presence in the generated declarations.

| Standalone subpath | Helper | Use in new code |
| --- | --- | --- |
| `/nifti-codec` | `parseNiftiPrefix` | `parseNiftiHeader` with a known file size, or `loadNiftiStream` for a sequential stream |
| `/progressive` | `abortReason`, `loadSequentialNifti` | A caller-owned abort signal and `loadProgressiveNifti` or `loadNiftiStream` |
| `/comparison` | `checkedRegistration`, `mapRegisteredPoint`, `registeredPosition` | `createComparison` for paired probing, `createGridSampler` or `reslice` for grids |
| `/deformation` | `checkedDeformation`, `displacedPoint`, `displacement` | `createDisplacementField` and its `map` method |
| `/finding` | `plainText` | `captureFinding` or `parseFinding`. Render notes as text in the host. |
| `/nifti-volume` | `createSampledNiftiGeometry` | `createNiftiGeometry` for a decoded volume or `createScalarImage` for a custom sampler |
| `/viewer-state` | `sourceRef` | Host-supplied `SourceRef` with the public state and finding APIs |
| `/voxel-geometry` | `nearestTransformed` | `locate(position).nearestStoredVoxel` for the selected sample |

Before publishing standalone geometry, use explicit re-exports to exclude
these helpers. Review existing subpath users and the [module boundary](../../test/architecture/typed.mjs)
before changing the export map. An internal viewer import can depend on
a geometry module without making every helper part of the viewer API.

## Checking a change

After [setup](../../CONTRIBUTING.md), run the focused checks from the repository root.
The ordinary unit suite also compiles these modules and checks the baseline.

```sh
npm run build:viewer --prefix test
node scripts/check-public-api.mjs
node --test test/public-api.test.mjs
```

The [checker](../../scripts/check-public-api.mjs) reads the two export maps,
imports the compiled modules and follows named exports in their TypeScript
declarations. The first section of the baseline maps each public path to
its ESM file. Each following row identifies the defining module, symbol,
signature digest, runtime kind or type, and paths without the npm scope.
`support` identifies declarations used by a signature that have no public
import path. Rows beginning with `viewer.` identify individual members of
the inferred `createViewer` result.

The checker also guards root parity, helper aliases and new subpath-only
exports independently of the saved signature hashes. Review changes to
the [helper lists](../../scripts/api-support.mjs) separately. Both the combined
reference and each package's offline reference label the relevant helpers
and experimental 3D calls.

The digest uses the first 16 hexadecimal characters of SHA-256 over the
declaration tokens. Ordinary comments and formatting do not affect it.
Parameter renames, overload order, compiler changes or a move between
files can trigger review even if callers remain compatible. The check
uses the current named ESM exports and local type references. It cannot
determine TypeScript assignability or verify behavior, saved state, browser
compatibility or the contents of a packed archive.

For an intentional change, inspect the affected `.d.mts` files under
`build/geometry/` and `build/viewer/`. Check a consumer, update the
[migration guide](../guides/migration.md) and explain the compatibility
impact. Compare a fresh baseline with the committed copy before accepting it.

```sh
node scripts/check-public-api.mjs --print > build/public-api.txt
diff -u test/public-api.txt build/public-api.txt
```

After review, copy the proposed file to `test/public-api.txt` and rerun the
checks. Include the baseline change alongside its source and regression test.

## Versioning and deprecation

- **Private previews and beta.** [Pin exact versions](../../PLANS.md#versions-and-revisions). Give each changed
  archive a new version and record breaking changes and migration steps.
  Name experimental APIs explicitly. Document changes to them even when
  no compatibility guarantee applies.
- **From the first stable release.** Use patches for compatible fixes and minor versions for
  compatible additions. Reserve major versions for breaking changes,
  including removed paths, narrowed accepted inputs, changed coordinate
  conventions or unreadable saved findings. Review changes to the bundled
  geometry API against the viewer's version too.
- **Deprecation.** Mark the old API with `@deprecated`, document a replacement
  and test both paths for at least one supported minor release. Remove it
  no earlier than the next major release. Record any urgent security or
  correctness exception and describe how affected hosts can migrate.
