// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ViewerLanguage, ViewerMessages } from "./language.mjs";

/** Stable categories for application recovery and translation. */
export type ViewerErrorCode =
  "invalid-options" | "input-limit" | "image-read" | "load-failed" | "playback-failed" | "volume-failed";

const keys = {
  "invalid-options": "errorInvalidOptions",
  "input-limit": "errorInputLimit",
  "image-read": "errorImageRead",
  "load-failed": "errorLoad",
  "playback-failed": "errorPlayback",
  "volume-failed": "errorVolume"
} as const satisfies Record<ViewerErrorCode, keyof ViewerMessages>;

// Preserve the original throw, including its identity, class and diagnostic.
// A host can throw any value, including a proxy or an object with a forged code.
// Never read properties from that value or retain it for a later load.
const inputCodes = new WeakMap<object, ViewerErrorCode>();
export function inputError(code: "invalid-options" | "input-limit" | "image-read", cause: unknown) {
  if (cause && typeof cause === "object" && !inputCodes.has(cause)) inputCodes.set(cause, code);
  return cause;
}

/** Classify a standalone readScalarImage rejection. Handle cancellation first. */
export function viewerErrorCode(cause: unknown): ViewerErrorCode {
  return (typeof cause === "object" && cause !== null ? inputCodes.get(cause) : undefined) ?? "load-failed";
}

/** Return a recovery message without exposing the original exception. */
export function viewerErrorMessage(code: ViewerErrorCode, messages: ViewerMessages): string {
  if (typeof code !== "string" || !Object.hasOwn(keys, code)) throw new RangeError("Unknown viewer error code");
  const message = messages[keys[code]];
  if (typeof message !== "string" || !message.trim()) throw new TypeError("Missing viewer error message");
  return message;
}

export function viewerError(
  stage: "load" | "playback" | "volume",
  cause: unknown,
  language: ViewerLanguage
): { code: ViewerErrorCode; message: string } {
  const code = stage === "load" ? viewerErrorCode(cause) : stage === "volume" ? "volume-failed" : "playback-failed";
  return { code, message: language.text(keys[code]) };
}
