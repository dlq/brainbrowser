// SPDX-License-Identifier: AGPL-3.0-or-later
// Generate the offline reference from a package's emitted .d.mts files.
// No build tools or runtime code from the package are imported.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { viewer, methods, geometry, typeNotes } from "./api-guide.mjs";
import { supportNote } from "./api-support.mjs";

const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const link = (id, label) => `<a href="#${escape(id)}">${escape(label)}</a>`;

// The pinned compiler starts each named declaration or export list at column
// zero, and each direct member of the inferred viewer result one level deeper.
// Keep nested objects and overloads intact when displaying a signature.
function declarations(text) {
  const items = [];
  const names = [];
  let comment = "";
  for (const block of text.split(/^(?=\/\*|import |export |declare |interface |type )/m)) {
    if (block.startsWith("/**")) {
      comment = block.replace(/^\/\*\*|\*\/\s*$/g, "").replace(/\n\s*\*\s?/g, " ").trim();
      continue;
    }
    const list = block.match(/^export (?:type )?\{([^}]*)\}/);
    if (list) {
      for (const entry of list[1].split(",")) {
        const name = entry.trim().replace(/^type /, "");
        if (name) names.push(name);
      }
    } else {
      const match = block.match(/^(export )?(?:declare )?(function|const|interface|type|class) (\w+)/);
      if (match) {
        const [, exported, kind, name] = match;
        if (exported) names.push(name);
        items.push({ name, type: kind === "interface" || kind === "type", signature: block.trim(), comment });
      } else if (block.startsWith("export ")) throw Error("Unsupported declaration " + block);
    }
    comment = "";
  }
  return { items, names };
}

