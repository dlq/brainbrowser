// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buffer } from "node:stream/consumers";
import { promisify } from "node:util";
import converter from "../scripts/minc2volume-viewer.js";

const script = resolve(import.meta.dirname, "../scripts/minc2volume-viewer");
const converters = [[process.execPath, ".js"], ["python3", ".py"]];
const name = "scan 'A' & B.mnc";

function tools(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "brainbrowser minc-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const source = join(cwd, name);
  writeFileSync(source, "");
  writeFileSync(join(cwd, "mincinfo"), `#!/bin/sh
[ "$3" = "$SOURCE" ] || exit 9
if [ "$1" = -vardims ]; then
  [ "$2" = image ] || exit 9
  if [ "$MODE" = static ]; then echo 'zspace  xspace yspace'; else echo 'time zspace xspace yspace'; fi
  exit 0
fi
if [ "$1" = -varatts ]; then
  [ "$2" != time ] || exit 9
  if [ "$MODE" = static ]; then echo 'start step'; else echo 'start step direction_cosines'; fi
  exit 0
fi
case "$2" in
  time:direction_cosines) exit 9 ;;
  xspace:direction_cosines) [ "$MODE" = badcosines ] && exit 1; echo '1 0 0' ;;
  yspace:direction_cosines) echo '0 1 0' ;;
  zspace:direction_cosines) echo '0 0 1' ;;
  time:start) echo 5 ;;
  time:step) if [ "$MODE" = badaxis ]; then echo NaN; else echo 2.5; fi ;;
  *:start) echo 0 ;;
  *:step) [ "$MODE" = badheader ] && exit 7; echo -1 ;;
  xspace|time) echo 2 ;;
  yspace|zspace) echo 1 ;;
  *) exit 9 ;;
esac
`, { mode: 0o755 });
  writeFileSync(join(cwd, "minctoraw"), `#!/bin/sh
[ "$4" = "$SOURCE" ] && [ "$3" = -normalize ] || exit 9
case "$1 $2" in
  '-short -signed') printf '12345678' ;;
  '-byte -unsigned') printf '\\000\\377' ;;
  *) exit 9 ;;
esac
if [ "$MODE" = badraw ]; then exit 8; fi
`, { mode: 0o755 });
  return { cwd, SOURCE: source, PATH: cwd + ":" + process.env.PATH };
}

for (const [runtime, ext] of converters) {
  test("MINC converter " + ext + " handles paths, frames and tool failures", { skip: process.platform === "win32" }, t => {
    const { cwd, ...env } = tools(t);
    const run = (MODE, ...args) => {
      const result = spawnSync(runtime, [script + ext, name, ...args], { cwd, env: { ...process.env, ...env, MODE } });
      assert.ifError(result.error);
      if (MODE.startsWith("bad")) assert.ok(result.status > 0, result.stderr.toString());
      else assert.equal(result.status, 0, result.stderr.toString());
    };
    const header = () => JSON.parse(readFileSync(env.SOURCE + ".header"));
    const raw = () => readFileSync(env.SOURCE + ".raw");
    run("dynamic", "-T", "int16");
    assert.deepEqual(header().order, ["time", "zspace", "xspace", "yspace"]);
    assert.equal(header().datatype, "int16");
    assert.deepEqual(header().time, { start: 5, step: 2.5, space_length: 2 });
    assert.deepEqual(header().xspace.direction_cosines, [1, 0, 0]);
    assert.equal(raw().toString(), "12345678");
    run("static");
    const previous = header();
    assert.equal(previous.datatype, "uint8");
    assert.deepEqual(previous.order, ["zspace", "xspace", "yspace"]);
    assert.equal(previous.time, undefined);
    assert.equal(previous.xspace.direction_cosines, undefined);
    for (const mode of ["badheader", "badaxis", "badcosines", "badraw", "badtype"]) {
      run(mode, "-T", mode === "badtype" ? "unknown" : "int16");
      assert.deepEqual(header(), previous);
      assert.deepEqual(raw(), Buffer.from([0, 255]));
    }
  });
}

test("MINC module retains callbacks and readable stream", { skip: process.platform === "win32" }, async t => {
  const { SOURCE, PATH } = tools(t);
  for (const [key, value] of Object.entries({ SOURCE, PATH, MODE: "static" })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  assert.equal((await promisify(converter.getHeader)(SOURCE)).datatype, "uint8");
  assert.equal((await promisify(converter.getHeaderWithType)(SOURCE, "int16")).datatype, "int16");
  assert.deepEqual(await buffer(converter.getRawDataStream(SOURCE)), Buffer.from([0, 255]));
  process.env.MODE = "badraw";
  await assert.rejects(buffer(converter.getRawDataStream(SOURCE)), /minctoraw/);
});

test("real MINC tools convert independent MINC 1 and 2 fixtures", t => {
  for (const command of ["mincinfo", "minctoraw"]) {
    const result = spawnSync(command, ["-version"]);
    if (result.error?.code === "ENOENT" && process.env.BB_REQUIRE_MINC_TOOLS !== "1") {
      return t.skip(command + " is unavailable");
    }
    assert.ifError(result.error);
  }
  for (const [runtime, ext] of converters) {
    const cwd = mkdtempSync(join(tmpdir(), "brainbrowser real minc-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    for (const fixture of ["float32", "signed32", "unsigned32", "global1", "records", "byte", "ushort", "uint"]) {
      const filename = fixture + ".mnc";
      const source = resolve(import.meta.dirname, "formats", filename);
      const dynamic = fixture === "records";
      const result = spawnSync(runtime, [script + ext, source, "-T", "float32"], { cwd });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr.toString());
      const header = JSON.parse(readFileSync(join(cwd, filename + ".header")));
      const axes = ["zspace", "yspace", "xspace"];
      assert.equal(header.datatype, "float32");
      assert.deepEqual(header.order, dynamic ? ["time", ...axes] : axes);
      if (dynamic) assert.deepEqual(header.time, { start: 0, step: 1.5, space_length: 2 });
      if (fixture === "float32") {
        // This fixture declares dimensions in XYZ order but stores the image in ZYX order.
        assert.deepEqual(axes.map(axis => header[axis].direction_cosines),
          [[0, 0, 1], [0, 1, 0], [1, 0, 0]]);
      }
      assert.deepEqual(axes.map(axis => {
        const { start, step, space_length } = header[axis];
        return [start, step, space_length];
      }), [[30, 4, 2], [-20, 3, 3], [11, -2, 4]]);
      const raw = readFileSync(join(cwd, filename + ".raw"));
      assert.equal(raw.length, (dynamic ? 48 : 24) * 4);
      const values = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
      values.forEach((actual, index) => {
        const ramp = index % 12 === 11 ? 15 : index % 12;
        const expected = (index % 24 < 12 ? ramp - 5 : 10 + 2 * ramp) + (index >= 24 ? 100 : 0);
        assert.ok(Math.abs(actual - expected) < 1e-5, `${runtime} ${filename} sample ${index}: ${actual} != ${expected}`);
      });
    }
  }
});
