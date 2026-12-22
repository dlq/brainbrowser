// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const baseline = new URL("../../docs/fr-CA/freshness.json", import.meta.url);
const digest = text => createHash("sha256").update(text).digest("hex");

// Both editions use the English heading IDs, including duplicate suffixes.
export function headingId(text, ids) {
  const title = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("`", "");
  const base = title.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");
  let id = base;
  for (let n = 1; ids.has(id); n++) id = base + "-" + n;
  return id;
}

function sections(markdown, path, french) {
  if (!markdown?.trim()) throw Error(path + " is missing or empty");
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const result = [], ids = new Set();
  let section = { lines: [], markers: [] };
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    // frenchGuide injects these blocks. Never treat a heading or a marker
    // inside an example as part of the document structure.
    if (/^ *(?:````|~~~)/.test(line)) {
      throw Error(path + ":" + (i + 1) + " use triple backticks for shared examples");
    }
    if (/^ *```/.test(line)) {
      const start = path + ":" + (i + 1);
      if (french) throw Error(start + " use <!-- code --> for the shared example");
      while (++i < lines.length && !/^ *``` *$/.test(lines[i])) {}
      if (i === lines.length) throw Error(start + " unclosed code fence");
      line = "<!-- code -->";
    } else if (!french && line.trim() === "<!-- code -->") {
      throw Error(path + ":" + (i + 1) + " unexpected French code slot");
    }
    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    if (heading) {
      // Keep any legacy bookmarks before the first heading with that section.
      if (result.length) section = { lines: [], markers: [] };
      section.line = i + 1;
      section.body = section.lines.length + 1;
      section.depth = heading[1].length;
      section.id = headingId(heading[2], ids);
      ids.add(section.id);
      result.push(section);
    }
    if (/^ *<!-- (code|MRI preview|Example gallery) --> *$/.test(line)) section.markers.push(line.trim());
    section.lines.push(line);
  }
  if (!result.length) throw Error(path + " has no headings");
  return result;
}

function prose(section) {
  return section.lines.slice(section.body).join("\n")
    // Prose comparison only, not HTML sanitization. Separate omitted tokens
    // so neighbouring text cannot form a new markup token.
    .replace(/<!--[\s\S]*?-->|<a id="[^"]+"><\/a\s*>|`[^`]+`/gi, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim();
}

function snapshot(guides) {
  // A row contains the two independent SHA-256 digests, English then French.
  // Document order within a page matters. Navigation order across pages does not.
  const rows = new Map(), locations = new Map(), errors = new Map();
  for (const { key, source, english, french } of [...guides].sort((a, b) => a.key.localeCompare(b.key, "en"))) {
    const path = "docs/fr-CA/" + key + ".md.in";
    try {
      const original = sections(english, source, false);
      const translated = sections(french, path, true);
      if (original.length !== translated.length) {
        throw Error("heading count differs (" + original.length + " English, " + translated.length + " French)");
      }
      // Validate the entire pair first. A partial page would skew the
      // order comparison for every valid guide after it.
      for (const [i, en] of original.entries()) {
        const fr = translated[i];
        if (en.depth !== fr.depth || en.markers.join() !== fr.markers.join()) {
          throw Error(key + "#" + en.id + " check heading depth and example slots at lines " + en.line + " and " + fr.line);
        }
        const sourceText = prose(en), targetText = prose(fr);
        if (Boolean(sourceText) !== Boolean(targetText) ||
            (sourceText === targetText && /\p{L}+\s+\p{L}+/u.test(sourceText))) {
          throw Error(key + "#" + en.id + " missing or identical section text at lines " + en.line + " and " + fr.line);
        }
      }
      for (const [i, en] of original.entries()) {
        const fr = translated[i], id = key + "#" + en.id;
        rows.set(id, [en, fr].map(s => digest(s.lines.join("\n").trim())).join(":"));
        locations.set(id, source + ":" + en.line + " and " + path + ":" + fr.line);
      }
    } catch (error) {
      errors.set(key, key + " (" + source + " and " + path + ") " + error.message);
    }
  }
  return { rows, locations, errors };
}

const write = (file, rows, flag) =>
  writeFileSync(file, JSON.stringify(Object.fromEntries(rows), null, 2) + "\n", { flag });

// One-time bootstrap only. A normal review cannot regenerate the baseline.
export function initializeFreshness(guides, { file = baseline } = {}) {
  const { rows, errors } = snapshot(guides);
  if (errors.size || !rows.size) throw Error([...errors.values()].join("\n") || "No guide sections");
  write(file, rows, "wx");
}

function acceptSection(accepted, rows, id) {
  if (!accepted.has(id) && !rows.has(id)) throw Error("Unknown guide section " + id);
  accepted.delete(id);
  if (!rows.has(id)) return accepted;
  // Move only this row to its reviewed position among surviving sections.
  // Its neighbour in the source may itself be awaiting a move.
  const order = [...rows.keys()].filter(key => key === id || accepted.has(key));
  const next = [...accepted.keys()].filter(key => rows.has(key))[order.indexOf(id)];
  const entries = [...accepted];
  entries.splice(next ? [...accepted.keys()].indexOf(next) : entries.length, 0, [id, rows.get(id)]);
  return new Map(entries);
}

export function checkFreshness(guides, { accept, file = baseline } = {}) {
  const { rows, locations, errors } = snapshot(guides);
  let accepted = new Map(Object.entries(JSON.parse(readFileSync(file, "utf8"))));
  if (accept !== undefined) {
    if (errors.size) throw Error([...errors.values()].join("\n"));
    accepted = acceptSection(accepted, rows, accept);
    write(file, accepted, "w");
  }
  // Compare the relative order of surviving IDs. Inserting a heading should
  // not invalidate all the unrelated sections that follow it.
  const order = [...accepted.keys()].filter(id => rows.has(id));
  let position = 0, current = 0;
  const issues = [...errors.values()], stale = new Set(errors.keys());
  const pages = new Set(guides.map(guide => guide.key));
  const ids = new Set([...rows.keys(), ...accepted.keys()]);
  for (const id of ids) {
    const page = id.split("#")[0];
    pages.add(page);
    if (errors.has(page)) continue;
    const before = accepted.get(id), after = rows.get(id);
    const moved = before && after && order[position++] !== id;
    if (before === after && !moved) {
      current++;
      continue;
    }
    const reason = !before ? "added" : !after ? "removed" : moved ? "reordered" :
      before.split(":")[0] === after.split(":")[0] ? "French changed" :
      before.split(":")[1] === after.split(":")[1] ? "English changed" : "English and French changed";
    const where = locations.get(id) ?? [guides.find(g => g.key === page)?.source,
      "docs/fr-CA/" + page + ".md.in"].filter(Boolean).join(" and ");
    issues.push(id + " " + reason + " (" + where + "). After review run node scripts/docs.mjs accept '" + id + "'");
    stale.add(page);
  }
  return { issues, total: ids.size, current, pages: pages.size, currentPages: pages.size - stale.size };
}
