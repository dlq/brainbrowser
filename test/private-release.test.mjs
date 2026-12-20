// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { registryRoute } from "../scripts/check-private-registry.mjs";
import { betaManifest, checkMetadata, checkReceipt } from "../scripts/check-private-release.mjs";

test("only private development packages with matching fork metadata can enter the rehearsal", () => {
  for (const id of ["viewer", "geometry"]) {
    const manifest = JSON.parse(readFileSync(new URL("../src/" + id + "/package.json", import.meta.url)));
    checkMetadata(manifest, id);
    for (const override of [
      { private: false }, { name: "brainbrowser" }, { version: "1.0.0" },
      { repository: { ...manifest.repository, directory: "src" } }, { bugs: {} }, { homepage: "" },
      { publishConfig: { access: "public" } }, { scripts: { prepublishOnly: "do-something" } }
    ]) assert.throws(() => checkMetadata({ ...manifest, ...override }, id), assert.AssertionError);
  }
});

test("the offline beta rehearsal is viewer-only, stays private and leaves the preview intact", () => {
  const viewer = Object.freeze(JSON.parse(readFileSync(new URL("../src/viewer/package.json", import.meta.url))));
  const beta = betaManifest(viewer);
  assert.deepEqual(beta, { ...viewer, version: "1.0.0-beta.1", private: true });
  assert.deepEqual(betaManifest(viewer, 2), { ...beta, version: "1.0.0-beta.2" });
  assert.throws(() => betaManifest(viewer, "latest"));
  assert.throws(() => betaManifest(beta));
  assert.throws(() => betaManifest({ ...viewer, private: false }));
  assert.throws(() => betaManifest(JSON.parse(readFileSync(new URL("../src/geometry/package.json", import.meta.url)))));
});

test("the fixture accepts only local, unauthenticated GETs for viewer metadata and staged files", () => {
  const host = "127.0.0.1:8012";
  const archives = new Set(["/@brainbrowser/viewer/-/mock.tgz"]);
  const route = overrides => registryRoute({
    socket: { remoteAddress: "127.0.0.1" }, headers: { host },
    method: "GET", url: "/@brainbrowser%2fviewer", ...overrides
  }, host, archives);
  assert.equal(route({}), "metadata");
  assert.equal(route({ url: "/@brainbrowser/viewer/-/mock.tgz" }), "archive");
  assert.equal(route({ url: "/@brainbrowser%2fgeometry" }), 404);
  assert.equal(route({ url: "https://registry.invalid/@brainbrowser%2fviewer" }), 404);
  assert.equal(route({ socket: { remoteAddress: "192.0.2.1" } }), 403);
  assert.equal(route({ headers: { host: "registry.invalid" } }), 403);
  for (const key of ["authorization", "proxy-authorization"]) {
    assert.equal(route({ headers: { host, [key]: "unexpected" } }), 403);
  }
  for (const method of ["PUT", "POST", "PATCH", "DELETE"]) assert.equal(route({ method }), 405);
});

test("the npm dry run must describe the inspected tarball and its exact file list", () => {
  const bytes = Buffer.from("mock tarball");
  const pkg = { name: "@brainbrowser/viewer", version: "0.0.0-dev.1", bytes: bytes.length,
    members: [{ path: "package/LICENSE", bytes: 10 }] };
  const receipt = { id: pkg.name + "@" + pkg.version, size: bytes.length,
    integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
    files: [{ path: "LICENSE", size: 10 }] };
  checkReceipt(pkg, bytes, receipt);
  for (const override of [
    { id: "other" }, { size: 0 }, { integrity: "" }, { files: [] },
    { files: [{ path: "LICENSE", size: 9 }] }, { files: [...receipt.files, ...receipt.files] }
  ]) assert.throws(() => checkReceipt(pkg, bytes, { ...receipt, ...override }), assert.AssertionError);
});
