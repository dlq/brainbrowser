// SPDX-License-Identifier: AGPL-3.0-or-later
// The live acquisition is opt-in. These tests exercise the same extension
// protocol against a synthetic transport, with no editor or network.
import assert from "node:assert/strict";
import test from "node:test";
import { createTransfer } from "./vscode/transfer.cjs";

const message = ({ snapshot, chunkBytes }, id = 1) =>
  ({ type: "read", snapshot, id, offset: (id - 1) * chunkBytes, length: chunkBytes });

test("the extension rejects overlapping reads and discards a delayed reply after cancellation", async t => {
  const live = createTransfer();
  t.after(() => live.close());
  const [first, second] = live.inputs;
  const started = Promise.withResolvers(), held = Promise.withResolvers();
  const signals = [];
  t.mock.method(globalThis, "fetch", async (url, { signal, credentials, redirect }) => {
    signals.push(signal);
    assert.equal(credentials, "omit");
    assert.equal(redirect, "error");
    assert.equal(new URL(url).protocol, "https:");
    const tag = signals.length;
    return { status: 200, headers: new Headers(), body: (async function*() {
      // Neither input chunk aligns with the outgoing block.
      yield new Uint8Array(3).fill(tag);
      yield new Uint8Array(first.chunkBytes - 3).fill(tag);
      started.resolve();
      await held.promise;
      yield new Uint8Array(first.chunkBytes).fill(tag);
    })() };
  });
  const replies = [];
  const send = reply => replies.push(reply);
  for (const request of [message(second), message(first, 2), { ...message(first), length: first.chunkBytes + 1 }]) {
    await assert.rejects(live.receive(request, send));
  }
  assert.equal(signals.length, 0);
  await live.receive(message(first), send);
  const delayed = live.receive(message(first, 2), send);
  await started.promise;
  await assert.rejects(live.receive(message(first, 2), send));
  await live.receive({ type: "cancel", snapshot: first.snapshot }, send);
  assert.ok(signals[0].aborted);
  await live.receive(message(second), send);
  await assert.rejects(live.receive(message(first, 2), send));
  held.resolve();
  await delayed;
  assert.equal(replies.length, 2);
  for (const [index, reply] of replies.entries()) {
    assert.equal(reply.snapshot, live.inputs[index].snapshot);
    assert.equal(reply.data.byteLength, first.chunkBytes);
    assert.ok(new Uint8Array(reply.data).every(byte => byte === index + 1));
  }
  assert.throws(() => live.report(), /Incomplete/);
  live.close();
  assert.ok(signals[1].aborted);
});

test("a truncated or changed compressed response never releases the final block", async t => {
  const live = createTransfer();
  t.after(() => live.close());
  const [first, second] = live.inputs;
  let count = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const bytes = ++count === 1 ? first.chunkBytes + 1 : second.size;
    return { status: 200, headers: new Headers(), body: (async function*() {
      const block = new Uint8Array(first.chunkBytes);
      for (let offset = 0; offset < bytes; offset += block.length) {
        yield block.subarray(0, Math.min(bytes - offset, block.length));
      }
    })() };
  });
  let delivered = 0;
  const send = reply => { delivered += reply.data.byteLength; };
  await live.receive(message(first), send);
  await assert.rejects(live.receive(message(first, 2), send), /mismatch/);
  assert.equal(delivered, first.chunkBytes);
  await live.receive({ type: "cancel", snapshot: first.snapshot }, send);
  delivered = 0;
  const n = Math.ceil(second.size / second.chunkBytes);
  for (let id = 1; id < n; id++) await live.receive(message(second, id), send);
  const final = { ...message(second, n), length: second.size - delivered };
  await assert.rejects(live.receive(final, send), /mismatch/);
  assert.equal(delivered, final.offset);
  assert.throws(() => live.report(), /Incomplete/);
});
