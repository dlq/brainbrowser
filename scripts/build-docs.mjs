// SPDX-License-Identifier: AGPL-3.0-or-later
// Compile one set of guides. Only the offline edition ships npm packages
// and a local server. Pages uses relative paths even for project sites.
import { hash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, resolve } from "node:path";
import { Marked, Renderer } from "marked";
import { writeReference } from "./api-reference.mjs";
import { writeClassicReference } from "./classic-api.mjs";
import { scans } from "../examples/consumer/scans.mjs";
import { createLocalizer, frenchGuide, languageLink } from "./docs/locales.mjs";
import { groups, pages, references } from "./docs/guides.mjs";
import { headingId } from "./docs/freshness.mjs";
import { checkGuides } from "./docs/check-guides.mjs";
import { buildSearch } from "./docs/search.mjs";
import { starterSource } from "./starters.mjs";
import { exampleCode } from "./docs/example-code.mjs";
import { gallery, thumbnails } from "./gallery.mjs";
import { guidePreview } from "./guide-previews.mjs";
import { headingText, wordmark } from "./docs/wordmark.mjs";

const root = resolve(import.meta.dirname, "..");
const read = path => readFileSync(join(root, path), "utf8");

const fork = "https://github.com/dlq/brainbrowser";
const slug = process.env.GITHUB_REPOSITORY ?? "dlq/brainbrowser";
if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) throw Error("Invalid GITHUB_REPOSITORY");
const repository = "https://github.com/" + slug;
const revision = process.env.GITHUB_SHA ?? "HEAD";
if (!/^(?:HEAD|[a-f0-9]{40})$/.test(revision)) throw Error("Invalid GITHUB_SHA");
const blobBase = `${repository}/blob/${revision}/`;
const packages = ["viewer", "geometry"].map(id => {
  const { version } = JSON.parse(read("src/" + id + "/package.json"));
  return { id, version, file: `brainbrowser-${id}-${version}.tgz` };
});
const samples = ["index.html", "index.mjs", "sample.mjs", "scans.mjs", "viewer.mjs", "playback.html", "playback.mjs",
  "findings.html", "findings.mjs", "examples.css", "cutaway.mjs", "signal.mjs", "workspace.mjs",
  "review.html", "qc.mjs", "qc.css"];
