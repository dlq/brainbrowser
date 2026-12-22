// SPDX-License-Identifier: AGPL-3.0-or-later
// Escape text for HTML text nodes and double-quoted attributes.
export const escapeHTML = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
