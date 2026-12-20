// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";

function catalogue(name) {
  return JSON.parse(readFileSync(new URL("./fr-CA/" + name + ".json", import.meta.url), "utf8"));
}
const ui = catalogue("ui");
const messages = catalogue("messages");
const lookup = (table, text) => Object.hasOwn(table, text) ? table[text] : text;
const normal = text => text.trim().replace(/\s+/g, " ");
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

// Canadian spelling in prose. Identifiers, examples, source paths, licence
// file names and existing bookmark IDs stay byte-for-byte compatible.
export function canadian(text) {
  return text.replace(/\blicense(s?)\b/g, "licence$1")
    .replace(/\b([Cc])olor(s|ed|ing)?\b/g, "$1olour$2")
    .replace(/\b([Gg])ray(scale)?\b/g, "$1rey$2")
    .replace(/\b([Cc])enter(s|ed|ing)?\b/g, (_, c, end) => c + (end === "ing" ? "entring" : end === "ed" ? "entred" : "entre" + (end || "")))
    .replace(/\b([Bb])ehavior(s?)\b/g, "$1ehaviour$2")
    .replace(/\b([Nn])eighbor(s|ing)?\b/g, "$1eighbour$2")
    .replace(/\bHonor\b/g, "Honour");
}

export function label(text, fr) {
  if (!fr) return canadian(text);
  for (const [prefix, value] of [["Preview ", "Aperçu : "], ["Source code for ", "Code source : "]]) {
    if (text.startsWith(prefix)) return value + lookup(ui, text.slice(prefix.length));
  }
  return lookup(ui, text);
}

// This renderer only sees the HTML emitted by our own templates. Restrict
// translations to text and human-readable attributes, never URLs or code.
export function localize(html, fr, reference) {
  const translate = text => {
    if (!fr) return canadian(text);
    const key = normal(text);
    const translated = reference && Object.hasOwn(reference, key) ? reference[key] : label(key, true);
    return translated === key ? text : text.replace(text.trim(), () => escape(translated));
  };
  return html.replace(/<(script|style|template|pre|code)\b[^>]*>[\s\S]*?<\/\1>|<[^>]+>|[^<]+/g, (chunk, skip) => {
    if (skip) return chunk;
    if (!chunk.startsWith("<")) return translate(chunk);
    // dev.53 announces the current slice, value and 3D camera in English.
    if (fr && /^<(?:div|section) id="viewer"/.test(chunk)) return chunk.replace(">", ' lang="en-CA">');
    return chunk.replace(/( (?:title|aria-label|placeholder|alt|data-category)=")([^"]+)"/g,
      (_, attr, text) => attr + translate(text) + '"');
  });
}

// Only exact literals in the documentation's own scripts are translated.
// The installed modules, sample data, signatures and copied snippets never
// pass through this function. Keep the displayed source and served file equal.
export function localizeScript(source, fr) {
  const html = source.replace(/(\.innerHTML = )([`'])([\s\S]*?)\2;/g,
    (_, assignment, quote, markup) => assignment + quote + localize(markup, fr) + quote + ";");
  if (!fr) return html;
  return html.replace(/"(?:[^"\\\n]|\\.)*"/g, value => {
    const key = value.slice(1, -1);
    return Object.hasOwn(messages, key) ? JSON.stringify(messages[key]) : value;
  });
}

export function frenchGuide(key, markdown, template) {
  const blocks = markdown.match(/^ *```[^\n]*\n[\s\S]*?^ *``` *$/gm) ?? [];
  let i = 0;
  const translated = template.replace(/^ *<!-- code --> *$/gm, () => blocks[i++]);
  if (i !== blocks.length) throw Error(key + ": French guide needs " + blocks.length + " code slots, got " + i);
  return translated;
}

export function languageLink(file, fr) {
  const root = file.startsWith("examples/") ? "../" : "";
  const path = root + (fr ? "../" : "fr/") + file;
  const lang = fr ? "en-CA" : "fr-CA";
  const follow = ["examples/playback.html", "examples/findings.html"].includes(file);
  return `<a class="language" href="${path}" hreflang="${lang}" lang="${lang}" rel="alternate"${follow ? " data-follow" : ""}>${fr ? "English" : "Français"}</a>`;
}

export function localizeReference(html, file, fr) {
  const strings = fr && catalogue(file.replace(/\.html$/, ""));
  return localize(html, fr, strings)
    .replace('<html lang="en">', '<html lang="' + (fr ? "fr-CA" : "en-CA") + '">')
    .replace('<header id="top">', () => '<header id="top">' + languageLink(file, fr))
    .replace("</head>", '<script defer src="language.js"></script></head>')
    .replace(/<script>([\s\S]*?)<\/script>/, (_, js) => "<script>" + localizeScript(js, fr) + "</script>");
}
