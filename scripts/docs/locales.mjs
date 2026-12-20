// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { translateScript } from "./script-messages.mjs";

function catalogue(name) {
  return JSON.parse(readFileSync(new URL("./fr-CA/" + name + ".json", import.meta.url), "utf8"));
}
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

// These labels have the same spelling in both editions. Code is excluded
// structurally, so a new sentence never qualifies just because it contains a
// version, file name, parameter or technical term.
const shared = new Set([
  "Brain", "Browser", "Docs", "Browser Docs", "BrainBrowser Docs", "English", "GitHub ↗", "Menu",
  "Documentation", "Installation", "Migration", "Schaefer et al.", "CC0", "AGPL-3.0-or-later",
  "NIfTI", "DICOM", "HTML", "Volumes", "Volume", "Style", "Viridis", "Pause", "viewer.setDisplay()"
]);

// These measurements and orientation letters are part of the scientific
// display. In particular R and L follow the file's coordinate convention.
const measurements = new Set([
  "RAS ", " · LPS ", " · RAS ", " mm", " s", " mm/px", "Voxel ", " · Δ ",
  "B − A", " · B ", ") mm · A = ", " · B = ", " · B − A = ", "R", "L",
  "z = ", " / 8\nt = ", "i, j, k = ("
]);

function invariant(key) {
  const words = key.replace(/\$\{\w+\}|&nbsp;/g, "");
  return !/\p{L}/u.test(words) || shared.has(key) || /^[\w-]+\.(?:css|mjs)$/.test(key) ||
    /^\d+ px$/.test(key) || /^(?:· )?(?:viewer|geometry) dev\.\d+(?: · geometry dev\.\d+)?$/.test(key);
}

// Generated links carry symbol names, import paths and source locations.
// Classic Docular comments also use bold names and a type after each term.
function identifier(key, previous, { name, symbols }, term) {
  if (symbols.has(key) || /^@brainbrowser\/[\w/-]+$|^\d+\.\d+\.\d+[.\w-]*$/.test(key)) return true;
  if (previous.startsWith('<a href=') && (/^src\/\S+#L\d+$/.test(key) || /^[\w.$-]+$/.test(key) && symbols.has("viewer." + key))) return true;
  if (name !== "classic-api") return false;
  if (previous === "<strong>" || previous === "<em>") return /^[\w.$-]+$/.test(key);
  return term && /^[\w.$-]+$/.test(key);
}

export function createLocalizer({ read = catalogue, report = issue => { throw Error(issue); } } = {}) {
  const names = ["ui", "messages", "api", "classic-api"];
  const tables = new Map(names.map(name => [name, read(name)]));
  const seen = new Map(names.map(name => [name, new Set()]));
  const missing = new Set();
  const entries = new Map();

  function translate(name, key, file, symbol = false) {
    const table = tables.get(name);
    const value = Object.hasOwn(table, key) && table[key];
    seen.get(name).add(key);
    const valid = typeof value === "string" && value.trim();
    const unchanged = valid && normal(value) === normal(key);
    // A small set of cross-language terms and code names intentionally
    // have identical translations. Never accept copied English prose.
    if (valid && (!unchanged || shared.has(key) || key === "← Documentation" || symbol)) return value;
    const problem = name + "/" + key;
    if (!missing.has(problem)) {
      missing.add(problem);
      report(file + " — " + (unchanged ? "unchanged English" : "missing French text") +
        " in scripts/docs/fr-CA/" + name + ".json for " + JSON.stringify(key));
    }
    return key; // Continue diagnostic runs only. The normal build throws above.
  }

  function label(text, fr, file = "scripts/build-docs.mjs") {
    if (!fr) return canadian(text);
    for (const [prefix, value] of [["Preview ", "Aperçu : "], ["Source code for ", "Code source : "]]) {
      if (text.startsWith(prefix)) return value + label(text.slice(prefix.length), true, file);
    }
    return invariant(text) ? text : translate("ui", text, file);
  }

  // Only generated HTML passes here. Never translate a URL, code block,
  // source template or text that the author has already written in French.
  function localize(html, fr, file = "scripts/build-docs.mjs", reference) {
    let previous = "", term = false;
    function textNode(text) {
      if (!fr) return canadian(text);
      const key = normal(text);
      if (!/\p{L}/u.test(key)) return text;
      let translated;
      if (reference) {
        const { name } = reference;
        const symbol = identifier(key, previous, reference, term) ||
          (name === "classic-api" && /^[\w.$]+(?:\(\)|(?:\|\w+)+)$/.test(key));
        if (symbol && !Object.hasOwn(tables.get(name), key)) return text;
        translated = translate(name, key, file, symbol);
      } else translated = label(key, true, file);
      return translated === key ? text : text.replace(text.trim(), () => escape(translated));
    }
    return html.replace(/<(script|style|template|pre|code)\b[^>]*>[\s\S]*?<\/\1>|<[^>]+>|[^<]+/g, (chunk, skip) => {
      if (!chunk.startsWith("<")) return textNode(chunk);
      previous = chunk;
      if (chunk === "<dt>") term = true;
      if (chunk === "</dt>") term = false;
      if (skip) return chunk;
      // dev.53 announces the current slice, value and 3D camera in English.
      if (fr && /^<(?:div|section) id="viewer"/.test(chunk)) chunk = chunk.replace(">", ' lang="en-CA">');
      return chunk.replace(/(\s(?:title|aria-label|aria-description|aria-valuetext|placeholder|alt|data-category)\s*=\s*)(["'])([\s\S]*?)\2/g,
        (_, attr, quote, text) => {
          const translated = textNode(text);
          return attr + quote + (quote === "'" ? translated.replaceAll("'", "&#39;") : translated) + quote;
        });
    });
  }

  function localizeScript(source, fr, file) {
    if (!fr) return source;
    return translateScript(source, {
      file,
      html: (markup, line) => localize(markup, true, file + ":" + line),
      message: (key, line) => measurements.has(key) || shared.has(key) ? key : translate("messages", key, file + ":" + line)
    });
  }

  function localizeReference(html, file, fr) {
    const name = file.replace(/\.html$/, "");
    const articles = [...html.matchAll(/<article id="[^"]+" data-name="([^"]+)">/g)];
    if (fr) entries.set(name, articles.length);
    const symbols = new Set(articles.map(match => match[1]));
    return localize(html, fr, file, { name, symbols })
      .replace('<html lang="en">', '<html lang="' + (fr ? "fr-CA" : "en-CA") + '">')
      .replace('<header id="top">', () => '<header id="top">' + languageLink(file, fr))
      .replace("</head>", '<script defer src="language.js"></script></head>')
      .replace(/<script>([\s\S]*?)<\/script>/, (_, js) => "<script>" + localizeScript(js, fr, file) + "</script>");
  }

  // Called after both site variants so an offline-only message is never
  // reported as obsolete by a Pages-only build.
  function summary() {
    const counts = {};
    for (const [name, keys] of seen) {
      const table = tables.get(name);
      for (const key of Object.keys(table)) {
        if (!keys.has(key)) report("Unused French text in scripts/docs/fr-CA/" + name + ".json for " + JSON.stringify(key));
      }
      counts[name] = keys.size;
    }
    return { counts, missing: missing.size, entries: [...entries.values()].reduce((sum, n) => sum + n, 0) };
  }

  return { label, localize, localizeReference, localizeScript, summary };
}
