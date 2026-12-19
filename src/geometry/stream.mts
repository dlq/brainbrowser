// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  abortReason,
  loadSequentialNifti,
  type CancellationSignal,
  type ProgressiveOptions,
  type RangeReader
} from "./progressive.mjs";
import { hostTurns } from "./host-turn.mjs";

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
export function createSnapshotReader<S extends CancellationSignal = CancellationSignal>({
  size,
  etag,
  request
}: SnapshotOptions<S>): RangeReader<S> {
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    typeof etag !== "string" ||
    !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(etag)
  ) {
    throw new RangeError("Expected a snapshot size and strong ETag");
  }
  async function read(offset: number, length: number, signal: S) {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length < 1 ||
      offset > size - length
    )
      throw new RangeError("Invalid snapshot range");
    if (signal.aborted) throw abortReason(signal);
    const span = offset + "-" + (offset + length - 1);
    // A provider can abort and then throw before returning a promise.
    // Give the caller's cancellation the same precedence as for a rejection.
    const pending = new Promise<SnapshotResponse>(resolve => {
      resolve(request({ Range: "bytes=" + span, "If-Match": etag }, signal));
    });
    const response = await waitForHeaders(pending, signal);
    if (!response.body) throw new Error("Missing snapshot response body");
    const reader = openChunks(response.body);
    function close() {
      signal.removeEventListener("abort", close);
      reader.close();
    }
    signal.addEventListener("abort", close);
    try {
      if (signal.aborted) throw abortReason(signal);
      const { status, headers } = response;
      if (status !== 206 || headers.get("ETag") !== etag) {
        throw new Error("Unexpected status or changed snapshot revision");
      }
      const encoding = headers.get("Content-Encoding");
      const declared = headers.get("Content-Length");
      if (
        headers.get("Content-Range") !== "bytes " + span + "/" + size ||
        (declared !== null && declared !== String(length)) ||
        (encoding !== null && encoding.toLowerCase() !== "identity")
      ) {
        throw new Error("Unexpected snapshot range or encoding");
      }
      const bytes = new Uint8Array(length);
      let cursor = 0;
      while (true) {
        const pause = reader.pause();
        if (pause) await pause;
        if (signal.aborted) throw abortReason(signal);
        const { done, value } = await reader.next();
        if (signal.aborted) throw abortReason(signal);
        if (done) break;
        checkChunk(value, length - cursor, "Invalid or oversized snapshot chunk");
        bytes.set(value, cursor);
        cursor += value.length;
      }
      if (cursor !== length) throw new RangeError("Truncated snapshot range");
      return bytes;
    } finally {
      close();
    }
  }
  return Object.freeze({ size, read });
}

// A stalled header request must not hold the reader and its host callback
// after abort. If a response arrives late it still owns a body to cancel.
async function waitForHeaders(pending: Promise<SnapshotResponse>, signal: CancellationSignal) {
  let stop!: () => void;
  try {
    return await new Promise<SnapshotResponse>((resolve, reject) => {
      stop = () => reject();
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop);
      pending.then(resolve, reject);
    });
  } catch (error) {
    if (!signal.aborted) throw error;
    void pending.then(closeLateResponse).catch(ignoreCleanup);
    throw abortReason(signal);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

function closeLateResponse(response: SnapshotResponse) {
  if (response.body) openChunks(response.body).close();
}

export interface StreamOptions<S extends CancellationSignal = CancellationSignal> extends ProgressiveOptions<S> {
  readonly maxDecodedBytes: number;
}

export interface GzipOptions<S extends CancellationSignal = CancellationSignal> extends StreamOptions<S> {
  readonly maxCompressedBytes: number;
  /** Strict streaming gzip decoder. Verify the trailer before EOF. */
  decompress(input: AsyncIterable<Uint8Array>, signal: S): AsyncIterable<Uint8Array>;
}

// A native stream's async iterator queues return() behind a pending next().
// Use the reader directly so abort can cancel that read and release the lock.
type ByteStream = NonNullable<SnapshotResponse["body"]>;
type Chunk = { done?: boolean; value?: Uint8Array };

function checkChunk(bytes: unknown, limit: number, error: string): asserts bytes is Uint8Array {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > limit) throw new RangeError(error);
}

function validBudget(maxBytes: number, chunkBytes: number, maxDecodedBytes: number) {
  return (
    [maxBytes, chunkBytes, maxDecodedBytes].every(Number.isSafeInteger) &&
    chunkBytes > 0 &&
    maxBytes > chunkBytes &&
    maxDecodedBytes >= 352
  );
}

// A pending cleanup promise must not retain the reader through a closure.
function ignoreCleanup() {}

