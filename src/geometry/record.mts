// SPDX-License-Identifier: AGPL-3.0-or-later
// Decode only public fields. Never copy unexpected metadata or include it in errors.
export function recordFields(name: string) {
  return (input: unknown, keys: readonly string[]): Record<string, unknown> => {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Reflect.ownKeys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
      throw new TypeError("Invalid " + name + " fields");
    }
    return input as Record<string, unknown>;
  };
}
