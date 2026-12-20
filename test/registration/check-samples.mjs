// SPDX-License-Identifier: AGPL-3.0-or-later
// Check the installed viewer's public sample() in both orders, including every frame.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import pins from "./sample-digests.json" with { type: "json" };

const root = resolve(import.meta.dirname, "../..");
const json = path => JSON.parse(readFileSync(path, "utf8"));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

function candidate(inventory) {
  assert.equal(inventory.schemaVersion, 1);
  assert.deepEqual(inventory.source.differingPaths, [], "Candidate inputs differ from the commit");
  assert.match(inventory.source.commit, /^[a-f0-9]{40}$/);
  const viewers = inventory.packages.filter(pkg => pkg.name === "@brainbrowser/viewer");
  assert.equal(viewers.length, 1, "Expected exactly one viewer in the inventory");
  const [pkg] = viewers;
  assert.equal(pkg.private, true);
  assert.match(pkg.version, /^0\.0\.0-dev\.\d+$/);
  assert.match(pkg.sha256, /^[a-f0-9]{64}$/);
  return pkg;
}

// Verify a retained report against a separately trusted inventory. No build or scans required.
export function verifySamples(report, inventory) {
  const { name, version, sha256 } = candidate(inventory);
  const requirements = readFileSync(join(import.meta.dirname, "requirements.txt"), "utf8");
  const pin = tool => requirements.match(new RegExp("^" + tool + "==([\\d.]+)$", "m"))[1];
  const { python } = report.tools;
  assert.match(python, /^3\.14\.\d+$/);
  assert.deepEqual(report, {
    schemaVersion: 1, status: "verified", commit: inventory.source.commit,
    viewer: { name, version, sha256 },
    tools: {
      python, nibabel: pin("nibabel"), numpy: pin("numpy"),
      node: "v" + readFileSync(join(root, ".nvmrc"), "utf8").trim(),
      npm: json(join(root, "package.json")).packageManager.slice("npm@".length)
    },
    samplesPerOrder: 91962338, images: pins
  });
  return report;
}

async function install(host, archive, pkg) {
  const bytes = readFileSync(archive);
  assert.equal(sha256(bytes), pkg.sha256, "Unexpected viewer archive");
  assert.equal(bytes.length, pkg.bytes);
  // Install only the bytes just checked, with no scripts, inherited npm config or network.
  writeFileSync(join(host, "viewer.tgz"), bytes);
  writeFileSync(join(host, "package.json"), '{"private":true,"type":"module"}');
  // npm run passes the CLI path on Windows, where npm.cmd requires a shell.
  const [command, ...prefix] = process.env.npm_execpath ? [process.execPath, process.env.npm_execpath] : ["npm"];
  const npm = (...args) => execFileSync(command, [...prefix, ...args], {
    cwd: host, encoding: "utf8", timeout: 45000,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      HOME: host, USERPROFILE: host, TMPDIR: host, TEMP: host, TMP: host,
      npm_config_cache: join(host, "cache"), npm_config_globalconfig: join(host, "global.npmrc")
    }
  });
  const version = npm("--version").trim();
  npm("install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "./viewer.tgz");
  const installed = "node_modules/" + pkg.name;
  const lock = json(join(host, "package-lock.json")).packages;
  assert.deepEqual(Object.keys(lock).sort(), ["", installed]);
  assert.equal(lock[installed].integrity, "sha512-" + createHash("sha512").update(bytes).digest("base64"));
  const manifest = json(join(host, installed, "package.json"));
  assert.equal(manifest.name, pkg.name);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.private, true);
  const entry = createRequire(join(host, "client.mjs")).resolve("@brainbrowser/viewer/geometry");
  assert.equal(entry, join(host, installed, "dist/geometry/index.mjs"));
  return { npm: version, geometry: await import(pathToFileURL(entry)) };
}

function check(image, name, space) {
  const label = name + " " + space;
  const [nx, ny, nz] = space === "storedVoxel" ? image.dimensions : image.rasDimensions;
  const ref = pins[name][space];
  const shape = [nx, ny, nz, image.frames];
  assert.deepEqual(shape, ref.shape, label + " shape");
  const hash = createHash("sha256");
  const slice = Buffer.alloc(nx * ny * 8);
  const point = { space, xyz: [0, 0, 0] };
  for (let t = 0; t < image.frames; t++) {
    for (let z = 0; z < nz; z++) {
      point.xyz[2] = z;
      for (let y = 0; y < ny; y++) {
        point.xyz[1] = y;
        for (let x = 0; x < nx; x++) {
          point.xyz[0] = x;
          const value = image.sample(point, t);
          if (!Number.isFinite(value)) throw Error(label + " missing or nonfinite sample at " + [x, y, z, t]);
          slice.writeDoubleLE(value === 0 ? 0 : value, (y * nx + x) * 8);
        }
      }
      hash.update(slice);
    }
  }
  const sha256 = hash.digest("hex");
  assert.equal(sha256, ref.sha256, label + " samples");
  return { shape, sha256 };
}

function sampleAll(scratch, { decodeMgh, decodeNifti }) {
  const images = {};
  let samplesPerOrder = 0;
  for (const name of Object.keys(pins)) {
    const mgz = name.endsWith(".mgz");
    const directory = name.endsWith(".nii") ? join(root, "examples/models") : join(scratch, mgz ? "cortex" : "atlas");
    const bytes = readFileSync(join(directory, name));
    const source = sha256(bytes);
    assert.equal(source, pins[name].source, name + " source");
    const raw = name.endsWith("gz") ? gunzipSync(bytes, { maxOutputLength: 64 * 1024 ** 2 }) : bytes;
    const image = mgz ? decodeMgh(raw) : decodeNifti(raw);
    images[name] = {
      source, storedVoxel: check(image, name, "storedVoxel"), rasVoxel: check(image, name, "rasVoxel")
    };
    samplesPerOrder += image.dimensions.reduce((n, d) => n * d, image.frames);
  }
  return { samplesPerOrder, images };
}

if (import.meta.main) {
  const [scratch, file, archive] = process.argv.slice(2);
  if (!file || process.argv.length > 5) throw Error("Usage: check-samples.mjs SCRATCH INVENTORY.json [VIEWER.tgz]");
  const inventory = json(file);
  const pkg = candidate(inventory);
  const reference = json(join(scratch, "samples.json"));
  assert.deepEqual(reference.images, pins, "NiBabel results differ from the eight pinned images");
  const host = realpathSync(mkdtempSync(join(tmpdir(), "brainbrowser-samples-")));
  try {
    const path = archive ?? join(root, "build/viewer/brainbrowser-viewer-" + pkg.version + ".tgz");
    const { npm, geometry } = await install(host, path, pkg);
    const { name, version, sha256 } = pkg;
    const report = verifySamples({
      schemaVersion: 1, status: "verified", commit: inventory.source.commit,
      viewer: { name, version, sha256 }, tools: { ...reference.tools, node: process.version, npm },
      ...sampleAll(scratch, geometry)
    }, inventory);
    console.log(JSON.stringify(report, null, 2));
  } finally {
    rmSync(host, { recursive: true, force: true });
  }
}