function openChunks(source: ByteStream | AsyncIterable<Uint8Array>) {
  const turns = hostTurns();
  const chunks =
    "getReader" in source && typeof source.getReader === "function"
      ? { reader: source.getReader() }
      : { iterator: (source as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]() };
  let ended = false,
    closed = false;
  let endRead: (() => void) | undefined;
  async function release() {
    if (chunks.iterator) return chunks.iterator.return?.();
    try {
      if (!ended) void chunks.reader.cancel().catch(ignoreCleanup);
    } finally {
      chunks.reader.releaseLock();
    }
  }
  return {
    get closed() {
      return closed;
    },
    pause: turns.check,
    async next() {
      // Finishing our wait releases the caller's staging bytes even if the
      // provider retains its promise and ignores cancellation forever.
      try {
        const result = await new Promise<Chunk>((resolve, reject) => {
          endRead = () => resolve({ done: true });
          Promise.resolve(chunks.reader ? chunks.reader.read() : chunks.iterator.next()).then(resolve, reject);
        });
        ended = !!result.done;
        return result;
      } finally {
        endRead = undefined;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      turns.cancel();
      endRead?.();
      void release().catch(ignoreCleanup);
    }
  };
}

/** Read a single .nii.gz forward, even when its decoded size is unknown.
 * Do not publish a completed image until the decoder confirms clean EOF. */
export async function loadGzipNifti<S extends CancellationSignal>(
  source: AsyncIterable<Uint8Array>,
  options: GzipOptions<S>
) {
  const { signal, maxBytes, chunkBytes, maxCompressedBytes, maxDecodedBytes } = options;
  if (
    !validBudget(maxBytes, chunkBytes, maxDecodedBytes) ||
    !Number.isSafeInteger(maxCompressedBytes) ||
    maxCompressedBytes < 1
  ) {
    throw new RangeError("Invalid gzip input, output or memory limit");
  }
  if (signal.aborted) throw abortReason(signal);
  let inputEnded = false;
  const input = openChunks(source);
  async function* boundedInput() {
    let remaining = maxCompressedBytes;
    while (!input.closed) {
      const pause = input.pause();
      if (pause) await pause;
      if (input.closed || signal.aborted) return;
      const { value, done } = await input.next();
      if (input.closed || signal.aborted) return;
      if (done) {
        inputEnded = true;
        return;
      }
      checkChunk(value, remaining, "Invalid or excessive compressed gzip input");
      remaining -= value.length;
      yield value;
    }
  }

  try {
    const image = await loadNiftiStream(options.decompress(boundedInput(), signal), options);
    if (!inputEnded) throw new Error("Gzip decoder stopped before input EOF");
    return image;
  } finally {
    input.close();
  }
}

/** Consume a forward-only uncompressed stream of chunks up to chunkBytes
 * each. No Content-Length is required. Verify exact EOF after the payload. */
export async function loadNiftiStream<S extends CancellationSignal>(
  source: AsyncIterable<Uint8Array>,
  options: StreamOptions<S>
) {
  const { signal, maxBytes, chunkBytes, maxDecodedBytes } = options;
  if (!validBudget(maxBytes, chunkBytes, maxDecodedBytes)) {
    throw new RangeError("Invalid stream output or memory limit");
  }
  if (signal.aborted) throw abortReason(signal);
  const output = openChunks(source);
  let pending: Uint8Array | undefined;
  let received = 0;
  async function read(offset: number, length: number) {
    if (offset !== received || length > maxDecodedBytes - offset) throw new RangeError("Invalid stream range");
    const bytes = new Uint8Array(length);
    for (let n = 0; n < length; ) {
      if (output.closed || signal.aborted) throw abortReason(signal);
      if (!pending) {
        const pause = output.pause();
        if (pause) await pause;
        if (output.closed || signal.aborted) throw abortReason(signal);
        const { done, value } = await output.next();
        if (done) throw new RangeError("Truncated image stream");
        checkChunk(
          value,
          Math.min(chunkBytes, maxDecodedBytes - received),
          "Invalid or excessive decoded stream chunk"
        );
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
    if (pending || !(await output.next()).done) throw new RangeError("Trailing image data");
  }
  try {
    // Reserve one decoded chunk alongside the sequential reader's staging range.
    return await loadSequentialNifti(
      { size: maxDecodedBytes, read },
      { ...options, maxBytes: maxBytes - chunkBytes },
      finish
    );
  } finally {
    // An uncooperative host may still have a pending next(). Never block
    // cancellation waiting for it to acknowledge iterator cleanup.
    output.close();
  }
}