function catalogue(root, part) {
  const parts = part ? [part] : ["viewer", "geometry"];
  const packages = [];
  const modules = [];
  const symbols = new Map();
  const types = [];
  const members = [];
  for (const id of parts) {
    const base = join(root, "src", id);
    const manifest = JSON.parse(read(join(base, "package.json")));
    packages.push(manifest);
    const files = new Map();
    const dist = join(base, "dist");
    const groups = id === "viewer" ? ["viewer", "geometry"] : [""];
    for (const group of groups) {
      const dir = join(dist, group);
      for (const file of readdirSync(dir).filter(f => f.endsWith(".d.mts")).sort()) {
        const fileId = join(dir, file);
        const input = read(fileId).split("//# sourceMappingURL=")[0].trim();
        if (!input) throw Error("Empty declaration " + file);
        const { items, names } = declarations(input);
        files.set(fileId, names);
        // The combined page uses the standalone geometry declarations and
        // links the viewer's bundled geometry export to the same definitions.
        if (!part && group === "geometry") continue;
        for (const item of items) {
          const { name } = item;
          const previous = symbols.get(name);
          if (previous?.file === file) {
            previous.signature += "\n" + item.signature;
            continue;
          }
          Object.assign(item, { id: name, file, paths: [], group: group || id });
          if (previous) {
            // Local helper types with the same name live in different modules.
            for (const definition of [item, previous]) definition.id = definition.file.split(".")[0] + "-" + name;
          }
          symbols.set(name, item);
          if (item.type) types.push(item);
        }
      }
    }
    for (const [subpath, target] of Object.entries(manifest.exports)) {
      const file = join(base, target.replace(/\.mjs$/, ".d.mts"));
      const mod = { id: id + "-" + (subpath === "." ? "index" : subpath.slice(2)),
        path: manifest.name + subpath.slice(1), names: files.get(file) };
      if (!mod.names) throw Error("Missing declaration for " + mod.path);
      modules.push(mod);
    }
  }
  for (const mod of modules) {
    for (const name of mod.names) {
      const item = symbols.get(name);
      if (!item || item.id !== name) throw Error("Unresolved public symbol " + name + " in " + mod.path);
      item.paths.push(mod);
    }
  }
  const create = symbols.get("createViewer");
  if (create) {
    const [call, body] = create.signature.split(/: \{\n(?=    on:)/);
    if (!body) throw Error("Cannot locate the Viewer return type");
    create.signature = call + ": Viewer;";
    const result = body.replace(/\n};$/, "").replace(/\/\*\*[\s\S]*?\*\/\s*/g, "");
    for (const block of result.split(/^(?=    (?:readonly )?\w+[:(])/m)) {
      const [, prop, name] = block.match(/^    (readonly )?(\w+)[:(]/);
      members.push({ id: "viewer-" + name, name: "viewer." + name, prop, guide: methods[name],
        signature: block.trimEnd().replace(/^    /gm, "") });
    }
  }
  const exports = [...symbols.values()].filter(s => s.paths.length && !s.type);
  const internal = exports.filter(s => s.comment.startsWith("@internal"));
  const api = exports.filter(s => !internal.includes(s));
  for (const item of api) item.guide = (item.group === "viewer" ? viewer : geometry)[item.name];
  return { packages, modules, api, members, types, internal, symbols };
}

function render(root, part, docsHome) {
  const { packages, modules, api, members, types, internal, symbols } = catalogue(root, part);
  const nav = [], pages = [];
  const support = new Set();
  const library = packages.map(p => `<span>${escape(p.name)} <b>${escape(p.version)}</b></span>`).join("");
  function section(id, label, items, intro = "") {
    if (!items.length) return;
    nav.push(link(id, label));
    pages.push(`<section id="${id}"><h2>${link(id, label)}</h2>${intro}${items.join("")}</section>`);
  }
  function signature(item) {
    const code = item.signature.replace(/^export (?:declare )?/gm, "").replace(/import\("[^"]+"\)\./g, "");
    const content = escape(code).replace(/\b(?:[A-Z]\w*|(?<=typeof )\w+)\b/g, name => {
      const symbol = symbols.get(name);
      const target = symbol?.id === name ? symbol : types.find(t => t.name === name && t.file === item.file);
      if (!target || target === item) return name;
      if (!target.paths.length) support.add(target);
      return link(target.id, name);
    });
    return `<pre class="signature"><code>${content}</code></pre>`;
  }
  function example(code) {
    return `<div class="example"><button hidden type="button">Copy</button><pre><code>${escape(code)}</code></pre></div>`;
  }
  function entry(item) {
    const { name, id, paths = [], guide, comment } = item;
    const { text, returns, errors, example: code } = typeof guide === "string" ? { text: guide } : guide || {};
    const description = text || comment?.replace(/^@internal /, "Internal helper. ") || (item.type && typeNotes[name]);
    // The support policy accompanies the combined docs. The individual
    // archives keep the exact standalone references they shipped with.
    const note = !part && supportNote(name);
    const summary = description ? `<p>${escape(description)}</p>` : "";
    const from = paths.map(mod => link(mod.id, mod.path)).join(" · ");
    const js = part === "viewer" ? code?.replaceAll('"@brainbrowser/geometry"', '"@brainbrowser/viewer/geometry"') : code;
    return `<article id="${id}" data-name="${name}"><h3>${link(id, name)}</h3>
      ${from ? `<div class="paths">${from}</div>` : ""}
      ${note ? `<p><strong>${escape(note)}</strong></p>` : ""}${summary}
      ${signature(item)}
      ${returns ? `<p><strong>Returns</strong> ${escape(returns)}</p>` : ""}
      ${errors ? `<p><strong>Errors</strong> ${escape(errors)}</p>` : ""}
      ${js ? example(js) : ""}</article>`;
  }

  function shortcuts(items) {
    return '<div class="links">' + items.map(item => link(item.id, item.name.replace(/^viewer\./, ""))).join(" ") + "</div>";
  }
  const start = api.find(s => s.name === "createViewer") || api.find(s => s.name === "createVoxelGeometry");
  if (start) section("start", start.group === "viewer" ? "Mount a viewer" : "Locate a voxel", [entry(start)]);
  const actions = members.filter(m => !m.prop);
  section("controls", "Viewer methods", actions.map(entry),
    "<p>These examples use a mounted viewer. Supply your own file or image and load it before working with a selection. Frames and voxel indices start at zero.</p>" + shortcuts(actions));
  section("properties", "Viewer properties", members.filter(m => m.prop).map(entry));
  section("rendering", "Rendering and input", api.filter(s => s !== start && s.group === "viewer").map(entry));
  const functions = api.filter(s => s !== start && s.group === "geometry");
  section("measurements", "Geometry and measurements", functions.map(entry), shortcuts(functions));
  section("modules", "Import paths", modules.map(({ id, path, names }) =>
    `<article id="${id}" data-name="${escape(path)}"><h3>${link(id, path)}</h3><div class="links">${names.map(name => link(name, name)).join(" ")}</div></article>`),
    (part ? "" : "<p>In a viewer app, use <code>@brainbrowser/viewer/geometry</code>. The standalone geometry subpaths are for compatibility with earlier previews.</p>") +
    "<p>These ES module paths refer to locally installed preview packages. Use a type-only import for TypeScript types. Select a name to see its signature and available paths.</p>");
  types.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  section("types", "Public types", types.filter(t => t.paths.length).map(entry));
  section("internal", "Internal exports", internal.map(entry),
    "<p>These helpers are exposed by individual subpaths and may change without notice. Use the public geometry entry point in applications.</p>");
  // Rendering a signature can add further dependencies. The Set iterator visits
  // each one once, including local declarations needed by typeof expressions.
  const dependencies = [];
  for (const item of support) dependencies.push(entry(item));
  section("support", "Supporting declarations", dependencies,
    "<p>These declarations explain the signatures above. They have no public import path.</p>");
  const classic = docsHome && !part ? '<a href="classic-api.html">Classic API</a>' : "";
  return referencePage(library + classic, nav.join(""), pages.join(""), docsHome);
}

export function writeReference(root, part, docsHome, outputDirectory) {
  if (part !== undefined && !["geometry", "viewer"].includes(part)) throw Error("Expected viewer or geometry");
  const output = part ? join(root, "src", part, "dist/api.html") :
    join(outputDirectory ?? join(root, "build", docsHome ? "docs" : "viewer"), "api.html");
  const html = render(root, part, docsHome);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, html);
  return output;
}

if (import.meta.main) {
  const output = writeReference(resolve(import.meta.dirname, ".."), process.argv[2]);
  // During prepack, npm pack --silent must print only the archive filename.
  if (!process.argv[2]) console.log("Wrote reference to " + output);
}

export function referencePage(library, nav, entries, docsHome, title = "API reference") {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BrainBrowser · ${escape(title)}</title>
<style>
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:#f4f8f9;color:#19334a;font:1rem/1.58 system-ui,sans-serif}
header,main{padding:clamp(1rem,3vw,3rem)}
main{background:#fff;overflow-wrap:anywhere;min-width:0;padding-top:2rem}
a{color:#006962;text-underline-offset:3px}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid #13827a;outline-offset:3px}
header{align-self:start}
.brand{font-size:1.3rem;font-weight:750;letter-spacing:-.04em}
.brand span{color:#007564}
.back{display:block;margin-bottom:.6rem}
form{margin:1.5rem 0}
input{background:white;border:1px solid #829ca5;width:100%;border-radius:.4rem;padding:.62rem .8rem;font:inherit}
nav a,#results a{display:block;padding:.4rem .15rem;overflow-wrap:anywhere;font-weight:500}
nav a{text-decoration:none}
nav a:hover{text-decoration:underline}
h1,h2,h3{line-height:1.25;margin:0;letter-spacing:-.035em}
h1{font-size:clamp(2rem,4vw,2.75rem)}
h2{color:#006962;font-size:1.4rem;border-bottom:2px solid #d7e8e8;padding-bottom:.6rem}
h3{font:650 1.18rem/1.45 ui-monospace,monospace}
h2 a,h3 a{color:inherit;text-decoration:none}
h2 a:hover,h3 a:hover{text-decoration:underline}
.meta,.links{display:flex;flex-wrap:wrap;column-gap:1.2rem;row-gap:.4rem}
.meta,.paths{font: .87rem/1.6 ui-monospace,monospace;margin-top:.5rem;color:#52697a}
section,article{scroll-margin-top:.8rem}
section{margin-top:2rem}
article{padding:1.2rem 0}
article+article{border-top:1px solid #dce5e8}
article:target h3{color:#006c64;border-left:4px solid #099582;padding-left:.6rem}
p{max-width:75ch;margin:.7rem 0}
strong{color:#006962;margin-right:.25rem}
pre{margin:.85rem 0 0;padding:1rem 1.2rem;border-radius:.55rem;font:.92rem/1.6 ui-monospace,monospace;tab-size:2}
pre code{font:inherit}
.signature{white-space:pre-wrap;overflow-wrap:anywhere;background:#edf4f6}
.example{position:relative;color:#e0f8f1;background:#142c42;border-radius:.55rem}
.example pre{white-space:pre-wrap;overflow-wrap:anywhere;padding-right:5rem}
button{position:absolute;top:.7rem;right:.7rem;padding:.28rem .66rem;color:#efffff;background:#21475a;border:1px solid #80acb4;border-radius:.35rem;cursor:pointer}
.links{margin-top:1rem;font-family:ui-monospace,monospace;font-size:.92rem}
.to-top{display:inline-block;margin-top:1rem}
@media(min-width:54rem){
  body{max-width:85rem;margin:auto;display:grid;grid-template-columns:20rem 1fr}
  header{position:sticky;top:0;max-height:100vh;overflow:auto}
}
@media(max-width:68rem){
  .example pre{padding:3rem 1rem 1rem}
}
@media(max-width:53.99rem){
  header{padding-block:1rem}
  nav{display:flex;gap:.15rem .8rem;flex-wrap:wrap;font-size:.92rem}
  form{margin:.7rem 0}
  #results{max-height:55vh;overflow:auto}
  .to-top{position:fixed;bottom:1rem;right:1rem;background:white;padding:.35rem .8rem;border:1px solid #8baba9;border-radius:.4rem}
  body:not(:has(:target)) .to-top{display:none}
}
</style>${docsHome ? '\n<link rel="stylesheet" href="api.css">' : ""}
</head>
<body>
<header id="top">
${docsHome ? `<a class="back" href="${escape(docsHome)}">← Documentation</a>` : ""}
<div class="brand">Brain<span>Browser</span></div>
<form role="search" hidden><input type="search" id="search" placeholder="Search API" aria-label="Search API" autocomplete="off"></form>
<div role="status" id="status"></div>
<div id="results" hidden></div>
<nav aria-label="Reference sections">${nav}</nav>
</header>
<main>
<h1>${escape(title)}</h1>
<div class="meta">${library}${docsHome ? '<a href="support.html">API support and license</a>' : ""}</div>
${entries}
<a class="to-top" href="#top">Back to top</a>
</main>
<script>
const search = document.querySelector("#search");
const statusLine = document.querySelector("#status");
const results = document.querySelector("#results");
const nav = document.querySelector("nav");
const sections = Array.from(document.querySelectorAll("article"), article => ({
  heading: article.querySelector("h3 a"),
  name: article.dataset.name.toLowerCase(),
  text: article.textContent.toLowerCase()
}));
search.form.hidden = false;
function updateResults() {
  const query = search.value.trim().toLowerCase();
  const words = query.split(/\\s+/);
  const matches = query ? sections.filter(item => words.every(word => item.text.includes(word))) : [];
  matches.sort((a, b) => Number(b.name.includes(query)) - Number(a.name.includes(query)));
  statusLine.textContent = !query ? "" : matches.length ? matches.length + (matches.length === 1 ? " result" : " results") : "No matches. Try a shorter term.";
  results.replaceChildren(...matches.map(item => item.heading.cloneNode(true)));
  results.hidden = !query;
  nav.hidden = !!query;
}
search.addEventListener("input", updateResults);
search.form.addEventListener("submit", event => {
  event.preventDefault();
  results.querySelector("a")?.click();
});
for (const button of document.querySelectorAll("button")) {
  button.hidden = false;
  button.addEventListener("click", async () => {
    const code = button.nextElementSibling.querySelector("code");
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent = "Selected";
    }
    setTimeout(() => { button.textContent = "Copy"; }, 1800);
  });
}
</script>
</body></html>
`;
}
