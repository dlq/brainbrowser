// SPDX-License-Identifier: AGPL-3.0-or-later
// Assemble a local, offline reference from the exact TypeScript declarations
// packaged by the two projects. Show implementation types separately.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = join(root, "build/viewer/api.html");
const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const navigation = [], entries = [];
for (const part of ["viewer", "geometry"]) {
  const packageDir = join(root, "src", part);
  const { name, version, exports } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
  const dir = part === "viewer" ? join(packageDir, "dist/viewer") : join(packageDir, "dist");
  const paths = Object.entries(exports).filter(([, target]) => part !== "viewer" || target.startsWith("./dist/viewer/"));
  const publicPaths = new Map(paths.map(([key, target]) =>
    [target.split("/").at(-1).replace(".mjs", ".d.mts"), name + key.slice(1)]));
  const files = readdirSync(dir).filter(file => file.endsWith(".d.mts") && !publicPaths.has(file));
  navigation.push("<h2>" + name + "</h2><small>" + version + "</small>");
  for (const file of [...publicPaths.keys(), ...files]) {
    const stem = file.replace(".d.mts", "");
    const id = part + "-" + stem;
    const title = publicPaths.get(file) ?? stem + " (supporting types)";
    const declaration = readFileSync(join(dir, file), "utf8").split("//# sourceMappingURL=")[0].trim();
    if (!declaration) throw new Error("Empty declarations in " + file);
    navigation.push('<a href="#' + id + '">' + escape(title.replace(name, name === title ? "Entry point" : ".")) + '</a>');
    entries.push('<section id="' + id + '"><h2>' + escape(title) + '</h2><pre>' + escape(declaration) + '</pre></section>');
  }
}

writeFileSync(output, `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BrainBrowser · API reference</title>
<style>
body{max-width:100rem;margin:auto;display:grid;grid-template-columns:17rem minmax(0,1fr);color:#162036;font:1rem/1.55 system-ui,sans-serif}
nav,main{padding:1.5rem}nav{position:sticky;top:0;height:100vh;overflow:auto;box-sizing:border-box;background:#f2f6f8}
h1,h2{letter-spacing:-.02em;margin:1rem 0 .2rem}h2{font-size:1.1rem;overflow-wrap:anywhere}
a{display:block;color:#006c6c;padding:.1rem}pre{padding:1.25rem;background:#10182b;color:#e5f3f6;border-radius:.4rem;overflow:auto;font-size:.9rem}
section:target h2{color:#006c6c;text-decoration:underline}
@media(max-width:50rem){body{display:block}nav{position:static;height:auto}main{padding:1rem}}
</style><body><nav aria-label="Modules">${navigation.join("")}</nav>
<main><h1>BrainBrowser API reference</h1>
<p>Private ES modules. These declarations describe the local builds. The viewer also exports the geometry entry point under <code>@brainbrowser/viewer/geometry</code>. Supporting types describe the public signatures and have no separate import path.</p>
${entries.join("\n")}</main></body></html>\n`);
console.log("Wrote " + entries.length + " declaration sections to " + output);
