// SPDX-License-Identifier: AGPL-3.0-or-later
import { validateAffine, type Matrix } from "../geometry/affine.mjs";
import { checkedRegistration, type Registration } from "../geometry/comparison.mjs";
import type { Point, Position, SavedRegistration, ScalarImage } from "../geometry/index.mjs";
import { segmentationBoundaries } from "../geometry/qc.mjs";
import { createGridSampler } from "../geometry/reslice.mjs";
import { copyPoint, identicalGrid, nativeFrame } from "../geometry/viewer.mjs";
import { sourceRef, type SourceRef } from "../geometry/viewer-state.mjs";
import { colorIndex, lookup, palettes, type ColorMap } from "./palette.mjs";
import { layoutSlices, sampleTile, type SliceDisplay } from "./slice-layout.mjs";

/** The host resolves both images and the directed base-to-overlay mapping. */
export interface OverlaySource {
  readonly image: ScalarImage;
  readonly source: SourceRef;
  readonly registration: Registration;
}

export type OverlayStyle =
  | {
      readonly kind: "scalar";
      readonly interpolation: "nearest" | "linear";
      readonly window: readonly [number, number];
      readonly colorMap: ColorMap;
    }
  | {
      readonly kind: "labels" | "boundaries";
      /** Byte RGB for all nonzero labels. Zero is transparent. */
      readonly color: Point;
    };

interface OverlaySettings {
  /** Select one fixed frame or explicitly link matching frame counts. */
  readonly frame: number | "linked";
  readonly style: OverlayStyle;
  readonly opacity: number;
  /** Tint emitting base voxels in 3D. The default affects slices only. */
  readonly volume?: "tint";
}

export interface SliceOverlay extends OverlaySource, OverlaySettings {}

export interface OverlaySample {
  readonly source: SourceRef;
  readonly frame: number;
  readonly value: number | null;
}

export interface OverlayState extends OverlaySettings {
  readonly source: SourceRef;
  readonly registration: SavedRegistration;
  readonly affineMM: Matrix;
  readonly dimensions: Point;
  readonly frames: number;
  readonly inverted: boolean;
  readonly value: number | null;
}

function checkedStyle(style: OverlayStyle): OverlayStyle {
  if (style.kind === "scalar") {
    const { window, colorMap, interpolation } = style;
    if (
      !Array.isArray(window) ||
      window.length !== 2 ||
      !Number.isFinite(window[0]) ||
      !Number.isFinite(window[1]) ||
      window[0] >= window[1] ||
      typeof colorMap !== "string" ||
      !Object.hasOwn(palettes, colorMap) ||
      (interpolation !== "nearest" && interpolation !== "linear")
    ) {
      throw new RangeError("Invalid scalar overlay display");
    }
    return Object.freeze({
      kind: "scalar",
      window: Object.freeze([window[0], window[1]] as const),
      colorMap,
      interpolation
    });
  }
  const { kind, color } = style;
  if (
    (kind !== "labels" && kind !== "boundaries") ||
    !Array.isArray(color) ||
    color.length !== 3 ||
    !Array.from(color).every(c => Number.isInteger(c) && c >= 0 && c <= 255)
  ) {
    throw new RangeError("Invalid label overlay display");
  }
  return Object.freeze({ kind, color: Object.freeze([color[0], color[1], color[2]] as const) });
}

