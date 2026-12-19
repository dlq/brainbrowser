// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Matrix, NiftiTransform, Position, ScalarImage } from "../geometry/index.mjs";
import { copyLocation, copyPoint, hostTurns, signalFrames } from "../geometry/viewer.mjs";
import type { LoadedImage } from "./input.mjs";

function matrix(input: Matrix): Matrix {
  return Object.freeze(Array.from(input, row => Object.freeze([...row]))) as Matrix;
}

function form({ code, valid, reason, matrix: value }: NiftiTransform["sform"]) {
  return Object.freeze({ code, valid, reason, matrix: value && matrix(value) });
}

function transform(input: ScalarImage["transform"]): ScalarImage["transform"] {
  const diagnostics = Object.freeze([...input.diagnostics]);
  const { selected, units, affine, affineMM, inverseMM } = input;
  if (selected === "affine") {
    return Object.freeze({
      selected,
      units,
      diagnostics,
      affine: matrix(affine),
      affineMM: matrix(affineMM),
      inverseMM: matrix(inverseMM)
    });
  }
  return Object.freeze({
    selected,
    units,
    diagnostics,
    conflict: input.conflict,
    sform: form(input.sform),
    qform: form(input.qform),
    affine: affine && matrix(affine),
    affineMM: affineMM && matrix(affineMM),
    inverseMM: inverseMM && matrix(inverseMM)
  });
}

// Copy only public metadata once per image. The decoder keeps its own mutable
// arrays and any additional fields, and continues to serve live samples.
function snapshot(source: ScalarImage) {
  const { dimensions, rasDimensions, diagnostics, timing, frames, presentation } = source;
  return {
    source,
    frames,
    dimensions: copyPoint(dimensions),
    rasDimensions: rasDimensions && copyPoint(rasDimensions),
    diagnostics: Object.freeze([...diagnostics]),
    transform: transform(source.transform),
    timing: timing && Object.freeze({ stepSeconds: timing.stepSeconds, offsetSeconds: timing.offsetSeconds }),
    window: presentation && Object.freeze([presentation.window[0], presentation.window[1]] as const),
    inverted: presentation?.inverted
  };
}

// A host can keep a view (or a detached method) after unloading a scan.
// Give it no path back to the viewer, the provider or a revoked sampler.
export function imageAccess(source: ScalarImage | undefined) {
  let active = source && snapshot(source);
  function current() {
    if (!active) throw new DOMException("Image no longer loaded", "InvalidStateError");
    return active;
  }
  const presentation =
    source?.presentation &&
    Object.freeze<NonNullable<ScalarImage["presentation"]>>({
      get window() {
        return current().window!;
      },
      get inverted() {
        return current().inverted!;
      },
      ...(source.presentation.isPadding && {
        isPadding(position, frame) {
          return current().source.presentation!.isPadding!(position, frame);
        }
      })
    });
  const image = Object.freeze<ScalarImage>({
    get dimensions() {
      return current().dimensions;
    },
    get rasDimensions() {
      return current().rasDimensions;
    },
    get diagnostics() {
      return current().diagnostics;
    },
    get transform() {
      return current().transform;
    },
    get timing() {
      return current().timing;
    },
    get frames() {
      return current().frames;
    },
    ...(presentation && { presentation }),
    locate(position) {
      return copyLocation(current().source.locate(position));
    },
    sample(position, frame) {
      return current().source.sample(position, frame);
    }
  });
  return {
    image,
    release() {
      active = undefined;
    }
  };
}

/** A paged viewer shares one range reader between the frame and the optional
 * trace. Yield a stalled scalar immediately and retry just that frame once
 * navigation (including recovery of an evicted frame) has settled. */
export function traceReader() {
  let active: AbortController | undefined;
  let suspended = false;
  let release: (() => void) | undefined;
  return {
    suspend() {
      suspended = true;
      active?.abort();
    },
    resume() {
      suspended = false;
      release?.();
    },
    async read(series: NonNullable<LoadedImage["owned"]>, point: Position, frame: number, signal: AbortSignal) {
      for (;;) {
        signal.throwIfAborted();
        if (suspended) {
          // Only the latest trace survives. Unlink a cancelled waiter even
          // when the provider never completes the frame request.
          await new Promise<void>(resolve => {
            function wake() {
              signal.removeEventListener("abort", wake);
              // A host abort listener may already have queued a newer trace.
              if (release === wake) release = undefined;
              resolve();
            }
            release = wake;
            signal.addEventListener("abort", wake);
          });
          continue;
        }
        const job = (active = new AbortController());
        try {
          return await series.readVoxel(point, frame, AbortSignal.any([signal, job.signal]));
        } catch (error) {
          if (!job.signal.aborted) throw error;
        } finally {
          if (active === job) active = undefined;
        }
      }
    }
  };
}

export async function sampleTrace(
  { image, owned }: LoadedImage,
  point: Position,
  maxSamples: number,
  signal: AbortSignal,
  reader: ReturnType<typeof traceReader>
) {
  const values = [];
  const turns = hostTurns();
  signal.addEventListener("abort", turns.cancel);
  try {
    for (const frame of signalFrames(image.frames, maxSamples)) {
      const pause = turns.check();
      if (pause) {
        await pause;
        signal.throwIfAborted();
      }
      const value = owned ? await reader.read(owned, point, frame, signal) : image.sample(point, frame);
      // A host sampler can cancel or replace this probe even on its last read.
      signal.throwIfAborted();
      values.push(Object.freeze({ frame, value: Number.isFinite(value) ? value : null }));
    }
    return Object.freeze(values);
  } finally {
    signal.removeEventListener("abort", turns.cancel);
  }
}
