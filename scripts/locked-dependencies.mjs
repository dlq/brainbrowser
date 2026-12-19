// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";

// TypeScript resolves one native compiler by OS and CPU. npm may omit
// other platforms from node_modules, but the lock must retain each one.
function checkCompilers(packages) {
  const compiler = packages["node_modules/typescript"];
  const binaries = Object.entries(compiler.optionalDependencies ?? {});
  assert(binaries.length, "Missing TypeScript platform dependencies");
  for (const [name, version] of binaries) {
    const platform = /^@typescript\/typescript-(\w+)-(\w+)$/.exec(name);
    assert(platform, "Unexpected TypeScript dependency " + name);
    const binary = packages["node_modules/" + name];
    assert.equal(version, compiler.version, "Unexpected compiler version for " + name);
    assert.equal(binary?.version, version, "Missing or mismatched compiler " + name);
    assert.equal(binary.optional, true, "Expected optional compiler " + name);
    assert.deepEqual(binary.os, [platform[1]], "Unexpected OS for " + name);
    assert.deepEqual(binary.cpu, [platform[2]], "Unexpected CPU for " + name);
  }
}

// Report each installation path separately, including optional binaries
// for platforms other than the one performing the check.
export function lockedDependencies(lockfile, lock, manifest, verifyNotice) {
  const { packages } = lock;
  assert.equal(lock.lockfileVersion, 3);
  assert.deepEqual(packages[""].devDependencies, manifest.devDependencies);
  const direct = new Set();
  for (const [name, version] of Object.entries(manifest.devDependencies)) {
    const path = "node_modules/" + name;
    assert.equal(packages[path]?.version, version, "Expected pinned " + name);
    direct.add(path);
  }
  if (manifest.devDependencies.typescript) checkCompilers(packages);
  return Object.keys(packages).filter(Boolean).sort().map(path => {
    const { version, integrity, resolved, license, dev, optional } = packages[path];
    const name = path.split("node_modules/").at(-1);
    const file = name.split("/").at(-1);
    assert.match(name, /^(?:@[\w.-]+\/)?[\w.-]+$/);
    assert.equal(resolved, `https://registry.npmjs.org/${name}/-/${file}-${version}.tgz`);
    assert.match(integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
    assert.equal(dev, true, "Review runtime dependency " + name);
    let role = "test";
    if (lockfile === "package-lock.json") {
      if (direct.has(path) && ["sax", "pako"].includes(name)) role = "classic";
      else if (direct.has(path) && ["jquery", "jquery-ui"].includes(name)) role = "demo";
      else role = "build";
    } else if (lockfile === "src/geometry/package-lock.json" || name === "typescript" ||
               name.startsWith("@typescript/")) role = "build";

    const entry = { lockfile, path, name, version, direct: direct.has(path), optional: !!optional,
      role, resolved, integrity, license };
    if (typeof license === "string" && license.trim()) return entry;

    // The pinned Daikon dependency omits the field. Record separately
    // observed evidence without inventing metadata for its publisher.
    assert(lockfile === "test/package-lock.json" && path === "node_modules/xss" &&
      version === "0.0.9" && packages["node_modules/daikon"]?.dependencies?.xss === version,
      "Missing license metadata for " + path);
    const notice = { path: "test/node_modules/xss/MIT-License",
      sha256: "7141adf5a43468ed56c2ca15b2cd06e625ad3058ef4abe98ab6f59493ed2d054" };
    if (verifyNotice) assert.equal(verifyNotice(notice.path), notice.sha256, "Unexpected xss notice");
    return { ...entry, license: null, notice };
  });
}
