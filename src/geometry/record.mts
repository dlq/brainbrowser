// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Matrix } from "./affine.mjs";

/** Opaque host tokens. Never use paths, access tokens or identifying metadata. */
export interface SourceRef {
  readonly id: string;
  readonly revision: string;
}

// Decode only public fields. Never copy unexpected metadata or include it in errors.
export function recordFields(name: string, message = "Invalid " + name + " fields") {
  return (input: unknown, keys: readonly string[]): Record<string, unknown> => {
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Reflect.ownKeys(input).length !== keys.length ||
      !keys.every(key => Object.hasOwn(input, key))
    ) {
      throw new TypeError(message);
    }
    return input as Record<string, unknown>;
  };
}

// A saved record identifies both the source revision and the exact transform.
// Coordinate tolerances apply to projected locations only.
export function sameSource(a: SourceRef, b: SourceRef) {
  return a.id === b.id && a.revision === b.revision;
}

export function sameMatrix(a: Matrix | null, b: Matrix | null) {
  if (!a || !b) return a === b;
  return a.every((row, i) => row.every((value, j) => value === b[i][j]));
}
