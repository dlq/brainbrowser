// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { inspectArchive } from "../scripts/archive-contents.mjs";

const path = "package/index.mjs";
const data = Buffer.alloc(513, 65);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const expected = new Map([[path, hash(data)]]);
const end = Buffer.alloc(1024);
const inspect = (...blocks) => inspectArchive("test.tgz", gzipSync(Buffer.concat(blocks)), expected, 8192);

// Make a short USTAR file entirely in memory. Change fields before checksumming
// so each rejection tests the intended condition.
function file(name = path, content = data, edit = () => {}) {
  const header = Buffer.alloc(512);
  header.write(name);
  header.write("0000644", 100);
  header.write(content.length.toString(8).padStart(11, "0"), 124);
  header.fill(32, 148, 156);
  header.write("0", 156);
  header.write("ustar\0" + "00", 257);
  edit(header);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return Buffer.concat([header, content, Buffer.alloc((512 - content.length % 512) % 512)]);
}

test("archive inventory sorts verified members and excludes block padding", () => {
  const license = Buffer.from("Notice");
  const members = new Map([...expected, ["package/LICENSE", hash(license)]]);
  const bytes = gzipSync(Buffer.concat([file(), file("package/LICENSE", license), end]));
  assert.deepEqual(inspectArchive("test.tgz", bytes, members, 8192), [
    { path: "package/LICENSE", bytes: license.length, sha256: hash(license) },
    { path, bytes: data.length, sha256: hash(data) },
  ]);
});

test("archive rejects missing, duplicate, unexpected and modified members", () => {
  assert.throws(() => inspect(end), /Missing package files/);
  assert.throws(() => inspect(file(), file(), end), /duplicate member/);
  assert.throws(() => inspect(file(), file("package/extra"), end), /Unexpected or duplicate/);
  assert.throws(() => inspect(file(path, Buffer.alloc(data.length)), end), /Stale or modified/);
});

test("archive rejects invalid headers, permissions, links, extensions and prefixes", () => {
  const corrupt = file();
  corrupt[0] ^= 1;
  assert.throws(() => inspect(corrupt, end), /Invalid tar checksum/);
  const edited = (field, offset) => inspect(file(path, data, h => h.write(field, offset)), end);
  assert.throws(() => edited("8", 124), /Invalid tar number/);
  assert.throws(() => edited("0000755", 100), /permissions/);
  for (const type of ["1", "2", "x"]) assert.throws(() => edited(type, 156), /short regular files/);
  assert.throws(() => edited("prefix", 345), /short regular files/);
});

test("archive rejects truncation, nonzero padding, trailing bytes and excessive expansion", () => {
  assert.throws(() => inspect(file().subarray(0, 1024)), /Invalid tar payload/);
  assert.throws(() => inspect(file().fill(1, 512 + data.length), end), /Invalid tar payload/);
  assert.throws(() => inspect(file(), end.subarray(512)), /Invalid end of tar/);
  assert.throws(() => inspect(file(), end, Buffer.alloc(512, 1)), /Invalid end of tar/);
  const gzip = gzipSync(Buffer.concat([file(), end]));
  const extra = Buffer.concat([gzip, Buffer.from([0, 1])]);
  assert.throws(() => inspectArchive("test.tgz", extra, expected, 8192), /after gzip payload/);
  assert.throws(() => inspectArchive("test.tgz", gzip, expected, 1024), { code: "ERR_BUFFER_TOO_LARGE" });
});
