// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import test from "node:test";

test("classic source archive serves listed gzip assets and keeps other local files private", async () => {
  const root = mkdtempSync(join(tmpdir(), "classic-"));
  let server;
  try {
    const scripts = join(root, "scripts");
    mkdirSync(scripts);
    for (const name of ["serve-classic.mjs", "classic-assets.txt"]) {
      copyFileSync(new URL("../scripts/" + name, import.meta.url), join(scripts, name));
    }
    const models = join(root, "examples/models");
    mkdirSync(models, { recursive: true });
    writeFileSync(join(models, "car.obj.gz"), gzipSync("public model"));
    writeFileSync(join(models, "local.nii"), "private");
    symlinkSync("local.nii", join(models, "functional.nii"));
    const { serveClassic } = await import(pathToFileURL(join(scripts, "serve-classic.mjs")));
    const running = await serveClassic();
    server = running.server;
    const get = file => fetch(running.url + file);
    const response = await get("models/car.obj");
    assert.equal(response.headers.get("content-encoding"), "gzip");
    assert.equal(await response.text(), "public model");
    for (const path of ["models/local.nii", "models/functional.nii", "scripts/serve-classic.mjs", "models/missing"]) {
      assert.equal((await get(path)).status, 404);
    }
  } finally {
    server?.closeAllConnections();
    server?.close();
    rmSync(root, { recursive: true, force: true });
  }
});
