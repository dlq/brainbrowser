// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { recordFields } from "../build/geometry/record.mjs";
import { normalizeVolumeDisplay } from "../build/viewer/state.mjs";

test("exact record fields reject additional own keys and inherited replacements without revealing them", () => {
  const fields = recordFields("finding");
  const valid = Object.assign(Object.create(null), { id: "private" });
  assert.strictEqual(fields(valid, ["id"]), valid);
  const hidden = Object.defineProperty({ id: "private" }, "hidden", { value: "private" });
  for (const value of [null, [], 1, {}, { id: "private", extra: 1 },
    { id: "private", [Symbol("private")]: 1 }, hidden,
    Object.assign(Object.create({ id: "private" }), { other: 1 })]) {
    assert.throws(() => fields(value, ["id"]), { name: "TypeError", message: "Invalid finding fields" });
  }
  const getter = Object.defineProperty({}, "id", { get() { assert.fail("read value during key validation"); } });
  assert.strictEqual(fields(getter, ["id"]), getter);
  const error = new Error("host trap failed");
  const proxy = new Proxy({}, { ownKeys() { throw error; } });
  assert.throws(() => fields(proxy, ["id"]), cause => cause === error);
});

test("viewer session field checks retain their diagnostic and exact nested keys", () => {
  const display = { camera: { yaw: 0, pitch: 0, zoom: 1 }, window: null, cutaway: null };
  assert.deepEqual(normalizeVolumeDisplay(display), display);
  for (const camera of [
    { ...display.camera, [Symbol("private")]: 1 },
    Object.defineProperty({ ...display.camera }, "hidden", { value: "private" }),
    Object.assign(Object.create({ zoom: 1 }), { yaw: 0, pitch: 0, other: 1 })
  ]) {
    assert.throws(() => normalizeVolumeDisplay({ ...display, camera }),
      { name: "TypeError", message: "Unexpected session fields" });
  }
});
