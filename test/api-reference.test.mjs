// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { parse } from "@babel/parser";
import { writeReference } from "../scripts/api-reference.mjs";
import { geometry, methods, viewer } from "../scripts/api-guide.mjs";
import { previewHelpers, internalHelpers } from "../scripts/api-support.mjs";

const checkout = resolve(import.meta.dirname, "..");
const read = file => readFileSync(file, "utf8");

// Parse the compiler output independently of the lightweight package generator.
// Runtime imports alone cannot detect a missing type, including a re-export.
function declaredExports(file) {
  const { program } = parse(read(file), { sourceType: "module", plugins: [["typescript", { dts: true }]] });
  const names = new Set();
  for (const statement of program.body) {
    if (statement.type !== "ExportNamedDeclaration") continue;
    const { declaration, specifiers } = statement;
    for (const specifier of specifiers) names.add(specifier.exported.name);
    if (declaration?.type === "VariableDeclaration") {
      for (const variable of declaration.declarations) names.add(variable.id.name);
    } else if (declaration) names.add(declaration.id.name);
  }
  return [...names].sort();
}

test("offline reference covers the actual public modules, methods and linked types", async t => {
  const root = mkdtempSync(join(tmpdir(), "brainbrowser api "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const packages = ["geometry", "viewer"];
  const modules = new Map();
  for (const part of packages) {
    const dir = join(root, "src", part);
    // Use the ordinary test compilation, independent of npm pack and any old dist.
    for (const group of part === "viewer" ? packages : [part]) {
      const source = join(checkout, "build", group);
      const out = join(dir, "dist", part === "viewer" ? group : "");
      mkdirSync(out, { recursive: true });
      for (const file of readdirSync(source)) {
        if (file.endsWith(".d.mts")) copyFileSync(join(source, file), join(out, file));
      }
    }
    copyFileSync(join(checkout, "src", part, "package.json"), join(dir, "package.json"));
    const manifest = JSON.parse(read(join(dir, "package.json")));
    const html = read(writeReference(root, part));
    assert.ok(html.includes(manifest.version));
    assert.doesNotMatch(html, /classic-api\.html|<link rel="stylesheet"/);
    const entries = new Map([...html.matchAll(/<article id="([^"]+)"[\s\S]*?<\/article>/g)].map(m => [m[1], m[0]]));
    for (const [path, target] of Object.entries(manifest.exports)) {
      const module = manifest.name + path.slice(1);
      const entry = target.replace(/^\.\/dist\//, "");
      const runtime = await import(pathToFileURL(join(checkout, "build", part === "viewer" ? "" : part, entry)));
      modules.set(module, runtime);
      const section = html.split('data-name="' + module + '">')[1]?.split("</article>")[0];
      assert.ok(section, module);
      for (const name of Object.keys(runtime)) assert.ok(section.includes('href="#' + name + '"'), module + " " + name);
      const expected = declaredExports(join(dir, target.replace(/\.mjs$/, ".d.mts")));
      const links = section.split('<div class="links">')[1];
      assert.deepEqual([...links.matchAll(/href="#([^"]+)"/g)].map(m => m[1]).sort(), expected, module);
      for (const name of expected) assert.match(entries.get(name), /<p>[^<]+<\/p>/, module + " " + name);
    }
    if (part === "viewer") {
      assert.match(entries.get("viewer-setVolume"), /Experimental 3D API/);
      assert.doesNotMatch(html, /@brainbrowser\/geometry/);
      assert.deepEqual([...html.matchAll(/data-name="viewer\.(\w+)"/g)].map(m => m[1]).sort(), Object.keys(methods).sort());
    } else {
      assert.match(entries.get("parseNiftiPrefix"), /Implementation helper/);
      assert.doesNotMatch(html, /@brainbrowser\/viewer/);
    }
  }
  const html = read(writeReference(root));
  assert.equal(read(writeReference(root)), html);
  assert.doesNotMatch(html, /href="\.\/index\.html"|classic-api\.html/);
  const site = read(writeReference(root, undefined, "./index.html"));
  assert.match(site, /href="\.\/index\.html"/);
  assert.match(site, /href="classic-api\.html"/);
  assert.match(site, /href="support\.html"/);
  for (const name of [...previewHelpers, ...internalHelpers, "viewer.setVolume", "viewer.volumeMode", "createVolumeView"]) {
    const entry = site.split('data-name="' + name + '">')[1].split("</article>")[0];
    assert.ok(entry.includes(name.startsWith("viewer.") || name === "createVolumeView"
      ? "Experimental 3D API" : "Implementation helper"), name);
  }
  assert.match(site, /href="api\.css"/);
  const output = join(root, "public");
  assert.equal(writeReference(root, undefined, "./index.html", output), join(output, "api.html"));
  assert.equal(read(join(output, "api.html")), site);
  const internal = html.split('<section id="internal">')[1].split("</section>")[0];
  for (const name of ["parseNiftiPrefix", "abortReason", "loadSequentialNifti"]) {
    assert.ok(internal.includes('data-name="' + name + '"'), name);
  }
  const support = html.split('<section id="support">')[1].split("</section>")[0];
  assert.match(support, /typeof <a href="#palettes">palettes<\/a>/);
  assert.match(support, /typeof <a href="#prepareOverlay">prepareOverlay<\/a>/);
  assert.doesNotMatch(support, /data-name="(?:LoadedImage|PanelHost|SliceTile)"/);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  const unique = new Set(ids);
  assert.equal(unique.size, ids.length);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(unique.has(id), id);
  for (const name of ["createViewer", "viewer-load", "viewer-dispose", "createVoxelGeometry", "ScalarImage"]) {
    assert.ok(unique.has(name), name);
  }
  modules.set("three", await import("three"));
  await t.test("reference snippets use valid module syntax and available imports", () => checkExamples(modules));
});

function checkExamples(modules) {
  for (const { example } of [...Object.values(viewer), ...Object.values(methods), ...Object.values(geometry)]) {
    if (!example) continue;
    const { program } = parse(example, { sourceType: "module" });
    for (const statement of program.body) {
      if (statement.type !== "ImportDeclaration") continue;
      const path = statement.source.value;
      const runtime = modules.get(path);
      assert.ok(runtime, path);
      for (const { imported } of statement.specifiers) {
        if (imported) assert.ok(Object.hasOwn(runtime, imported.name), path + " " + imported.name);
      }
    }
  }
}
