// SPDX-License-Identifier: AGPL-3.0-or-later
import type { RangeReader } from "../geometry/progressive.mjs";
import { gzipDecoder, readerChunks } from "./byte-stream.mjs";

export interface GzipMember {
  /** Lengths of a complete, independently compressed gzip member including its trailer. */
  readonly compressedBytes: number;
  readonly decodedBytes: number;
}

export interface IndexedGzipOptions {
  readonly maxCompressedMemberBytes?: number;
  readonly maxDecodedMemberBytes?: number;
  readonly maxRangeBytes?: number;
  readonly chunkBytes?: number;
}

function positive(value: number) {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError("Expected a positive gzip index size");
  return value;
}

/** Adapt an immutable concatenation of gzip members to a decoded byte reader.
 * The host supplies a trusted size index bound to that exact source revision.
 * No decompressed page is cached here. The NIfTI series owns its page cache. */
export function createIndexedGzipReader(
  source: RangeReader<AbortSignal>,
  members: readonly GzipMember[],
  options: IndexedGzipOptions = {}
): RangeReader<AbortSignal> {
  const maxInput = positive(options.maxCompressedMemberBytes ?? 8 * 1024 ** 2);
  const maxOutput = positive(options.maxDecodedMemberBytes ?? 8 * 1024 ** 2);
  const maxRange = positive(options.maxRangeBytes ?? 8 * 1024 ** 2);
  const chunkBytes = positive(options.chunkBytes ?? 64 * 1024);
  if (!Array.isArray(members) || !members.length || members.length > 1_000_000) {
    throw new RangeError("Expected 1 to 1,000,000 gzip members");
  }
  const input = new Float64Array(members.length + 1);
  const output = new Float64Array(members.length + 1);
  for (let n = 0; n < members.length; n++) {
    const { compressedBytes, decodedBytes } = members[n];
    if (positive(compressedBytes) > maxInput || positive(decodedBytes) > maxOutput) {
      throw new RangeError("Gzip member exceeds input or output limit");
    }
    input[n + 1] = positive(input[n] + compressedBytes);
    output[n + 1] = positive(output[n] + decodedBytes);
  }
  if (input[members.length] !== source.size) throw new RangeError("Gzip index does not cover its snapshot");
  const size = output[output.length - 1];
  const decompress = gzipDecoder(chunkBytes);

  async function read(offset: number, length: number, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!Number.isSafeInteger(offset) || offset < 0 || positive(length) > maxRange || offset > size - length) {
      throw new RangeError("Invalid decoded gzip range");
    }
    let lo = 0,
      hi = output.length - 1;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (output[mid] <= offset) lo = mid;
      else hi = mid;
    }
    const bytes = new Uint8Array(length);
    const end = offset + length;
    for (let n = lo; output[n] < end; n++) {
      signal.throwIfAborted();
      const member: RangeReader<AbortSignal> = {
        size: input[n + 1] - input[n],
        read: (at, count, stop) => source.read(input[n] + at, count, stop)
      };
      const encoded = readerChunks(member, chunkBytes, signal);
      let position = output[n];
      // Drain through EOF including on a partial read. A corrupt trailer
      // invalidates even a requested prefix of this member.
      for await (const chunk of decompress(encoded, signal)) {
        signal.throwIfAborted();
        if (chunk.length > output[n + 1] - position) throw new RangeError("Oversized gzip member");
        const start = Math.max(position, offset);
        const stop = Math.min(position + chunk.length, end);
        if (stop > start) bytes.set(chunk.subarray(start - position, stop - position), start - offset);
        position += chunk.length;
      }
      if (position !== output[n + 1]) throw new RangeError("Short gzip member");
    }
    signal.throwIfAborted();
    return bytes;
  }
  return Object.freeze({ size, read });
}
