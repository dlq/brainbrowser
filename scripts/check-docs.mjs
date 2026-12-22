// SPDX-License-Identifier: AGPL-3.0-or-later
// Walk the working tree so new guides are
// checked before they have been staged, without fetching external URLs.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

// An offline consumer can also check links from inside an installed package.
const root = process.argv[2] ? resolve(process.argv[2]) : resolve(import.meta.dirname, "..");
const skip = new Set([
  ".git", "node_modules", "bower_components", "vendor", "build", "dist",
  "release", "docular", "coverage", "tmp", ".cache"
]);
const markdown = /\.(md|markdown|mdx)$/i;
const documents = new Map();
const links = [];

function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory() && !skip.has(entry.name)) scan(file);
    if (entry.isFile() && markdown.test(entry.name)) inspect(file);
  }
}

// GitHub section links use the visible heading, with a numeric suffix for
// collisions. Preserve repeated spaces, Unicode letters and literal underscores.
function addHeading(anchors, heading) {
  // Collect visible heading tokens, not sanitized HTML. The result is
  // reduced to an anchor identifier below and is never rendered as markup.
  const visible = [...heading.trim().toLowerCase().matchAll(/\[([^\]]+)\]\([^)]*\)|<[^>]*>|([^<\[]+|[<\[])/g)]
    .map(match => match[1] ?? match[2] ?? "").join("");
  const base = visible
    .replace(/(?<!\w)(_+)(.+?)\1(?!\w)/g, "$2")
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "").replaceAll(" ", "-");
  let id = base;
  for (let n = 1; anchors.has(id); n++) id = base + "-" + n;
  anchors.add(id);
}

function inspect(file) {
  const anchors = new Set();
  documents.set(file, anchors);
  const lines = readFileSync(file, "utf8")
    .replace(/<!--[\s\S]*?-->/g, text => text.replace(/[^\n]/g, ""))
    .split(/\r?\n/);
  let fence;
  let previous;
  for (const [index, raw] of lines.entries()) {
    const marker = raw.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence || marker || /^( {4}|\t)/.test(raw)) {
      if (fence) {
        if (marker?.[1].startsWith(fence) && raw.trim() === marker[1]) fence = undefined;
      } else if (marker) fence = marker[1];
      previous = undefined;
      continue;
    }
    const heading = raw.match(/^ {0,3}#{1,6}\s+(.+?)(?:\s+#+)?\s*$/);
    if (heading) addHeading(anchors, heading[1]);
    else if (previous && /^ {0,3}(?:=+|-+)\s*$/.test(raw)) addHeading(anchors, previous);
    previous = heading ? undefined : raw.trim();

    const line = raw.replace(/(`+).*?\1/g, "");
    for (const match of line.matchAll(/<a\s+[^>]*?\b(?:name|id)=["']([^"']+)["']/gi)) {
      anchors.add(match[1]);
    }
    // Inline links and images, reference definitions, and HTML links.
    const inline = /(?<!\\)\[[^\]]*\]\(\s*(?:<([^>]+)>|((?:[^\s()\\]|\\.|\([^()]*\))+))/g;
    const reference = /^ {0,3}\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))/g;
    const html = /<(?:a|img)\s+[^>]*?\b(?:href|src)=["']([^"']+)["']/gi;
    for (const pattern of [inline, reference, html]) {
      for (const match of line.matchAll(pattern)) {
        const href = match[1] ?? match[2];
        if (!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) {
          links.push({ file, line: index + 1, href });
        }
      }
    }
  }
}

function problem({ file, href }) {
  const [path, fragment] = href.split(/#(.*)/);
  let name, anchor;
  try {
    name = decodeURIComponent(path.split("?")[0].replace(/\\([()])/g, "$1"));
    anchor = decodeURIComponent(fragment ?? "");
  } catch {
    return "invalid URL encoding";
  }
  const target = name.startsWith("/") ? resolve(root, "." + name) :
    name ? resolve(dirname(file), name) : file;
  if (target !== root && !target.startsWith(root + sep)) return "outside documentation root";
  const entry = statSync(target, { throwIfNoEntry: false });
  if (!entry) return "missing target";
  if (!anchor) return;
  const page = entry.isDirectory() ? join(target, "README.md") : target;
  if (markdown.test(page) && !documents.get(page)?.has(anchor)) return "missing section";
}

scan(root);
for (const link of links) {
  const issue = problem(link);
  if (issue) {
    console.error(`${relative(root, link.file)}:${link.line} ${issue} ${link.href}`);
    process.exitCode = 1;
  }
}
console.log(`Checked ${links.length} internal links in ${documents.size} Markdown files.`);
