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
import { buildSearch } from "./docs/search.mjs";
import { starterSource } from "./starters.mjs";
import { exampleCode } from "./docs/example-code.mjs";
import { gallery, thumbnails } from "./gallery.mjs";
import { guidePreview } from "./guide-previews.mjs";
import { headingText, wordmark } from "./docs/wordmark.mjs";

const root = resolve(import.meta.dirname, "..");
const publishing = process.argv.includes("--pages");
const outDir = publishing ? "build/pages" : "build/docs";
const output = join(root, outDir);
const read = path => readFileSync(join(root, path), "utf8");
const assets = ["api.html", "classic-api.html"];
const files = new Map();
function write(file, data) {
  if (file === "docs.css" || file === "examples/examples.css") {
    data += read("examples/consumer/signal.css") + read("scripts/docs/example-code.css");
  }
  if (/^examples\/\w+\.(mjs|css)$/.test(file)) files.set(file.slice(9), data);
  writeFileSync(join(output, file), data);
  assets.push(file);
}
const fork = "https://github.com/dlq/brainbrowser";
const slug = process.env.GITHUB_REPOSITORY ?? "dlq/brainbrowser";
if (!/^[\w.-]+\/[\w.-]+$/.test(slug)) throw Error("Invalid GITHUB_REPOSITORY");
const repository = "https://github.com/" + slug;
const revision = process.env.GITHUB_SHA ?? "HEAD";
if (!/^(?:HEAD|[a-f0-9]{40})$/.test(revision)) throw Error("Invalid GITHUB_SHA");
const blobBase = `${repository}/blob/${revision}/`;
const groups = {
  "Use the viewer": {
    index: "Overview", "getting-started": "Open a scan", controls: "Controls and shortcuts",
    examples: "Examples", formats: "Formats and limits", troubleshooting: "Troubleshooting"
  },
  "Embed BrainBrowser": {
    installation: "Installation", "first-viewer": "First viewer", integrations: "Integration recipes",
    embedding: "Plain HTML and CSP", webview: "VS Code webviews", portal: "Research portals"
  },
  "Work with images": {
    "nifti-affine": "Coordinates", inspection: "Time series", cutaway: "3D cutaways",
    "surface-link": "Linked surfaces", deformation: "Displacement fields",
    review: "Findings and comparison", reproducibility: "Reproduce a finding", progressive: "Loading large scans"
  },
  Reference: {
    api: "API reference", viewer: "Viewer package", geometry: "Geometry package",
    "nifti-codec": "NIfTI", mgh: "MGH and FreeSurfer", dicom: "DICOM",
    classic: "Classic viewers", "classic-api": "Classic API", migration: "Migration"
  },
  Project: {
    credits: "Citation and contributors", support: "API support and license", project: "Contributing"
  }
};
const formats = ["progressive", "nifti-codec", "nifti-affine", "mgh", "dicom"];
const pages = new Map();
for (const group of Object.values(groups)) {
  for (const [key, title] of Object.entries(group)) {
    if (assets.includes(key + ".html")) continue;
    const source = ["viewer", "geometry"].includes(key) ? `src/${key}/README.md` :
      `docs/${formats.includes(key) ? "formats" : "guides"}/${key === "index" ? "overview" : key}.md`;
    pages.set(source, { key, title });
  }
}

const packages = ["viewer", "geometry"].map(id => {
  const { version } = JSON.parse(read("src/" + id + "/package.json"));
  return { id, version, file: `brainbrowser-${id}-${version}.tgz` };
});
const samples = ["index.html", "index.mjs", "sample.mjs", "scans.mjs", "playback.html", "playback.mjs",
  "findings.html", "findings.mjs", "examples.css", "cutaway.mjs", "signal.mjs", "workspace.mjs",
  "review.html", "qc.mjs", "qc.css"];
