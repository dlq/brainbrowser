// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { writeReference } from "../scripts/api-reference.mjs";
import { methods } from "../scripts/api-guide.mjs";

const checkout = resolve(import.meta.dirname, "..");
const read = file => readFileSync(file, "utf8");

test("offline reference covers the actual public modules, methods and linked types", async t => {
  const root = mkdtempSync(join(tmpdir(), "brainbrowser api "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const packages = ["geometry", "viewer"];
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
    for (const [path, target] of Object.entries(manifest.exports)) {
      const module = manifest.name + path.slice(1);
      const entry = target.replace(/^\.\/dist\//, "");
      const runtime = await import(pathToFileURL(join(checkout, "build", part === "viewer" ? "" : part, entry)));
      const section = html.split('data-name="' + module + '">')[1]?.split("</article>")[0];
      assert.ok(section, module);
      for (const name of Object.keys(runtime)) assert.ok(section.includes('href="#' + name + '"'), module + " " + name);
    }
    if (part === "viewer") {
      assert.doesNotMatch(html, /@brainbrowser\/geometry/);
      assert.deepEqual([...html.matchAll(/data-name="viewer\.(\w+)"/g)].map(m => m[1]).sort(), Object.keys(methods).sort());
    } else assert.doesNotMatch(html, /@brainbrowser\/viewer/);
  }
  const html = read(writeReference(root));
  assert.equal(read(writeReference(root)), html);
  assert.doesNotMatch(html, /href="\.\/index\.html"/);
  assert.match(read(writeReference(root, undefined, "./index.html")), /href="\.\/index\.html"/);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  const unique = new Set(ids);
  assert.equal(unique.size, ids.length);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(unique.has(id), id);
  for (const name of ["createViewer", "viewer-load", "viewer-dispose", "createVoxelGeometry", "ScalarImage"]) {
    assert.ok(unique.has(name), name);
  }
});
