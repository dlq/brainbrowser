// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ScalarImage } from "../geometry/scalar-image.mjs";

// A host can keep a view (or a detached method) after unloading a scan.
// Give it no path back to the viewer, the provider or a revoked sampler.
export function imageAccess(source: ScalarImage | undefined) {
  function current(): ScalarImage {
    if (!source) throw new DOMException("Image no longer loaded", "InvalidStateError");
    return source;
  }
  const presentation = source?.presentation && Object.freeze<NonNullable<ScalarImage["presentation"]>>({
    get window() { return current().presentation!.window; },
    get inverted() { return current().presentation!.inverted; },
    ...(source.presentation.isPadding && {
      isPadding(position, frame) { return current().presentation!.isPadding!(position, frame); }
    })
  });
  const image = Object.freeze<ScalarImage>({
    get dimensions() { return current().dimensions; },
    get rasDimensions() { return current().rasDimensions; },
    get diagnostics() { return current().diagnostics; },
    get transform() { return current().transform; },
    get timing() { return current().timing; },
    get frames() { return current().frames; },
    ...(presentation && { presentation }),
    locate(position) { return current().locate(position); },
    sample(position, frame) { return current().sample(position, frame); }
  });
  return { image, release() { source = undefined; } };
}
