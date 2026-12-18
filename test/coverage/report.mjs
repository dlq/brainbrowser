// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { SourceMap } from "node:module";
import { posix } from "node:path";
import coverage from "istanbul-lib-coverage";

const metrics = ["lines", "branches", "functions"];
const components = [
  ["Geometry", "build/geometry/", 95, 93],
  ["Viewer", "build/viewer/", 92, 89],
  ["Classic", "src/brainbrowser/", 80, 70],
  ["Plugins", "src/plugins/", 93, 84],
  ["Total", ""]
];

// Read the individual records, independently of the LF, LH etc. totals.
export function verifyLcov(text, summary) {
  const seen = new Set();
  for (const record of text.split("end_of_record")) {
    if (!record.trim()) continue;
    const file = record.match(/^SF:(.+)$/m)[1].replaceAll("\\", "/");
    assert(!seen.has(file) && Object.hasOwn(summary, file), "Unexpected LCOV file " + file);
    seen.add(file);
    for (const [metric, pattern] of [
      ["lines", /^DA:\d+,(\d+)$/gm],
      ["branches", /^BRDA:\d+,\d+,\d+,(\d+|-)$/gm],
      ["functions", /^FNDA:(\d+),/gm]
    ]) {
      const entries = Array.from(record.matchAll(pattern));
      const { total, covered } = summary[file][metric];
      assert.equal(entries.length, total, file + " " + metric + " total");
      assert.equal(entries.filter(match => Number(match[1]) > 0).length, covered, file + " " + metric + " hit");
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(summary).filter(file => file !== "total")));
}

function component(summary, prefix) {
  if (!prefix) return summary.total;
  const group = coverage.createCoverageSummary();
  for (const [file, counts] of Object.entries(summary)) {
    if (file.startsWith(prefix)) group.merge(counts);
  }
  return group;
}

const table = label => ["| " + label + " | Lines | Branches | Functions |", "| --- | ---: | ---: | ---: |"];
function row(label, now, before) {
  const cells = metrics.map(key => {
    if (!now) return "removed";
    const metric = now[key];
    if (!metric.total) return "–";
    let cell = metric.pct + "%";
    if (before?.[key].total) {
      const difference = Number((metric.pct - before[key].pct).toFixed(2));
      if (difference) cell += " (" + (difference > 0 ? "+" : "") + difference + ")";
    }
    return cell;
  });
  return "| " + label + " | " + cells.join(" | ") + " |";
}

export function report(summary, base) {
  const rows = table("Runtime"), failures = [];
  for (const [name, prefix, lines, branches] of components) {
    const current = component(summary, prefix);
    rows.push(row(name, current, base && component(base, prefix)));
    if (!prefix) continue;
    for (const [metric, floor] of Object.entries({ lines, branches })) {
      if (!(current[metric].total && current[metric].pct >= floor)) failures.push(name + " " + metric + " below " + floor + "%");
    }
  }
  if (base) {
    const changes = [];
    for (const file of [...new Set([...Object.keys(summary), ...Object.keys(base)])].sort()) {
      if (file === "total") continue;
      const now = summary[file], before = base[file];
      if (before && now && metrics.every(key => before[key].covered === now[key].covered &&
          before[key].total === now[key].total)) continue;
      const label = "`" + file.replace(/[^\w./-]/g, "_") + "`";
      changes.push(row(label + (before ? "" : " (new)"), now, before));
    }
    rows.push("", "Changes are in percentage points.", "",
      ...(changes.length ? [...table("Changed coverage"), ...changes] : ["No file totals changed."]));
  }
  return { markdown: rows.join("\n") + "\n", failures };
}

// Preserve emitted-JS denominators. Map each missed location separately,
// including unexecuted alternatives on otherwise covered source lines.
export function uncovered(map, sourceMaps, root) {
  const rows = ["# Uncovered runtime locations", "",
    "Links point to source lines. Multiple runtime locations can share one source line.", ""];
  for (const file of map.files().sort()) {
    const fc = map.fileCoverageFor(file);
    const missed = fc.getUncoveredLines();
    const locations = { Lines: [], Branches: [], Functions: [] };
    const sourceMap = sourceMaps.has(file) && new SourceMap(sourceMaps.get(file));
    const source = sourceMap ? posix.join(posix.dirname(file), sourceMap.payload.sources[0]) : file;
    function link(kind, start) {
      const entry = sourceMap && sourceMap.findEntry(start.line - 1, start.column);
      const line = sourceMap ? entry.originalLine + 1 : start.line;
      assert(Number.isInteger(line) && line > 0, "Unmapped location in " + file + " at " + start.line);
      locations[kind].push("[" + line + "](" + root + source + "#L" + line + ")");
    }
    const statements = new Map(Object.values(fc.statementMap).map(({ start }) => [String(start.line), start]));
    for (const line of missed) link("Lines", statements.get(line));
    for (const [id, count] of Object.entries(fc.f)) {
      if (!count) link("Functions", fc.fnMap[id].decl.start);
    }
    for (const [id, counts] of Object.entries(fc.b)) {
      const branch = fc.branchMap[id];
      counts.forEach((count, i) => {
        const start = branch.locations[i].start;
        if (!count) link("Branches", start.line ? start : branch.loc.start);
      });
    }
    const entries = Object.entries(locations).filter(([, links]) => links.length);
    if (!entries.length) continue;
    rows.push("## [" + source + "](" + file + ".html)", "");
    for (const [kind, links] of entries) rows.push("- " + kind + " (" + links.length + ") " + links.join(", "));
    rows.push("");
  }
  return rows.join("\n");
}
