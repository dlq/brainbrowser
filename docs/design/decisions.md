# Architecture decisions

These decisions apply to the private fork preview. The [roadmap](../../PLANS.md)
records what still needs verification. Revisit a decision when its assumptions
change and record the compatibility impact in the [changelog](../../CHANGELOG.md).

## 1. Store a voxel and its provenance

**Problem.** Reversing or permuting stored axes can change the meaning of a
voxel triple across viewers. A round trip can pass with the wrong anatomy.

**Decision.** Use zero-based centres in original file order for samples and
saved positions. Keep the source ID, revision, frame, affine choice and units
with the measurement. Space-tag commands. Derive RAS indices and world mm
from the selected transform. Preserve obliquity and shear. Mirroring affects
only the screen mapping.

**Consequence.** Without a usable physical transform, a host can still inspect
indices. It must supply registration to link different spaces. Check
[the worked example](../formats/nifti-volume.md#one-reflected-and-permuted-voxel)
and [independent landmarks](../../test/nifti-reference/README.md) when changing
an inverse or a convention.

## 2. Let the host authorize reads

**Problem.** A webpage, portal and extension have different credentials,
range support and memory limits. A partial download can still fail.

**Decision.** Accept immutable bytes, streams and exact ranges. The host
owns authorization and chooses the snapshot and budget. Verify lengths
and clean EOF, tag previews and drop them on failure. Pin every HTTP
range to a strong ETag. Use an explicit trusted index to seek across
independently gzipped blocks.

**Consequence.** The [readers](../formats/progressive.md) do no dataset
discovery. A borrowed decoder, native decompressor and transport can have
additional memory costs. The host must honour abort signals to stop real
I/O. A regular gzip member requires forward decoding.

## 3. Gate features at runtime

**Problem.** Editor engines, desktop browsers and GPU drivers vary even
within one application version.

**Decision.** Ship ES2022 modules. The DOM viewer requires Canvas 2D and
modern AbortSignal APIs. Gzip needs DecompressionStream. Load the WebGL2
renderer on demand and test capacity before upload. Keep CPU measurements
available when GPU allocation fails.

**Consequence.** CI checks Chromium, Firefox, WebKit, a Safari smoke case
and a [desktop webview matrix](../guides/webview.md). These results apply
to the tested versions. A long-term browser support window needs named
owners and real host validation.

## 4. Keep renderer ownership explicit

**Problem.** Surface intersections refer to original vertices. Volume
samples refer to a stored voxel and frame. Both need the same anatomical
position without sharing a renderer lifetime.

**Decision.** Use a single-frame WebGL2 scalar texture and crosshair planes
in physical RAS. Keep the optional surface adapter separate and accept the
host's Three.js module. Hosts own the scene and explicit registrations.

**Consequence.** The viewer can drop GPU resources and keep linked slices.
Surface clients can keep their renderer across mesh replacements. Verify
[oblique rays](../../test/verify-volume3d.mjs), [worker indices](../../test/verify-modern-surface.mjs)
and disposal independently. Retain the classic renderer through its migration.

## 5. Separate private packages from classic assets

**Problem.** Headless analysis should require no DOM. Existing script
clients need matching global bundles and worker paths.

**Decision.** Package geometry separately and include a matching copy in
the DOM viewer. Avoid runtime package downloads. Ship TypeScript source,
declarations, maps and license with both. Rebuild the classic artifacts
from locked tools and retain their script entry points.

**Consequence.** Use the viewer's geometry subpath in an embedded client
to avoid duplicate modules. Check [candidate hashes](../guides/candidate-inventory.md)
before local handoff. Both packages stay private pending redistribution,
signing, maintenance and registry decisions.
