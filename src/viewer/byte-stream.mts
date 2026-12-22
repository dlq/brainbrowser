// SPDX-License-Identifier: AGPL-3.0-or-later
import { waitForInput, ignoreCleanup } from "../geometry/input-wait.mjs";
import { hostTurns } from "../geometry/viewer.mjs";
import type { RangeReader } from "../geometry/progressive.mjs";

export async function* readerChunks(reader: RangeReader<AbortSignal>, chunkBytes: number, signal: AbortSignal) {
  const { size } = reader;
  for (let offset = 0; offset < size; offset += chunkBytes) {
    const length = Math.min(chunkBytes, size - offset);
    const bytes = await waitForInput(signal, () => reader.read(offset, length, signal));
    signal.throwIfAborted();
    if (!(bytes instanceof Uint8Array) || bytes.length !== length) throw new RangeError("Invalid input range");
    yield bytes;
  }
}

export function gzipDecoder(chunkBytes: number) {
  return async function* decode(input: AsyncIterable<Uint8Array>, signal: AbortSignal) {
    // A single native transform write can synchronously enqueue its entire
    // expansion. Bound writes independently of the transport request size.
    // A gzip decoder can also consume many blocks before emitting output.
    const turns = hostTurns();
    async function* blocks() {
      for await (const bytes of input) {
        for (let at = 0; at < bytes.length; at += 4096) {
          const pause = turns.check();
          if (pause) await pause;
          signal.throwIfAborted();
          yield bytes.subarray(at, at + 4096);
        }
      }
    }
    const iterator = blocks();
    const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>(
      {
        async pull(controller) {
          const { value, done } = await iterator.next();
          if (done) controller.close();
          else
            controller.enqueue(
              value.buffer instanceof ArrayBuffer ? (value as Uint8Array<ArrayBuffer>) : value.slice()
            );
        },
        async cancel() {
          await iterator.return?.();
        }
      },
      { highWaterMark: 0 }
    );
    const reader = compressed.pipeThrough(new DecompressionStream("gzip"), { signal }).getReader();
    signal.addEventListener("abort", turns.cancel);
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        for (let i = 0; i < value.length; i += chunkBytes) yield value.subarray(i, i + chunkBytes);
      }
    } finally {
      signal.removeEventListener("abort", turns.cancel);
      turns.cancel();
      void reader.cancel().catch(ignoreCleanup);
      reader.releaseLock();
    }
  };
}
