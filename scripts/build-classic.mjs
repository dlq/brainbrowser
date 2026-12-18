// SPDX-License-Identifier: AGPL-3.0-or-later
// Build script-global viewers and standalone workers without a task runner.
// --check compares in memory, so tests never repair stale tracked artifacts.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { minify } from "terser";
import { classicNotices, zlibNotice } from "./classic-notices.mjs";

const root = resolve(import.meta.dirname, "..");
const read = file => readFileSync(join(root, file), "utf8");
const { version, devDependencies } = JSON.parse(read("package.json"));
const out = "build/brainbrowser-" + version;
const source = "src/brainbrowser";
const check = process.argv.includes("--check");
const license = read("license-header.txt").trimEnd();
const banner = license + "\n/* BrainBrowser v" + version +
  " · Tarek Sherif, Nicolas Kassis, Paul Mougel and contributors */";
const pako = "/*! pako " + devDependencies.pako + " · https://github.com/nodeca/pako · MIT AND Zlib\n" +
  read("node_modules/pako/LICENSE").trimEnd() + "\n\n" +
  zlibNotice(JSON.parse(read("node_modules/pako/dist/browser/pako.umd.min.js.map"))) + "\n*/\n" +
  read("node_modules/pako/dist/browser/pako.umd.min.js").split("//# sourceMappingURL=")[0].trimEnd() + "\n";

// Keep the legacy relative URL for the worker's private XML dependency.
const xmlReader = join(source, "workers", "gifti-reader.js");
const sax = "/*! sax " + devDependencies.sax + " · https://github.com/isaacs/sax-js\n" +
  read("node_modules/sax/LICENSE.md").trimEnd() + "\n*/\n" + read("node_modules/sax/lib/sax.js").trimEnd() + "\n";

function emit(file, contents) {
  const destination = join(root, file);
  if (check) {
    if (!readFileSync(destination).equals(Buffer.from(contents))) {
      throw new Error(file + " is stale. Run npm run build:classic.");
    }
    return;
  }
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, contents);
}

// The static examples work offline, independently of either viewer bundle.
for (const name of ["jquery", "jquery-ui"]) {
  const vendor = join(root, "node_modules", name);
  emit("examples/js/" + name + ".min.js", readFileSync(join(vendor, "dist", name + ".min.js")));
  emit("examples/js/" + name + ".LICENSE.txt", readFileSync(join(vendor, "LICENSE.txt")));
}
const theme = join(root, "node_modules/jquery-ui/dist/themes/ui-darkness");
const images = readdirSync(join(theme, "images")).filter(file => file.endsWith(".png")).sort();
for (const file of ["jquery-ui.min.css", ...images.map(file => "images/" + file)]) {
  emit("examples/css/ui-darkness/" + file, readFileSync(join(theme, file)));
}

function scripts(directory) {
  return readdirSync(join(root, source, directory), { recursive: true })
    .filter(file => file.endsWith(".js")).sort()
    .map(file => join(source, directory, file));
}

async function compile(files, destination) {
  // Preserve the original scripts' evaluation order and global API. Keep
  // third-party license text and avoid compressing across vendor boundaries.
  const input = files.map(file => file === join(source, "lib/pako.js") ? pako :
    read(file).replace("<%= BRAINBROWSER_VERSION %>", version)).join("\n;\n");
  const result = await minify(input, {
    compress: false,
    format: {
      preamble: files[0] === xmlReader ? "" : banner,
      comments: /^!|The MIT License|@license|@preserve|License:\s+MIT/i
    }
  });
  emit(destination, result.code.replace(/[ \t]+$/gm, "") + "\n");
}

emit(out + "/LICENSE", read("LICENSE").trimEnd() + "\n");
emit(source + "/lib/pako.js", pako);
emit(xmlReader, sax);
const shared = [source + "/brainbrowser.js", ...scripts("core"), ...scripts("lib")];
for (const name of ["volume-viewer", "surface-viewer"]) {
  await compile([...shared, source + "/" + name + ".js", ...scripts(name)],
    out + "/brainbrowser." + name + ".min.js");
}
const workers = scripts("workers");
for (const worker of workers) {
  await compile([worker], join(out, "workers", basename(worker)));
}
classicNotices(read, out, devDependencies, JSON.parse(read("package-lock.json")).packages);
console.log((check ? "Verified" : "Built") + " two classic viewers and " + workers.length + " workers.");
