// SPDX-License-Identifier: AGPL-3.0-or-later
export const wordmark = '<span class="wordmark"><b>Brain</b>Browser</span>';

// Apply only to escaped heading text. Leave dotted API names intact.
export function headingText(text) {
  return text.replace(/\bBrainBrowser\b(?!\.\w)/g, wordmark);
}
