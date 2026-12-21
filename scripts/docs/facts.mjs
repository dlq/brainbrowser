// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";

const read = file => readFileSync(new URL("../../" + file, import.meta.url), "utf8");

// The two guides group the same KeyboardEvent.key values in the first column.
const sliceKeys = [
  ["Arrow keys", "Flèches", ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]],
  ["Page Up or Page Down", "Page préc. ou Page suiv.", ["PageUp", "PageDown"]],
  ["Home or End", "Début ou Fin", ["Home", "End"]]
];

// Flag specific misleading terms from the bilingual review, not arbitrary
// stylistic preferences. Human review must still establish meaning.
export function checkFrenchTerminology(text, path) {
  const prose = text.replace(/^ *```[^\n]*\n[\s\S]*?^ *``` *$/gm, "")
    .replaceAll("**", "").replace(/\s+/g, " ");
  const terms = [
    [/coordonnées du monde/i, "use coordonnées physiques"],
    [/placez le curseur sur une coupe/i, "keyboard focus is not cursor position"],
    [/activez (?:une coupe|la coupe axiale|le curseur)\b/i, "distinguish keyboard focus from activation"]
  ];
  return terms.filter(([pattern]) => pattern.test(prose))
    .map(([, advice]) => path + " — French terminology: " + advice);
}

// Check the instructions that describe the current viewer. Historical builds,
// DICOM limits and example data sizes refer to different things.
export function checkFacts(guides) {
  const issues = [];
  for (const name of ["ui", "messages", "classic-api", "api"]) {
    const path = "scripts/docs/fr-CA/" + name + ".json";
    const translations = JSON.parse(read(path));
    for (const [key, value] of Object.entries(translations)) {
      if (typeof value === "string") issues.push(...checkFrenchTerminology(value, path + " (" + key + ")"));
    }
  }
  // The packages do not export these defaults. Read the declarations without
  // executing source, and fail visibly if the declaration changes shape.
  function declaration(path, pattern, name) {
    const value = read(path).match(pattern)?.[1];
    if (!value) issues.push(`${path} — cannot read ${name}, update scripts/docs/facts.mjs`);
    return value;
  }
  const input = "src/viewer/input.mts";
  const maxBytes = declaration(input, /^\s*maxBytes\s*=\s*(\d+)\s*\*\s*1024\s*\*\*\s*2,/m, "maxBytes");
  const maxSamples = declaration("src/viewer/index.mts", /^\s*maxSamples\s*=\s*(\d+),/m, "maxSamples");
  const shortcuts = ["arrows", "paging"].flatMap(name => {
    const pattern = new RegExp(String.raw`^const ${name}\s*=\s*\[([^\]]+)\]`, "m");
    const list = declaration("src/viewer/slices.mts", pattern, name);
    return list?.match(/\w+/g) ?? [];
  }).sort().join(", ");
  const versions = declaration("src/geometry/nifti-codec.mts", /readonly version:\s*([\d |]+);/, "NiftiHeader.version")
    ?.split("|").map(n => "NIfTI-" + n.trim()).sort().join(", ");
  const picker = declaration("examples/consumer/index.html", /<input\b(?=[^>]*\bid="file")[^>]*\baccept="([^"]+)"/, "file extensions")
    ?.split(",").map(s => s.trim()).sort().join(", ");
  const archives = {};
  for (const id of ["viewer", "geometry"]) {
    const { name, version } = JSON.parse(read(`src/${id}/package.json`));
    archives[id] = name.replace(/^@/, "").replace("/", "-") + "-" + version + ".tgz";
  }

  for (const { key, source, english, french } of guides) {
    for (const [path, markdown, unit] of [[source, english, "MiB"], [`docs/fr-CA/${key}.md.in`, french, "Mio"]]) {
      if (unit === "Mio") issues.push(...checkFrenchTerminology(markdown, path));
      const text = markdown.replaceAll("**", "").replace(/\s+/g, " ");
      function expect(name, expected, actual) {
        if (expected && expected !== actual) {
          issues.push(`${path} — ${name} expected ${expected}, found ${actual || "no matching text"}`);
        }
      }

      if (["getting-started", "formats", "troubleshooting"].includes(key)) {
        // The loader budget precedes any worked size examples in these guides.
        const budget = text.match(/\b\d+ [KMG]i?[Bo]\b/)?.[0];
        expect("maxBytes", maxBytes && maxBytes + " " + unit, budget);
        const files = markdown.split(/\n\s*\n/).find(block => block.includes("`.nii")) ?? "";
        const extensions = [...files.matchAll(/`(\.[a-z.]+)`/g)].map(match => match[1]);
        expect("file picker extensions", picker, [...new Set(extensions)].sort().join(", "));
      }
      if (key === "formats" || key === "troubleshooting") {
        const supported = new Set(text.match(/\bNIfTI-\d+\b/g));
        expect("NIfTI versions", versions, [...supported].sort().join(", "));
      }
      if (key === "viewer") {
        const budget = text.match(/\b(\d+ [KMG]i?[Bo]) (?:for|pour) `maxBytes`/)?.[1];
        expect("maxBytes", maxBytes && maxBytes + " " + unit, budget);
        const row = markdown.split("\n").find(line => line.startsWith("|") && line.includes("maxSamples:"));
        expect("sampleSeries maxSamples", maxSamples, row?.split("|")[2]?.match(/\d+/)?.[0]);
      }
      if (key === "controls") {
        const column = path === source ? 0 : 1;
        const table = markdown.split(/\n\s*\n/).find(block => block.startsWith("|")) ?? "";
        const rows = [...table.matchAll(/^\| *([^|\n]+?) *\|/gm)].slice(2);
        const keys = rows.flatMap(([, label]) => sliceKeys.find(row => row[column] === label)?.[2] ?? label);
        expect("slice shortcuts from src/viewer/slices.mts", shortcuts, keys.sort().join(", "));
        const caps = [...text.matchAll(/\b(\d+[, ]\d{3}|\d{3,}) (?:evenly spaced )?(?:frames|images)\b/g)];
        const counts = new Set(caps.map(match => match[1].replace(/[, ]/, "")));
        expect("sampleSeries maxSamples", maxSamples, [...counts].join(", "));
      }
      if (["index", "installation", "integrations", "viewer", "geometry"].includes(key)) {
        const id = key === "geometry" ? "geometry" : "viewer";
        const files = new Set(text.match(/\bbrainbrowser-(?:geometry|viewer)-[\w.+-]+\.tgz\b/g));
        // A raw French template can inherit all its commands from the English source.
        if (files.size || !text.includes("<!-- code -->")) {
          expect("archive from src/" + id + "/package.json", archives[id], [...files].join(", "));
        }
      }
    }
  }
  return issues;
}