function installExamples({ output, publishing, write }) {
  const temp = mkdtempSync(join(tmpdir(), "brainbrowser-docs-"));
  try {
    writeFileSync(join(temp, "package.json"), '{"private":true,"type":"module"}');
    const archives = packages.map(({ id, file }) => {
      const archive = join(root, "build", id, file);
      if (!publishing) copyFileSync(archive, join(output, file));
      return archive;
    });
    execFileSync(process.execPath, [process.env.npm_execpath, "install", "--offline", "--ignore-scripts",
      "--no-audit", "--no-fund", ...archives], { cwd: temp, stdio: "inherit" });
    const viewer = join(temp, "node_modules/@brainbrowser/viewer");
    const dir = join(output, "examples");
    if (publishing) {
      mkdirSync(dir, { recursive: true });
      const scanFiles = {
        "t1.nii.gz": scans.t1, "bold.nii.gz": scans.bold,
        "anatomy.nii.gz": "3f60d4513df3b9f2bbef1fac482d0b21b56bcb869c8507bb8182aff9de196e7c",
        "cortex.bin": "66fa70e46f2d531ce6e994cf7a29654818a632d2d1295a0e264ee3b331349418"
      };
      for (const [file, sha] of Object.entries(scanFiles)) {
        const data = readFileSync(join(root, "examples/scans", file));
        if (hash("sha256", data) !== sha) throw Error("Changed MRI example " + file);
        write("examples/" + file, data);
      }
      mkdirSync(join(dir, "gallery"), { recursive: true });
      for (const file of thumbnails) {
        write("examples/gallery/" + file, readFileSync(join(root, "scripts/docs/gallery", file)));
      }
      // Keep source maps, declarations and the standalone reference out of Pages.
      for (const { id } of packages) {
        const from = join(viewer, "dist", id);
        mkdirSync(join(dir, "vendor", id), { recursive: true });
        for (const name of readdirSync(from).filter(file => file.endsWith(".mjs"))) {
          const js = readFileSync(join(from, name), "utf8");
          write(`examples/vendor/${id}/${name}`, js.replace(/^\/\/# sourceMappingURL=.*$/gm, ""));
        }
      }
    } else {
      cpSync(join(viewer, "dist"), join(dir, "vendor"), { recursive: true });
    }
    copyFileSync(join(viewer, "LICENSE"), join(dir, "LICENSE"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function target(page, href, assets) {
  if (href === "../../scripts/starters.mjs") return "examples/starter.mjs";
  if (href === fork + "/archive/refs/heads/dev.zip") return `${repository}/archive/${revision}.zip`;
  if (href.startsWith("https://dlq.ca/brainbrowser/")) return href.slice("https://dlq.ca/brainbrowser/".length);
  if (href === fork) return repository;
  if (href.startsWith(fork + "/blob/dev/")) {
    const path = href.slice((fork + "/blob/dev/").length);
    return pages.has(path) ? pages.get(path).key + ".html" : blobBase + path;
  }
  if (/^(https?:|mailto:|#)/i.test(href)) return href;
  const [relative, anchor] = href.split("#");
  const path = posix.join(posix.dirname(page), relative);
  const suffix = anchor ? "#" + anchor : "";
  if (pages.has(path)) return pages.get(path).key + ".html" + suffix;
  if (path.startsWith("examples/consumer/")) {
    const file = path.slice("examples/consumer/".length);
    if (assets.includes("examples/" + file)) return "examples/" + file + suffix;
  }
  if (path === "LICENSE") return "examples/LICENSE";
  return blobBase + path + suffix;
}

const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
function highlight(text, lang) {
  if (lang === "sh") return text.split("\n").map(line => "<span>" + escape(line) + "</span>").join("\n");
  if (!["ts", "tsx", "js", "javascript"].includes(lang)) return escape(text);
  return escape(text).replace(/&quot;.*?&quot;|\b(?:export|import|const|let|async|function|return|await|from|if|try|catch|throw|new)\b|\b\w+(?=\()/g,
    (word, i, code) => {
      const type = word.startsWith("&") ? "literal" : code[i + word.length] === "(" ? "call" : "keyword";
      return '<span class="' + type + '">' + word + "</span>";
    });
}

function render(source, page, { fr, index, files, emit, publishing, assets, localizer }) {
  const { label, localize } = localizer;
  const main = page.key === "index" || page.key === "examples";
  const preview = localize(!publishing ? "" : main ? read("scripts/docs/preview.html") : guidePreview(page.key), fr, main ? "scripts/docs/preview.html" : "scripts/guide-previews.mjs (" + page.key + ")");
  const markdown = fr ? frenchGuide(page.key, read(source), read("docs/fr-CA/" + page.key + ".md.in")) : read(source);
  const idsByPosition = fr ? [...page.headings] : [];
  if (!fr) page.headings = [];
  const marker = "<!-- MRI preview -->";
  const headings = [];
  const ids = new Set();
  const renderer = new Renderer();
  renderer.link = function(token) {
    if (!publishing && page.key === "index" && token.href === "installation.md#get-the-viewer-archive") {
      return `<a download href="./${packages[0].file}">${escape(label("Download the viewer", fr))}</a>`;
    }
    const href = target(source, token.href, assets);
    if (token.href === "../../scripts/starters.mjs") {
      return `<a class="starter-download" download="starter.mjs" href="${href}">${this.parser.parseInline(token.tokens)}</a>`;
    }
    if (publishing && href.startsWith("http://127.0.0.1:")) {
      return `${this.parser.parseInline(token.tokens)} (<code>${escape(href)}</code>)`;
    }
    return Renderer.prototype.link.call(this, { ...token, href });
  };
  renderer.html = ({ text }) => {
    if (text.trim() === marker) return preview;
    if (page.key === "examples" && text.trim() === "<!-- Example gallery -->") return localize(gallery(publishing), fr, "scripts/gallery.mjs");
    return escape(text);
  };
  renderer.paragraph = function(token) {
    // Preserve published bookmarks when a section moves. Keep other raw HTML escaped.
    const anchor = token.text.match(/^<a id="([a-z0-9-]+)"><\/a>$/);
    if (anchor) return `<div id="${anchor[1]}"></div>\n`;
    return Renderer.prototype.paragraph.call(this, token);
  };
  renderer.heading = function({ tokens, text, depth }) {
    const title = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("`", "");
    let id = headingId(text, ids);
    if (fr) {
      const original = idsByPosition.shift();
      if (original?.depth !== depth) throw Error("Heading mismatch in " + page.key + ": " + text);
      id = original.id;
    } else page.headings.push({ id, depth });
    ids.add(id);
    if (depth === 2) headings.push({ title, id });
    const label = tokens.map(token => {
      const html = this.parser.parseInline([token]);
      return token.type === "text" ? headingText(html) : html;
    }).join("");
    const heading = page.key === "index" && depth === 1
      ? label.replace(/^(.*?[.!?]) (.*)$/, "$1 <span>$2</span>") : label;
    return `<h${depth} id="${id}">${heading}</h${depth}>\n`;
  };
  renderer.code = ({ text, lang }) => {
    const type = lang?.split(/\s/)[0];
    const code = highlight(text, type);
    const copy = escape(label("Copy code", fr));
    return `<div class="snippet"><pre><code class="${type === "sh" ? "shell" : "source"}">${code}</code></pre>` +
      `<button type="button" aria-label="${copy}" title="${copy}"></button></div>`;
  };
  let article = new Marked({ renderer }).parse(markdown);
  if (!fr && source.startsWith("src/")) article = localize(article, false);
  if (idsByPosition.length) throw Error("Missing French heading in " + page.key);
  if (preview && !markdown.includes(marker)) {
    const after = page.key === "nifti-codec" ? "</button></div>" :
      page.key === "support" ? "</table>" : "</h1>";
    article = article.replace(after, () => after + "\n" + preview);
  }
  for (const section of article.split(/(?=<h[123] )/)) {
    const match = section.match(/^<h[123] id="([^"]*)">(.*?)<\/h[123]>/);
    if (!match) continue;
    const plain = html => html.replaceAll(wordmark, "BrainBrowser").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    index.push([page.key + ".html#" + match[1], label(page.title, fr), plain(match[2]), plain(section).toLowerCase()]);
  }
  // Exclude the source listing from the guide search and table of contents.
  if (preview) {
    const demo = main ? "preview" : preview.match(/data-demo="(\w+)"/)[1];
    article = article.replace(preview, () => preview + localize(exampleCode(demo, preview, files, escape), fr, "scripts/docs/example-code.mjs"));
  }
  const navigation = Object.entries(groups).map(([name, links]) => `<h2>${headingText(escape(name))}</h2>` +
    Object.entries(links).map(([key, label]) =>
      `<a href="${key}.html"${key === page.key ? ' aria-current="page"' : ""}>${label}</a>`).join("")).join("");
  const toc = headings.map(({ title, id }) => `<a href="#${id}">${escape(title)}</a>`).join("");
  const versions = packages.map(({ file, id, version }) => {
    const label = id + " " + version.replace("0.0.0-", "");
    return publishing ? label : `<a download href="./${file}">${label}</a>`;
  }).join(" · ");
  const shell = localize(`<!doctype html>
<html lang="${fr ? "fr-CA" : "en-CA"}"${preview ? " data-mri" : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title><!-- title --></title>
<link rel="stylesheet" href="docs.css">
<script defer src="language.js"></script><script defer src="search.js"></script><script defer src="docs.js"></script></head>
<body><a class="skip" href="#content">Skip to content</a>
<header>
  <a class="brand" href="index.html">${wordmark} <span class="docs-label">Docs</span></a>
  <button id="menu" aria-expanded="false" aria-controls="navigation">Menu</button>
  <div class="search" role="search">
    <input id="query" type="search" autocomplete="off" aria-label="Search the docs" placeholder="Search guides and API…" aria-controls="matches">
    <kbd>/</kbd><div id="matches" hidden></div>
  </div>
  <div class="links"><a href="api.html">API reference</a>${languageLink(page.key + ".html", fr)}<a href="${repository}">GitHub ↗</a></div>
</header>
<div class="layout">
  <nav id="navigation" aria-label="Documentation">${navigation}</nav>
  <main id="content" tabindex="-1"><article data-page="${page.key}"><!-- guide --></article>
  <footer><strong>${publishing ? "Development preview" : "Private packages"}</strong> · ${versions}<br>
  <a href="credits.html">Citation and contributors</a> · <a href="examples/LICENSE">AGPL-3.0-or-later</a> · <a href="${blobBase}${fr ? "docs/fr-CA/" + page.key + ".md.in" : source}">View source ↗</a></footer></main>
  <aside>${toc ? "<h2>On this page</h2><!-- toc -->" : ""}</aside>
</div></body></html>`, fr);
  emit(page.key + ".html", shell
    .replace("<!-- title -->", () => escape(label(page.title, fr)) + " · BrainBrowser Docs")
    .replace("<!-- toc -->", () => fr ? toc : localize(toc, false))
    .replace("<!-- guide -->", () => article));
}

function edition(fr, { output, publishing, write, files, assets, localizer, declarations }) {
  const { localize, localizeReference, localizeScript } = localizer;
  const prefix = fr ? "fr/" : "";
  const folder = join(output, prefix);
  const index = [];
  const sources = new Map();
  mkdirSync(join(folder, "examples"), { recursive: true });
  function emit(file, data) {
    // Both editions use the same verified scans, installed modules and archives.
    if (fr && file.endsWith(".html")) {
      data = data.replaceAll('src="examples/gallery/', 'src="../examples/gallery/')
        .replaceAll('href="examples/LICENSE"', 'href="../examples/LICENSE"')
        .replaceAll('href="examples/starter.mjs"', 'href="../examples/starter.mjs"')
        .replaceAll('href="./brainbrowser-', 'href="../brainbrowser-');
    }
    write(prefix + file, data);
  }
  for (const [name, source] of files) {
    // The downloadable starter is source code and is shared by both languages.
    if (name === "starter.mjs") {
      if (fr) emit("examples/" + name, source);
      continue;
    }
    const script = name === "code.mjs" ? "scripts/docs/" :
      ["panels.mjs", "phantom.mjs"].includes(name) ? "examples/review/" : "examples/consumer/";
    const contents = fr && name.endsWith(".mjs") ? localizeScript(source, true, script + name)
      .replaceAll('"./vendor/', '"../../examples/vendor/')
      .replaceAll('new URL("./', 'new URL("../../examples/') : source;
    sources.set(name, contents);
    if (fr) emit("examples/" + name, contents);
  }
  for (const path of samples.filter(path => path.endsWith(".html"))) {
    const file = "examples/" + path;
    const source = localize(read("examples/consumer/" + path)
      .replace('<html lang="en">', '<html lang="' + (fr ? "fr-CA" : "en-CA") + '"' + (publishing ? " data-mri" : "") + '>')
      .replace("<strong>BrainBrowser</strong>", '<a href="../index.html"><span>Brain</span>Browser Docs</a>')
      .replace("</nav>", languageLink(file, fr) + "</nav>")
      .replace("</header>", '</header><script defer src="../language.js"></script>')
      .replace('<a href="./sample.mjs">Sample source</a>', '<a href="../examples.html#scan-sources">Scan sources</a>')
      .replace("</footer>", ' · <a href="../support.html#source-and-license">Source and licence</a></footer>'), fr, 'examples/consumer/' + path);
    const demo = path === "review.html" ? "qc" : path.split(".")[0];
    const code = localize(exampleCode(demo, source, sources, escape, true), fr, "scripts/docs/example-code.mjs");
    emit(file, source.replace("</main>", () => code + "\n</main>"));
  }
  writeReference(declarations, undefined, "./index.html", folder);
  writeClassicReference(root, folder, blobBase);
  for (const file of references) emit(file, localizeReference(readFileSync(join(folder, file), "utf8"), file, fr));
  emit("api.css", read("scripts/docs/api.css"));
  emit("language.js", localizeScript(read("scripts/docs/language.js"), fr, "scripts/docs/language.js"));
  emit("docs.css", read("scripts/docs/docs.css") + "\n" + read("scripts/docs/gallery.css"));
  emit("docs.js", ["scripts/docs/docs.js", "scripts/docs/gallery.js"].map(file =>
    localizeScript(read(file), fr, file)).join("\n"));
  for (const [source, page] of pages) render(source, page, { fr, index, files: sources, emit, publishing, assets, localizer });
  emit("search.js", buildSearch(folder, index, fr, localizer));
}

// The checker renders the very same templates in a temporary directory.
// Only a full build installs the archives and copies the imaging assets.
export function buildDocs({ output, publishing, localizer = createLocalizer(), declarations = root, audit = false }) {
  const assets = [];
  const files = new Map();
  function write(file, data) {
    if (file.endsWith("docs.css") || file === "examples/examples.css") {
      data += read("examples/consumer/signal.css") + read("scripts/docs/example-code.css");
    }
    if (/^examples\/\w+\.(mjs|css)$/.test(file)) {
      files.set(file.slice(9), data);
    }
    writeFileSync(join(output, file), data);
    assets.push(file);
  }
  const site = { publishing, output, assets, files, write, localizer, declarations };
  mkdirSync(join(output, "examples"), { recursive: true });
  if (!audit) installExamples(site);
  if (publishing) {
    for (const name of ["guide", "display", "coordinates", "pair", "inspection", "anatomy", "review", "surface"]) {
      write("examples/" + name + ".mjs", read("examples/consumer/" + name + ".mjs"));
    }
  }
  // Reuse the QC data and panel code, with the installed NIfTI reader in place of the classic loader.
  write("examples/fixture.mjs", read("test/nifti1-fixture.js") + `
import { readScalarImage } from "./vendor/viewer/index.mjs";
export { niftiFixture };
export async function load(bytes, id) {
  const image = await readScalarImage(new Uint8Array(bytes));
  return { image, source: { id, revision: "1" } };
}
`);
  for (const file of ["phantom.mjs", "panels.mjs"]) {
    write("examples/" + file, read("examples/review/" + file).replace("./geometry/", "./vendor/geometry/"));
  }
  write("examples/code.mjs", read("scripts/docs/code.mjs"));
  for (const path of samples.filter(path => !path.endsWith(".html"))) {
    write("examples/" + path, read("examples/consumer/" + path));
  }
  write("examples/starter.mjs", starterSource(read));
  edition(false, site);
  edition(true, site);
  if (!publishing && !audit) {
    assets.push("examples/LICENSE", ...packages.map(pkg => pkg.file));
    for (const path of readdirSync(join(output, "examples/vendor"), { recursive: true })) {
      if (path.endsWith(".mjs")) assets.push("examples/vendor/" + path.replaceAll("\\", "/"));
    }
    write("routes.json", JSON.stringify(assets.sort()));
    // Keep the dependency-free launcher outside the HTTP routes.
    copyFileSync(join(root, "scripts/docs/serve.mjs"), join(output, "serve.mjs"));
  }
}

if (import.meta.main) {
  const { issues } = checkGuides();
  if (issues.length) throw Error(issues.join("\n"));
  const publishing = process.argv.includes("--pages");
  const outDir = publishing ? "build/pages" : "build/docs";
  const output = join(root, outDir);
  if (publishing) rmSync(output, { recursive: true, force: true });
  buildDocs({ output, publishing });
  console.log(`Built ${pages.size} guides, two API references and four examples in en-CA and fr-CA in ${outDir}`);
}
