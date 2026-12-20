// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { starterSource } from "../scripts/starters.mjs";
import { sample } from "../examples/consumer/sample.mjs";

export async function checkStarters(browser, dir, kinds, download) {
  const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const { version } = JSON.parse(read("src/viewer/package.json"));
  const tools = JSON.parse(read("test/integrations/package.json")).devDependencies;
  const required = {
    html: [], typescript: ["esbuild"], react: ["esbuild", "react", "react-dom"], vue: ["esbuild", "vue"]
  };
  const source = starterSource(read);
  if (download !== undefined) assert.equal(download, source);
  writeFileSync(join(dir, "starter.mjs"), source);

  for (const kind of kinds) {
    const run = (cwd, ...args) => execFileSync(process.execPath, args, { cwd, stdio: "inherit" });
    run(dir, "starter.mjs", kind);
    const app = join(dir, "brainbrowser-" + kind);
    const sampleFile = join(app, "sample.nii");
    assert.deepEqual(readFileSync(sampleFile), Buffer.from(sample()));
    const manifest = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
    assert.equal(manifest.private, true);
    assert.equal(manifest.scripts.build, "node build.mjs");
    assert.deepEqual(manifest.dependencies, { "@brainbrowser/viewer": `file:../brainbrowser-viewer-${version}.tgz` });
    assert.deepEqual(manifest.devDependencies, Object.fromEntries(required[kind].map(name => [name, tools[name]])));
    if (kind === "html") {
      const retry = spawnSync(process.execPath, ["starter.mjs", kind], { cwd: dir, encoding: "utf8" });
      assert.equal(retry.status, 1);
      assert.match(retry.stderr, /already exists/);
      run(app, process.env.npm_execpath, "install", "--offline", "--ignore-scripts");
      run(app, process.env.npm_execpath, "run", "build");
    } else {
      // The integration suite supplies the locked framework toolchain in
      // the parent. Use only the viewer archive installed in the host.
      symlinkSync(join(dir, "node_modules"), join(app, "node_modules"), "junction");
      run(app, "build.mjs");
    }
    assert.ok(!existsSync(join(app, "site", "sample.nii")));
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    const base = "https://starter.test/";
    await page.route("**/*", route => {
      const url = route.request().url();
      if (!url.startsWith(base)) return route.abort();
      return route.fulfill({ path: join(app, "site", url.slice(base.length) || "index.html") });
    });
    await page.goto(base);
    const input = page.getByLabel("Open NIfTI");
    const close = page.getByRole("button", { name: "Close scan" });
    assert.ok(await close.isDisabled());
    await input.setInputFiles({ name: "scan.nii", mimeType: "application/octet-stream", buffer: Buffer.from("broken") });
    await page.getByText(/Could not open/).waitFor();
    await input.setInputFiles(sampleFile);
    const axial = page.locator('canvas[data-plane="axial"]');
    assert.match(await axial.getAttribute("aria-description"), /^Stored voxel 24, 24, 24\. Frame 0\. Value 144\./);
    await axial.press("ArrowRight");
    await page.getByText("Stored voxel 25, 24, 24. Frame 0. Value 144.").waitFor({ state: "attached" });
    assert.equal(await page.locator("canvas").count(), 3);
    await close.click();
    await page.locator("canvas").first().waitFor({ state: "detached" });
    assert.ok(await input.evaluate(node => node === document.activeElement));
    assert.deepEqual(errors, []);
    await page.close();
    console.log(kind + " starter passed build, failed load, recovery, keyboard navigation and teardown");
  }
}
