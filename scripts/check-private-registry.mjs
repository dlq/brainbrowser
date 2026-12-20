// SPDX-License-Identifier: AGPL-3.0-or-later
// A read-only npm fixture. Only this process can move the synthetic next tag.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { committedInventory, packBeta, privateTools } from "./check-private-release.mjs";

const name = "@brainbrowser/viewer";
const json = file => JSON.parse(readFileSync(file, "utf8"));
const execute = promisify(execFile);

export function registryRoute({ method, headers, socket, url }, host, archives) {
  if (socket.remoteAddress !== "127.0.0.1" || headers.host !== host ||
      headers.authorization || headers["proxy-authorization"]) return 403;
  if (method !== "GET") return 405;
  if (url === "/@brainbrowser%2fviewer" || url === "/@brainbrowser%2Fviewer") return "metadata";
  return archives.has(url) ? "archive" : 404;
}

async function rehearse(scratch, viewer) {
  const { env, flags, offline, checkConsumer } = privateTools(scratch);
  const preview = json(new URL("../src/viewer/package.json", import.meta.url));
  const archives = new Map();
  const versions = {};
  const tags = {};
  const requests = [];
  const server = createServer((req, res) => {
    const route = registryRoute(req, host, archives);
    requests.push(route);
    res.setHeader("Cache-Control", "no-store");
    if (route === "metadata") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ name, versions, "dist-tags": tags }));
    } else if (route === "archive") {
      res.setHeader("Content-Type", "application/octet-stream");
      res.end(archives.get(req.url));
    } else res.writeHead(route).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "127.0.0.1:" + server.address().port;
  const registry = "http://" + host + "/";

  function stage(number) {
    const { manifest, file, bytes } = packBeta(scratch, viewer, preview, offline, number);
    const path = name + "/-/" + file;
    const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
    archives.set("/" + path, bytes);
    versions[manifest.version] = { ...manifest, dist: { tarball: registry + path, integrity } };
    return manifest;
  }
  const folder = () => mkdtempSync(join(scratch, "app-"));
  function emptyApp() {
    const dir = folder();
    writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
    return dir;
  }
  const npm = (cwd, ...args) => execute(process.execPath, [
    process.env.npm_execpath, ...args, ...flags, "--registry=" + registry,
    "--fetch-retries=0", "--cache", mkdtempSync(join(scratch, "cache-"))
  ], { cwd, env, timeout: 45000 });

  async function install(cwd, manifest, selector) {
    const previous = requests.length;
    if (selector) await npm(cwd, "install", "--save-exact", name + "@" + selector);
    else await npm(cwd, "ci");
    const reads = requests.slice(previous);
    if (selector) assert(reads.includes("metadata"));
    assert(reads.includes("archive"));
    const { version } = manifest;
    const { dist } = versions[version];
    const lock = json(join(cwd, "package-lock.json")).packages;
    assert.deepEqual(Object.keys(lock).sort(), ["", "node_modules/" + name]);
    assert.deepEqual(json(join(cwd, "package.json")).dependencies, { [name]: version });
    assert.deepEqual(lock[""].dependencies, { [name]: version });
    const entry = lock["node_modules/" + name];
    assert.equal(entry.version, version);
    assert.equal(entry.resolved, dist.tarball);
    assert.equal(entry.integrity, dist.integrity);
    checkConsumer(cwd, manifest);
  }

  try {
    const first = stage(1);
    const app = emptyApp();
    tags.next = first.version;
    await install(app, first, "next");

    // With no earlier target, withdrawal must leave the beta inaccessible by tag.
    delete tags.next;
    const fresh = emptyApp();
    await assert.rejects(npm(fresh, "install", name + "@next"), { stderr: /ETARGET/ });
    await install(fresh, first, first.version);

    const restored = folder();
    const files = ["package.json", "package-lock.json"];
    for (const file of files) copyFileSync(join(app, file), join(restored, file));
    const second = stage(2);
    tags.next = second.version;
    await install(app, second, "next");
    // A clean, relocated install must still resolve the saved version.
    await install(restored, first);

    tags.next = first.version;
    await install(app, first, "next");
    for (const file of files) assert.deepEqual(json(join(app, file)), json(join(restored, file)));

    // An incorrect lock integrity must stop a reinstall even for a known version.
    const path = join(restored, "package-lock.json");
    const lock = json(path);
    lock.packages["node_modules/" + name].integrity = versions[second.version].dist.integrity;
    writeFileSync(path, JSON.stringify(lock));
    await assert.rejects(npm(restored, "ci"), { stderr: /EINTEGRITY/ });
    assert(requests.every(route => typeof route === "string"), "Unexpected registry request");
    console.log("Read-only loopback registry passed next upgrade, rollback, withdrawal, exact install and lock integrity");
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2, "The private registry accepts no arguments");
  assert(process.env.npm_execpath, "Run npm run test:registry");
  const inventory = committedInventory();
  const scratch = mkdtempSync(join(tmpdir(), "brainbrowser-registry-"));
  try {
    await rehearse(scratch, inventory.packages.find(pkg => pkg.name === name));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
