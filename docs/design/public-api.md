# Reviewing the public API

Viewer dev.51 and geometry dev.36 are private previews. The
[baseline](../../test/public-api.txt) records what a consumer can import today.
It gives reviewers a way to spot changes before deciding what to support
in a [public release](../../PLANS.md#npm-release-strategy).

## Proposed support boundary

Start with the [viewer](../../src/viewer/package.json). Its five entry points
cover the viewer, slices, surface adapter, 3D rendering and geometry. The
bundled `@brainbrowser/viewer/geometry` exposes the same root API as the
[standalone package](../../src/geometry/package.json). A host that uses the
viewer needs only one dependency. Keep GPU rendering experimental while
the [device checks](../../PLANS.md#milestone-status) remain open.

The two packages together expose 25 import paths, 67 distinct runtime
values and 110 named types, plus three functions tagged `@internal`.
The viewer result has 25 members. Review every unmarked export as a
potential compatibility commitment, including type-only exports and
the structures returned to callers.

Before releasing standalone geometry, decide how much of its 19 subpaths
to support. Two findings deserve an explicit decision.

- **Internal exports.** `/nifti-codec` exposes `parseNiftiPrefix`.
  `/progressive` exposes `abortReason` and `loadSequentialNifti`. All
  three are marked `@internal` and absent from both geometry roots.
  Keep them outside the support promise. Prefer entry points with explicit
  export lists before a public beta. Check existing users before removing
  access through a preview subpath.
- **Unmarked helpers.** Ten more functions are reachable only from standalone
  subpaths. These are `checkedRegistration`, `mapRegisteredPoint`,
  `registeredPosition`, `checkedDeformation`, `displacedPoint`, `displacement`,
  `plainText`, `createSampledNiftiGeometry`, `sourceRef` and `nearestTransformed`.
  Document and test the ones accepted for public use. Keep the others out
  of the proposed public entry points. The check preserves all ten today.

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

## Proposed versioning and deprecation policy

- **Private previews and beta.** Pin exact versions. Give each changed
  archive a new version and record breaking changes and migration steps.
  Identify experimental APIs explicitly before inviting beta users.
- **From the first stable release.** Use patches for compatible fixes and minor versions for
  compatible additions. Reserve major versions for breaking changes,
  including removed paths, narrowed accepted inputs, changed coordinate
  conventions or unreadable saved findings. Review changes to the bundled
  geometry API against the viewer's version too.
- **Deprecation.** Mark the old API with `@deprecated`, document a replacement
  and test both paths for at least one supported minor release. Remove it
  no earlier than the next major release. Record any urgent security or
  correctness exception and describe how affected hosts can migrate.
