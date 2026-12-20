// SPDX-License-Identifier: AGPL-3.0-or-later
// Generate the same standalone source file for the website and offline guide.
// No archive bytes, framework code or project dependencies are shipped here.
import { readFileSync } from "node:fs";
import { sample } from "../examples/consumer/sample.mjs";

function recipe(markdown, language) {
  const parts = markdown.split("```" + language + "\n");
  if (parts.length !== 2) throw Error("Expected one " + language + " recipe");
  return parts[1].split("\n```")[0] + "\n";
}

const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Explore a scan</title>
<h1>Explore a scan</h1>
<p>Open a .nii or .nii.gz file. It stays in this tab.</p>
<label>Open NIfTI <input id="file" type="file" accept=".nii,.nii.gz"></label>
<button id="close" disabled>Close scan</button>
<main></main>
<script type="importmap">
{"imports":{"@brainbrowser/viewer":"./vendor/viewer/index.mjs"}}
</script>
<script type="module" src="./app.js"></script>
</html>
`;

const controls = `
const input = document.querySelector("#file");
const close = document.querySelector("#close");

input.onchange = () => {
  const file = input.files[0];
  if (!file) return;
  input.value = "";
  show(file);
  close.disabled = false;
};
close.onclick = () => {
  show(null);
  close.disabled = true;
  input.focus();
};
window.addEventListener("pagehide", event => {
  if (!event.persisted) show(null);
});
`;

const entries = {
  typescript: `import { mount } from "./scan.ts";

const host = document.querySelector("section");
const status = document.querySelector("#status");
const output = document.querySelector("output");
let dispose;
function show(file) {
  dispose?.();
  dispose = file ? mount(host, file, status, output) : undefined;
}
`,
  react: `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Scan } from "./Scan.tsx";

const root = createRoot(document.querySelector("main"));
function show(file) {
  root.render(file ? <StrictMode><Scan file={file} /></StrictMode> : null);
}
`,
  vue: `import { createApp, h, shallowRef } from "vue";
import Scan from "./Scan.vue";

const file = shallowRef(null);
createApp(() => file.value ? h(Scan, { file: file.value }) : null).mount("main");
function show(next) {
  file.value = next;
}
`
};

const copyViewer = `import { cpSync, copyFileSync } from "node:fs";

const viewer = "node_modules/@brainbrowser/viewer";
cpSync(viewer + "/dist", "site/vendor", { recursive: true });
copyFileSync(viewer + "/LICENSE", "site/LICENSE");
copyFileSync(viewer + "/NOTICE.txt", "site/NOTICE.txt");
copyFileSync("index.html", "site/index.html");
`;

const vuePlugin = `import { readFileSync } from "node:fs";
import { compileScript, parse } from "vue/compiler-sfc";

const vue = {
  name: "vue",
  setup(build) {
    build.onLoad({ filter: /\\.vue$/ }, ({ path }) => {
      const { descriptor, errors } = parse(readFileSync(path, "utf8"), { filename: path });
      if (errors.length) throw errors[0];
      const script = compileScript(descriptor, { id: "scan", inlineTemplate: true });
      return { contents: script.content, loader: "ts" };
    });
  }
};
`;

const options = {
  typescript: "",
  react: '  jsx: "automatic",\n',
  vue: `  plugins: [vue],
  define: {
    __VUE_OPTIONS_API__: "true",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false"
  },
`
};

function buildFile(kind, entry) {
  if (kind === "html") return copyViewer;
  return `import { build } from "esbuild";
${kind === "vue" ? vuePlugin : ""}${copyViewer}
await build({
  entryPoints: ["${entry}"],
  outfile: "site/app.js", bundle: true, format: "esm",
  external: ["@brainbrowser/viewer"],
${options[kind]}});
`;
}

// This function also runs verbatim as the CLI in the generated file.
async function generate(projects) {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const kind = process.argv[2];
  if (!Object.hasOwn(projects, kind)) {
    console.error("Choose a starter: node starter.mjs " + Object.keys(projects).join("|"));
    process.exitCode = 1;
    return;
  }
  const directory = "brainbrowser-" + kind;
  try {
    mkdirSync(directory);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.error(directory + " already exists. Run the starter from another folder.");
    process.exitCode = 1;
    return;
  }
  for (const [file, source] of Object.entries(projects[kind])) {
    writeFileSync(directory + "/" + file, source, { flag: "wx" });
  }
  writeFileSync(directory + "/sample.nii", sample(), { flag: "wx" });
  console.log("Created " + directory + ". Keep the private viewer archive in its parent folder.");
  console.log("After building, choose " + directory + "/sample.nii in the viewer to try a synthetic scan.");
}

function projects(read) {
  const { version } = JSON.parse(read("src/viewer/package.json"));
  const { esbuild, react, "react-dom": dom, vue } = JSON.parse(read("test/integrations/package.json")).devDependencies;
  const guide = read("docs/guides/integrations.md");
  const versions = { html: {}, typescript: { esbuild }, react: { esbuild, react, "react-dom": dom }, vue: { esbuild, vue } };
  const components = { typescript: ["scan.ts", "ts"], react: ["Scan.tsx", "tsx"], vue: ["Scan.vue", "vue"] };
  const starters = {};
  for (const [kind, devDependencies] of Object.entries(versions)) {
    const entry = kind === "react" ? "main.jsx" : "main.js";
    const files = starters[kind] = {
      "package.json": JSON.stringify({
        private: true, type: "module", scripts: { build: "node build.mjs" },
        dependencies: { "@brainbrowser/viewer": "file:../brainbrowser-viewer-" + version + ".tgz" },
        devDependencies
      }, null, 2) + "\n",
      ".gitignore": "node_modules/\nsite/\n*.tgz\n/sample.nii\n",
      "build.mjs": buildFile(kind, entry)
    };
    if (kind === "html") {
      files["index.html"] = recipe(read("docs/guides/first-viewer.md"), "html");
    } else {
      const [filename, language] = components[kind];
      files[filename] = recipe(guide, language);
      files["index.html"] = kind === "typescript" ? html.replace("<main>", `<main>
<p id="status" role="status"></p>
<section aria-label="Brain scan"></section>
<output aria-live="off"></output>
`) : html;
      files[entry] = entries[kind] + controls;
    }
  }
  return starters;
}

export function starterSource(read) {
  return read("examples/consumer/sample.mjs") +
    "\n// Run with Node 24 in a folder containing your private viewer archive.\n" +
    generate.toString() + "\n\nawait generate(" + JSON.stringify(projects(read), null, 2) + ");\n";
}

if (import.meta.main) {
  await generate(projects(path => readFileSync(new URL("../" + path, import.meta.url), "utf8")));
}
