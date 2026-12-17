// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

// npm currently emits short USTAR paths and regular files. Fail closed on
// other tar types, PAX extensions, duplicates, invalid checksums and tails.
export function inspectArchive(path, compressed, expected, maxBytes) {
  const { buffer: tar, engine } = gunzipSync(compressed, { maxOutputLength: maxBytes, info: true });
  assert.equal(engine.bytesWritten, compressed.length, "Unexpected data after gzip payload in " + path);
  const block = 512;
  const names = new Set();
  const members = [];
  let offset = 0;
  while (offset < tar.length && tar[offset]) {
    const header = tar.subarray(offset, offset + block);
    const octal = (start, size) => {
      const field = header.toString("latin1", start, start + size).replace(/[\0 ]+$/, "").trimStart();
      assert(/^[0-7]+$/.test(field), "Invalid tar number in " + path);
      return Number.parseInt(field, 8);
    };
    const checksum = header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0);
    assert.equal(checksum, octal(148, 8), "Invalid tar checksum in " + path);
    assert.equal(header.toString("latin1", 257, 263), "ustar\0");
    assert.equal(octal(100, 8), 0o644, "Unexpected package file permissions");
    assert(header[156] === 48 && !header.subarray(345, 500).some(Boolean), "Expected short regular files");
    const name = header.toString("latin1", 0, 100).replace(/\0+$/, "");
    assert(expected.has(name) && !names.has(name), "Unexpected or duplicate member in " + path);
    names.add(name);
    const size = octal(124, 12);
    offset += block;
    const data = tar.subarray(offset, offset + size);
    const next = offset + Math.ceil(size / block) * block;
    assert(data.length === size && !tar.subarray(offset + size, next).some(Boolean), "Invalid tar payload");
    const hash = createHash("sha256").update(data).digest("hex");
    assert.equal(hash, expected.get(name), "Stale or modified " + path + " member " + name);
    members.push({ path: name, bytes: size, sha256: hash });
    offset = next;
  }
  assert.equal(names.size, expected.size, "Missing package files in " + path);
  assert(tar.length % block === 0 && tar.length - offset >= 2 * block &&
    !tar.subarray(offset).some(Boolean), "Invalid end of tar in " + path);
  return members.sort((a, b) => a.path < b.path ? -1 : 1);
}