function installExamples() {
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
      for (const name of ["guide", "display", "coordinates", "pair", "inspection", "anatomy", "review", "surface"]) {
        write("examples/" + name + ".mjs", read("examples/consumer/" + name + ".mjs"));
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
    copyFileSync(join(viewer, "LICENSE"), join(dir, "LICENSE"));
    write("examples/code.mjs", read("scripts/docs/code.mjs"));
    for (const path of samples.filter(path => !path.endsWith(".html"))) {
      write("examples/" + path, read("examples/consumer/" + path));
    }
    for (const path of samples.filter(path => path.endsWith(".html"))) {
      const source = read("examples/consumer/" + path)
        .replace('<html lang="en">', publishing ? '<html lang="en" data-mri>' : '<html lang="en">')
        .replace("<strong>BrainBrowser</strong>", '<a href="../index.html"><span>Brain</span>Browser Docs</a>')
        .replace('<a href="./sample.mjs">Sample source</a>', '<a href="../examples.html#scan-sources">Scan sources</a>')
        .replace("</footer>", ' · <a href="../support.html#source-and-license">Source and license</a></footer>');
      const demo = path === "review.html" ? "qc" : path.split(".")[0];
      const code = exampleCode(demo, source, files, escape, true);
      write("examples/" + path, source.replace("</main>", () => code + "\n</main>"));
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function target(page, href) {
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

const index = [];
function render(source, page) {
  const main = page.key === "index" || page.key === "examples";
  const preview = !publishing ? "" : main ? read("scripts/docs/preview.html") : guidePreview(page.key);
  const markdown = read(source);
  const marker = "<!-- MRI preview -->";
  const headings = [];
  const ids = new Set();
  const renderer = new Renderer();
  renderer.link = function(token) {
    if (!publishing && page.key === "index" && token.href === "installation.md#get-the-viewer-archive") {
      return `<a download href="./${packages[0].file}">Download the viewer</a>`;
    }
    const href = target(source, token.href);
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
    if (page.key === "examples" && text.trim() === "<!-- Example gallery -->") return gallery(publishing);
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
    const base = title.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");
    let id = base;
    for (let n = 1; ids.has(id); n++) id = base + "-" + n;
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
    return `<div class="snippet"><pre><code class="${type === "sh" ? "shell" : "source"}">${code}</code></pre>` +
      '<button type="button" aria-label="Copy code" title="Copy code"></button></div>';
  };
  let article = new Marked({ renderer }).parse(markdown);
  if (preview && !markdown.includes(marker)) {
    const after = page.key === "nifti-codec" ? "</button></div>" :
      page.key === "support" ? "</table>" : "</h1>";
    article = article.replace(after, () => after + "\n" + preview);
  }
  for (const section of article.split(/(?=<h[123] )/)) {
    const match = section.match(/^<h[123] id="([^"]*)">(.*?)<\/h[123]>/);
    if (!match) continue;
    const plain = html => html.replaceAll(wordmark, "BrainBrowser").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    index.push([page.key + ".html#" + match[1], page.title, plain(match[2]), plain(section).toLowerCase()]);
  }
  // Exclude the source listing from the guide search and table of contents.
  if (preview) {
    const demo = main ? "preview" : preview.match(/data-demo="(\w+)"/)[1];
    article = article.replace(preview, () => preview + exampleCode(demo, preview, files, escape));
  }
  const navigation = Object.entries(groups).map(([name, links]) => `<h2>${headingText(escape(name))}</h2>` +
    Object.entries(links).map(([key, label]) =>
      `<a href="${key}.html"${key === page.key ? ' aria-current="page"' : ""}>${label}</a>`).join("")).join("");
  const toc = headings.map(({ title, id }) => `<a href="#${id}">${escape(title)}</a>`).join("");
  const versions = packages.map(({ file, id, version }) => {
    const label = id + " " + version.replace("0.0.0-", "");
    return publishing ? label : `<a download href="./${file}">${label}</a>`;
  }).join(" · ");
  write(page.key + ".html", `<!doctype html>
<html lang="en"${preview ? " data-mri" : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${page.title} · BrainBrowser Docs</title>
<link rel="stylesheet" href="docs.css">
<script defer src="search.js"></script><script defer src="docs.js"></script></head>
<body><a class="skip" href="#content">Skip to content</a>
<header>
  <a class="brand" href="index.html">${wordmark} <span class="docs-label">Docs</span></a>
  <button id="menu" aria-expanded="false" aria-controls="navigation">Menu</button>
  <div class="search" role="search">
    <input id="query" type="search" autocomplete="off" aria-label="Search the docs" placeholder="Search guides and API…" aria-controls="matches">
    <kbd>/</kbd><div id="matches" hidden></div>
  </div>
  <div class="links"><a href="api.html">API reference</a><a href="${repository}">GitHub ↗</a></div>
</header>
<div class="layout">
  <nav id="navigation" aria-label="Documentation">${navigation}</nav>
  <main id="content" tabindex="-1"><article data-page="${page.key}">${article}</article>
  <footer><strong>${publishing ? "Development preview" : "Private packages"}</strong> · ${versions}<br>
  <a href="credits.html">Citation and contributors</a> · <a href="examples/LICENSE">AGPL-3.0-or-later</a> · <a href="${blobBase}${source}">View source ↗</a></footer></main>
  <aside>${toc ? "<h2>On this page</h2>" + toc : ""}</aside>
</div></body></html>`);
}

if (publishing) rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
installExamples();
write("examples/starter.mjs", starterSource(read));
writeReference(root, undefined, "./index.html", output);
writeClassicReference(root, output, blobBase);
write("api.css", read("scripts/docs/api.css"));
for (const ext of ["css", "js"]) {
  write("docs." + ext, read("scripts/docs/docs." + ext) + "\n" + read("scripts/docs/gallery." + ext));
}
for (const [source, page] of pages) render(source, page);
write("search.js", buildSearch(output, index));
if (!publishing) {
  assets.push("examples/LICENSE", ...packages.map(pkg => pkg.file));
  for (const path of readdirSync(join(output, "examples/vendor"), { recursive: true })) {
    if (path.endsWith(".mjs")) assets.push("examples/vendor/" + path.replaceAll("\\", "/"));
  }
  write("routes.json", JSON.stringify(assets.sort()));
  // Keep the dependency-free launcher outside the HTTP routes.
  copyFileSync(join(root, "scripts/docs/serve.mjs"), join(output, "serve.mjs"));
}
console.log(`Built ${pages.size} guides, two API references and four examples in ${outDir}`);
