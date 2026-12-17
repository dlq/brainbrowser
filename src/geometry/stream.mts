// SPDX-License-Identifier: AGPL-3.0-or-later
import { abortReason, loadSequentialNifti, type CancellationSignal, type ProgressiveOptions, type RangeReader } from "./progressive.mjs";

/** The subset of a fetch Response needed for checking a range before reading its body. */
export interface SnapshotResponse {
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  readonly body: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
      cancel(): Promise<void>;
      releaseLock(): void;
    };
  } | null;
}

export interface SnapshotOptions<S extends CancellationSignal = CancellationSignal> {
  readonly size: number;
  /** Strong HTTP entity tag, including its quotes. */
  readonly etag: string;
  request(headers: { Range: string; "If-Match": string }, signal: S): Promise<SnapshotResponse>;
}

/** Pin every random range to the same representation. The host owns the
 * URL, credentials, timeout and request implementation. */
export function createSnapshotReader<S extends CancellationSignal = CancellationSignal>(
  { size, etag, request }: SnapshotOptions<S>
): RangeReader<S> {
  if (!Number.isSafeInteger(size) || size < 1 || typeof etag !== "string" ||
      !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(etag)) {
    throw new RangeError("Expected a snapshot size and strong ETag");
  }
  async function read(offset: number, length: number, signal: S) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
        offset < 0 || length < 1 || offset > size - length) throw new RangeError("Invalid snapshot range");
    if (signal.aborted) throw abortReason(signal);
    const span = offset + "-" + (offset + length - 1);
    const response = await request({ Range: "bytes=" + span, "If-Match": etag }, signal);
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Missing snapshot response body");
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel);
    try {
      if (signal.aborted) throw abortReason(signal);
      const { status, headers } = response;
      if (status !== 206 || headers.get("ETag") !== etag) {
        throw new Error("Unexpected status or changed snapshot revision");
      }
      const encoding = headers.get("Content-Encoding");
      const declared = headers.get("Content-Length");
      if (headers.get("Content-Range") !== "bytes " + span + "/" + size ||
          (declared !== null && declared !== String(length)) ||
          (encoding !== null && encoding.toLowerCase() !== "identity")) {
        throw new Error("Unexpected snapshot range or encoding");
      }
      const bytes = new Uint8Array(length);
      let cursor = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (signal.aborted) throw abortReason(signal);
        if (done) break;
        if (!(value instanceof Uint8Array) || !value.length || value.length > length - cursor) {
          throw new RangeError("Invalid or oversized snapshot chunk");
        }
        bytes.set(value, cursor);
        cursor += value.length;
      }
      if (cursor !== length) throw new RangeError("Truncated snapshot range");
      return bytes;
    } catch (error) {
      cancel();
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel);
      reader.releaseLock();
    }
  }
  return Object.freeze({ size, read });
}

export interface GzipOptions<S extends CancellationSignal = CancellationSignal> extends ProgressiveOptions<S> {
  readonly maxCompressedBytes: number;
  readonly maxDecodedBytes: number;
  /** Strict streaming gzip decoder. Verify the trailer before EOF. */
  decompress(input: AsyncIterable<Uint8Array>, signal: S): AsyncIterable<Uint8Array>;
}

/** Read a single .nii.gz forward, even when its decoded size is unknown.
 * Do not publish a completed image until the decoder confirms clean EOF. */
export async function loadGzipNifti<S extends CancellationSignal>(
  source: AsyncIterable<Uint8Array>, options: GzipOptions<S>
) {
  const { signal, maxBytes, chunkBytes, maxCompressedBytes, maxDecodedBytes } = options;
  if (![maxBytes, chunkBytes, maxCompressedBytes, maxDecodedBytes].every(Number.isSafeInteger) ||
      chunkBytes < 1 || maxBytes <= chunkBytes || maxCompressedBytes < 1 || maxDecodedBytes < 352) {
    throw new RangeError("Invalid gzip input, output or memory limit");
  }
  if (signal.aborted) throw abortReason(signal);
  let inputEnded = false, closed = false;
  const input = source[Symbol.asyncIterator]();
  async function* boundedInput() {
    let remaining = maxCompressedBytes;
    while (!closed) {
      const { value, done } = await input.next();
      if (closed || signal.aborted) return;
      if (done) {
        inputEnded = true;
        return;
      }
      if (!(value instanceof Uint8Array) || !value.length || value.length > remaining) {
        throw new RangeError("Invalid or excessive compressed gzip input");
      }
      remaining -= value.length;
      yield value;
    }
  }

  let output: AsyncIterator<Uint8Array> | undefined;
  let pending: Uint8Array | undefined;
  let received = 0;
  async function read(offset: number, length: number) {
    if (offset !== received || length > maxDecodedBytes - offset) throw new RangeError("Invalid gzip range");
    const bytes = new Uint8Array(length);
    for (let n = 0; n < length;) {
      if (closed || signal.aborted) throw abortReason(signal);
      if (!pending) {
        const { done, value } = await output!.next();
        if (done) throw new RangeError("Truncated gzip image");
        if (!(value instanceof Uint8Array) || !value.length || value.length > chunkBytes ||
            value.length > maxDecodedBytes - received) {
          throw new RangeError("Invalid or excessive decoded gzip chunk");
        }
        pending = value;
      }
      const take = Math.min(length - n, pending.length);
      bytes.set(pending.subarray(0, take), n);
      pending = take === pending.length ? undefined : pending.subarray(take);
      received += take;
      n += take;
    }
    return bytes;
  }
  async function finish() {
    if (pending || !(await output!.next()).done) throw new RangeError("Trailing gzip image data");
    if (!inputEnded) throw new Error("Gzip decoder stopped before input EOF");
  }
  try {
    output = options.decompress(boundedInput(), signal)[Symbol.asyncIterator]();
    // Allow one decoder output chunk alongside the sequential reader's staging range.
    return await loadSequentialNifti({ size: maxDecodedBytes, read },
      { ...options, maxBytes: maxBytes - chunkBytes }, finish);
  } finally {
    closed = true;
    // An uncooperative host may still have a pending next(). Never block
    // cancellation waiting for it to acknowledge iterator cleanup.
    void output?.return?.().catch(() => {});
    void input.return?.().catch(() => {});
  }
}