/** Prepare before changing a live view. Snapshot settings, never copy the overlay volume. */
export function prepareOverlay(base: ScalarImage, input: SliceOverlay) {
  const { image, frame, opacity, volume } = input;
  if (volume !== undefined && volume !== "tint") throw new RangeError("Unknown volume overlay mode");
  const source = sourceRef(input.source);
  const style = checkedStyle(input.style);
  const mapping = checkedRegistration(input.registration);
  if (!mapping) throw new RangeError("Expected an explicit base-to-overlay registration");
  const registration =
    mapping === "same-world" || "deformation" in mapping ? mapping : Object.freeze({ aToB: mapping.matrix });
  const saved =
    registration !== "same-world" && "deformation" in registration
      ? Object.freeze({ deformation: registration.deformation })
      : registration;
  // Captured sessions outlive the borrowed image and its host-owned grid arrays.
  const { matrix: affineMM } = validateAffine(image.transform.affineMM);
  if (!affineMM || !base.transform.affineMM) throw new RangeError("Both images need world coordinates in mm");
  const dimensions = copyPoint(image.dimensions);
  if (frame === "linked" && image.frames !== base.frames) throw new RangeError("Linked frames must match");
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new RangeError("Expected opacity from 0 to 1");
  const inverted = style.kind === "scalar" && image.presentation?.inverted === true;
  const settings = Object.freeze({
    source,
    registration: saved,
    affineMM,
    dimensions,
    frames: image.frames,
    frame,
    opacity,
    style,
    inverted,
    ...(volume && { volume })
  });
  const colors = style.kind === "scalar" ? lookup(style.colorMap) : null;
  const interpolation = style.kind === "scalar" ? style.interpolation : "nearest";
  const binding = { image, registration, source };
  const aligned =
    volume &&
    registration === "same-world" &&
    identicalGrid(base.dimensions, base.transform.affineMM, dimensions, affineMM);

  function color(value: number) {
    if (style.kind !== "scalar") return value === 0 ? null : style.color;
    return colors![colorIndex(value, style.window[0], style.window[1], inverted)];
  }

  function forFrame(current: number) {
    const index = frame === "linked" ? current : frame;
    const read = createGridSampler(base, image, { registration, frame: index, interpolation });
    const direct = aligned && nativeFrame(image, index);
    function checked(value: number | null) {
      if (!Number.isFinite(value)) return null;
      if (style.kind !== "scalar" && value !== null && (!Number.isSafeInteger(value) || value < 0)) {
        throw new RangeError("Expected nonnegative integer segmentation labels");
      }
      return value;
    }
    const contiguous = direct ? (i: number) => checked(direct(i)) : undefined;
    function sample(xyz: Point) {
      return checked(read(xyz));
    }
    // A frozen selection has a different array representation from the
    // dense raster coordinates. Normalize the occasional readout once so
    // engines can keep the inner loop specialized across frame changes.
    function selected(p: Point) {
      return sample([p[0], p[1], p[2]]);
    }
    return {
      binding,
      index,
      sample,
      contiguous,
      selected,
      color,
      opacity,
      label: style.kind === "scalar" ? null : style.color
    };
  }

  function blend(pixels: Uint8ClampedArray, data: Float64Array, width: number) {
    const edges =
      style.kind === "boundaries"
        ? segmentationBoundaries({
            data,
            valid: Uint8Array.from(data, v => (Number.isFinite(v) ? 1 : 0)),
            width,
            height: width
          })
        : null;
    for (let i = 0; i < data.length; i++) {
      const value = data[i];
      if (!Number.isFinite(value) || (edges && !edges[i])) continue;
      const rgb = color(value);
      if (!rgb) continue;
      for (let c = 0; c < 3; c++) {
        const p = i * 4 + c;
        pixels[p] += opacity * (rgb[c] - pixels[p]);
      }
    }
  }

  let active = forFrame(0);
  function at(current: number) {
    if (frame === "linked" && active.index !== current) active = forFrame(current);
    return active;
  }
  function capture(point: Point, current: number): OverlayState {
    return Object.freeze({ ...settings, value: at(current).selected(point) });
  }

  // Validate the whole displayed layer before committing a navigation. Save
  // just this raster so drawing cannot observe a second, different decode.
  function render(position: Position, display: SliceDisplay, current: number) {
    const { index, sample, selected } = at(current);
    const value = selected(position.xyz);
    const tiles = layoutSlices(base, position, display).map(tile => ({
      anchor: sample(tile.anchor.xyz),
      values: sampleTile(tile, p => sample(p.xyz) ?? NaN),
      blend
    }));
    return { position, display, index, value, tiles };
  }
  let raster: ReturnType<typeof render> | undefined;
  function prepare(position: Position, display: SliceDisplay, current: number) {
    if (
      !raster ||
      raster.position !== position ||
      raster.display !== display ||
      (frame === "linked" && raster.index !== current)
    )
      raster = render(position, display, current);
    return raster;
  }
  return { prepare, capture, tint: volume && opacity > 0 ? at : undefined, binding };
}

export type PreparedOverlay = ReturnType<typeof prepareOverlay>;
export type OverlayFrame = ReturnType<PreparedOverlay["prepare"]>;
export type VolumeTint = ReturnType<NonNullable<PreparedOverlay["tint"]>>;

// Compare only against a fresh, bounded record from the trusted host. Never
// resolve files or run a transformation supplied by the serialized session.
function matches(expected: unknown, actual: unknown): boolean {
  if (expected === actual) return true;
  if (
    !expected ||
    typeof expected !== "object" ||
    !actual ||
    typeof actual !== "object" ||
    Array.isArray(expected) !== Array.isArray(actual)
  )
    return false;
  const keys = Reflect.ownKeys(expected);
  return (
    keys.length === Reflect.ownKeys(actual).length &&
    keys.every(key => Object.hasOwn(actual, key) && matches(Reflect.get(expected, key), Reflect.get(actual, key)))
  );
}

export function restoreOverlay(
  base: ScalarImage,
  binding: OverlaySource | undefined,
  record: OverlayState,
  point: Point,
  frame: number
) {
  if (!binding) throw new RangeError("Resolve the saved overlay before restoring");
  const { style, opacity, frame: selection, volume } = record;
  const layer = prepareOverlay(base, { ...binding, style, opacity, frame: selection, volume });
  if (!matches(layer.capture(point, frame), record)) throw new RangeError("Overlay does not match the saved session");
  return layer;
}
