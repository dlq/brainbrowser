// SPDX-License-Identifier: AGPL-3.0-or-later
import { hostTurns } from "../geometry/host-turn.mjs";
import type { RangeReader } from "../geometry/progressive.mjs";

export async function* readerChunks(reader: RangeReader<AbortSignal>, chunkBytes: number, signal: AbortSignal) {
  const { size } = reader;
  for (let offset = 0; offset < size; offset += chunkBytes) {
    signal.throwIfAborted();
    const length = Math.min(chunkBytes, size - offset);
    // Allow the generator to release its reader even if the host keeps a
    // stalled range promise alive. That promise must not retain the abort
    // reason either, so settle with an empty result and check the signal below.
    let stop!: () => void;
    let bytes: Uint8Array | void;
    try {
      bytes = await new Promise<Uint8Array | void>((resolve, reject) => {
        stop = () => resolve();
        signal.addEventListener("abort", stop);
        Promise.resolve(reader.read(offset, length, signal)).then(resolve, reject);
      });
    } finally {
      signal.removeEventListener("abort", stop);
    }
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
    const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        const { value, done } = await iterator.next();
        if (done) controller.close();
        else controller.enqueue(value.buffer instanceof ArrayBuffer ? value as Uint8Array<ArrayBuffer> : value.slice());
      },
      async cancel() { await iterator.return?.(); }
    }, { highWaterMark: 0 });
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
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  };
}
