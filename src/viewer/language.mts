// SPDX-License-Identifier: AGPL-3.0-or-later
import { english } from "./english.mjs";
import { enErrors } from "./error-en.mjs";

export type ViewerMessages = Readonly<Record<keyof typeof english | keyof typeof enErrors, string>>;
export const enCA: ViewerMessages = Object.freeze({ ...english, ...enErrors });

export interface ViewerLanguage {
  readonly locale: string;
  readonly direction: "ltr" | "rtl";
  number(value: number): string;
  list(values: readonly number[]): string;
  /** Acquisition offset in seconds, independent of wall time and playback rate. */
  duration(seconds: number): string;
  /** An absolute instant as a Date or Unix milliseconds. The host selects the display time zone. */
  dateTime(instant: Date | number, options: Intl.DateTimeFormatOptions & { timeZone: string }): string;
  text(key: keyof ViewerMessages, values?: Readonly<Record<string, string | number>>): string;
}

const slot = /\{(\w+)\}/g;
const names = (value: string) =>
  Array.from(new Set(value.match(slot)))
    .sort()
    .join(" ");

function catalogue(messages: ViewerMessages) {
  if (messages === enCA) return enCA;
  if (!messages || typeof messages !== "object") throw new TypeError("Expected viewer messages");
  const copy = { ...messages };
  for (const key of Object.keys(enCA) as (keyof ViewerMessages)[]) {
    const value = copy[key];
    if (typeof value !== "string" || !value.trim()) throw new TypeError("Missing viewer message " + key);
    const expected = names(enCA[key]);
    if (/[{}]/.test(value.replace(slot, "")) || names(value) !== expected) {
      throw new TypeError("Invalid placeholders in " + key + ". Expected " + (expected || "none"));
    }
  }
  for (const key of Object.keys(copy)) {
    if (!Object.hasOwn(enCA, key)) throw new TypeError("Unknown viewer message " + key);
  }
  return Object.freeze(copy);
}

// Some supported engines predate getTextInfo(). Resolve the script first so
// a language written in two scripts (for example az-Arab and az-Latn) works.
function direction(tag: Intl.Locale & { getTextInfo?(): { direction: string }; textInfo?: { direction: string } }) {
  const rtl = /^(Adlm|Arab|Hebr|Mand|Nkoo|Rohg|Samr|Syrc|Thaa|Yezi)$/;
  if (tag.script) return rtl.test(tag.script) ? "rtl" : "ltr";
  const info = tag.getTextInfo?.() ?? tag.textInfo;
  if (info) return info.direction === "rtl" ? "rtl" : "ltr";
  return rtl.test(tag.maximize().script ?? "") ? "rtl" : "ltr";
}

export function createViewerLanguage(locale = "en-CA", messages?: ViewerMessages): ViewerLanguage {
  const tag = new Intl.Locale(locale);
  if (messages === undefined && tag.language !== "en") throw new TypeError("Supply messages for " + tag);
  const dictionary = catalogue(messages === undefined ? enCA : messages);
  const flow = direction(tag);
  // Preserve the shortest round-tripping representation, including very small
  // fMRI measurements. Intl's default three fractional digits can erase them.
  const digits = new Intl.NumberFormat(tag.toString(), { useGrouping: false });
  const parts = digits.formatToParts(-1.1);
  const decimal = parts.find(part => part.type === "decimal")?.value ?? ".";
  const separator = decimal === "." ? ", " : "; ";
  const symbols: Record<string, string> = {
    ".": decimal,
    "-": parts.find(part => part.type === "minusSign")?.value ?? "-"
  };
  for (let i = 0; i <= 9; i++) symbols[i] = digits.format(i);
  const plain = Object.entries(symbols).every(([ascii, local]) => ascii === local);
  const isolate = (value: string) => (flow === "rtl" ? "\u2066" + value + "\u2069" : value);
  function number(value: number) {
    if (!Number.isFinite(value)) return dictionary.unavailable;
    const raw = String(value);
    return isolate(plain ? raw : raw.replace(/[\d.-]/g, char => symbols[char]));
  }
  const language: ViewerLanguage = {
    locale: tag.toString(),
    direction: flow,
    number,
    duration(seconds) {
      return Number.isFinite(seconds) ? language.text("seconds", { value: seconds }) : dictionary.unavailable;
    },
    dateTime(instant, options) {
      const timeZone = options?.timeZone;
      if (typeof timeZone !== "string" || !timeZone.trim()) throw new TypeError("Specify a time zone");
      const ms = typeof instant === "number" ? instant : Date.prototype.getTime.call(instant);
      if (!Number.isFinite(ms)) throw new RangeError("Expected a valid instant");
      return new Intl.DateTimeFormat(tag.toString(), { ...options, timeZone }).format(ms);
    },
    list(values) {
      // Isolate both the tuple and each number. Otherwise Arabic digits can
      // reorder adjacent components even inside a left-to-right tuple.
      return isolate(values.map(number).join(separator));
    },
    text(key, values) {
      if (!Object.hasOwn(dictionary, key)) throw new TypeError("Unknown viewer message " + key);
      return dictionary[key].replace(slot, (_, name: string) => {
        const value = values?.[name];
        if (value === undefined) throw new TypeError("Missing " + name + " for " + key);
        return typeof value === "number" ? number(value) : value;
      });
    }
  };
  return Object.freeze(language);
}
