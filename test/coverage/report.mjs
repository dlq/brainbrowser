// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { SourceMap } from "node:module";
import { posix } from "node:path";
import coverage from "istanbul-lib-coverage";

const metrics = ["lines", "branches", "functions"];
const components = [
  ["Geometry", "build/geometry/", 99, 98],
  ["Viewer", "build/viewer/", 97, 95],
  ["Classic", "src/brainbrowser/", 98, 93],
  ["Plugins", "src/plugins/", 99, 99],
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
    assert(Number.isFinite(metric.pct) && metric.pct >= 0 && metric.pct <= 100);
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

// Carry a short history inside the existing report artifact. Never import
// another branch's series or print arbitrary text from a downloaded report.
export function trend(current, revision, base, baseRevision, previous = []) {
  const valid = point => /^[a-f0-9]{40}$/.test(point?.revision) &&
    metrics.every(key => Number.isFinite(point[key]) && point[key] >= 0 && point[key] <= 100);
  const point = (summary, revision) => ({ revision, ...Object.fromEntries(
    metrics.map(key => [key, summary.total[key].pct])) });
  const points = [];
  if (base && baseRevision) {
    const last = point(base, baseRevision);
    if (valid(last)) {
      if (Array.isArray(previous) && previous.at(-1)?.revision === baseRevision) {
        points.push(...previous.slice(-9, -1).filter(valid));
      }
      points.push(last);
    }
  }
  const history = points.filter(item => item.revision !== revision);
  history.push(point(current, revision));
  const markdown = history.length > 1 ? [...table("Recent revisions"), ...history.map(item =>
    "| `" + item.revision.slice(0, 10) + "` | " + metrics.map(key => item[key] + "%").join(" | ") + " |"
  )].join("\n") : "";
  return { history, markdown };
}

// Keep emitted-JS totals, but use the same source mappings for the complete
// list of misses and for the review of changed lines.
export function locations(map, sourceMaps, root, changed) {
  const rows = ["# Uncovered runtime locations", "",
    "Links point to source lines. Multiple runtime locations can share one source line.", ""];
  const review = [];
  let total = 0, missed = 0;
  for (const file of map.files().sort()) {
    const fc = map.fileCoverageFor(file);
    const misses = { Lines: [], Branches: [], Functions: [] };
    const sourceMap = sourceMaps.has(file) && new SourceMap(sourceMaps.get(file));
    const source = sourceMap ? posix.join(posix.dirname(file), sourceMap.payload.sources[0]) : file;
    const changedLines = changed?.get(source);
    const lines = new Map();
    const link = line => "[" + line + "](" + root + source + "#L" + line + ")";
    function sourceLine(start) {
      const entry = sourceMap && sourceMap.findEntry(start.line - 1, start.column);
      const line = sourceMap ? entry.originalLine + 1 : start.line;
      assert(Number.isInteger(line) && line > 0, "Unmapped location in " + file + " at " + start.line);
      return line;
    }
    function inspect(kind, start, hits) {
      if (!changedLines && hits) return;
      const line = sourceLine(start);
      if (!hits && kind !== "Statements") misses[kind].push(link(line));
      if (kind === "Lines" || !changedLines?.(line)) return;
      if (!lines.has(line)) lines.set(line, new Set());
      if (!hits) lines.get(line).add(kind.toLowerCase());
    }
    const statements = new Map();
    for (const [id, { start }] of Object.entries(fc.statementMap)) {
      statements.set(String(start.line), start);
      if (changedLines) inspect("Statements", start, fc.s[id]);
    }
    for (const line of fc.getUncoveredLines()) inspect("Lines", statements.get(line), 0);
    for (const [id, count] of Object.entries(fc.f)) inspect("Functions", fc.fnMap[id].decl.start, count);
    for (const [id, counts] of Object.entries(fc.b)) {
      const branch = fc.branchMap[id];
      counts.forEach((count, i) => {
        const start = branch.locations[i].start;
        inspect("Branches", start.line ? start : branch.loc.start, count);
      });
    }
    total += lines.size;
    const partial = [...lines].filter(([, kinds]) => kinds.size).sort(([a], [b]) => a - b);
    missed += partial.length;
    if (partial.length) review.push("- `" + source + "` " + partial.map(([line, kinds]) =>
      link(line) + " (" + [...kinds].join(", ") + ")").join(", "));
    const entries = Object.entries(misses).filter(([, links]) => links.length);
    if (!entries.length) continue;
    rows.push("## [" + source + "](" + file + ".html)", "");
    for (const [kind, links] of entries) rows.push("- " + kind + " (" + links.length + ") " + links.join(", "));
    rows.push("");
  }
  const message = total ? missed + " of " + total + " changed source lines with runtime counters have untested statements, branches or functions." :
    "No runtime counters start on changed source lines.";
  return { uncovered: rows.join("\n"), patch: changed ? [message, "", ...review].join("\n") : "" };
}
