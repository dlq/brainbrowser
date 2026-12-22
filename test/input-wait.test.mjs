// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { waitForInput } from "../build/geometry/input-wait.mjs";

test("host wait preserves ordinary success and failure and removes abort listeners", async () => {
  const { signal } = new AbortController();
  const result = {};
  const error = new Error("provider error");
  assert.strictEqual(await waitForInput(signal, () => result, assert.fail), result);
  for (const start of [() => { throw error; }, () => Promise.reject(error)]) {
    await assert.rejects(waitForInput(signal, start, assert.fail), cause => cause === error);
    assert.equal(getEventListeners(signal, "abort").length, 0);
  }
});

test("host wait never starts after abort and supports a DOM-independent cancellation signal", async () => {
  const controller = new AbortController();
  controller.abort(null);
  await assert.rejects(waitForInput(controller.signal, assert.fail), cause => cause === null);
  const listeners = new Set();
  const signal = {
    aborted: false,
    addEventListener(type, listener) { assert.equal(type, "abort"); listeners.add(listener); },
    removeEventListener(type, listener) { assert.equal(type, "abort"); listeners.delete(listener); }
  };
  const pending = Promise.withResolvers();
  const task = waitForInput(signal, () => pending.promise);
  signal.aborted = true;
  for (const listener of listeners) listener();
  await assert.rejects(task, { name: "AbortError", message: "NIfTI load cancelled" });
  assert.equal(listeners.size, 0);
});

test("cancellation after provider success but before delivery releases the value once", async () => {
  const controller = new AbortController();
  const value = {};
  const released = [];
  const task = waitForInput(controller.signal, () => value, resource => {
    released.push(resource);
    throw new Error("cleanup failed");
  });
  // Let the provider fulfil the internal race, but abort before delivery.
  queueMicrotask(() => controller.abort("superseded"));
  await assert.rejects(task, cause => cause === "superseded");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(released, [value]);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});

test("late rejection after reentrant cancellation stays handled", async () => {
  const controller = new AbortController();
  const pending = Promise.withResolvers();
  const task = waitForInput(controller.signal, () => {
    controller.abort("closed");
    return pending.promise;
  }, assert.fail);
  await assert.rejects(task, cause => cause === "closed");
  pending.reject(new Error("late error"));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});
