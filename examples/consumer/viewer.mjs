// SPDX-License-Identifier: AGPL-3.0-or-later
import { createViewer as mount, createViewerLanguage } from "./vendor/viewer/index.mjs";

// The language of this example follows the page. English needs no extra download.
const locale = document.documentElement.lang;
const messages = locale === "fr-CA" ? (await import("./vendor/viewer/locales.mjs")).frCA : undefined;
export const language = createViewerLanguage(locale, messages);

export function createViewer(host, options) {
  return mount(host, { ...options, locale, messages });
}

// Only round short display labels. The viewer, findings and URL fragments
// continue to use the original numbers.
const decimal = locale === "fr-CA" ? "," : ".";
export const separator = locale === "fr-CA" ? "; " : ", ";

export function fixed(value, digits) {
  return value.toFixed(digits).replace(".", decimal);
}

function rounded(value) {
  return (value !== 0 && Math.abs(value) < 0.001) || Math.abs(value) >= 1e7
    ? value.toExponential(3) : value.toFixed(3);
}

export function formatSignal(value) {
  return rounded(value).replace(".", decimal);
}

export function signalList(values) {
  return language.list(values.map(value => Number(rounded(value))));
}

export function measurement(point) {
  const value = point.value;
  const label = Number.isFinite(value) && !Number.isInteger(value) ? formatSignal(value) : value ?? "unavailable";
  return "Voxel " + language.list(point.storedVoxel) + " · Value " + label;
}
