// SPDX-License-Identifier: AGPL-3.0-or-later
import { decodeNifti } from "../geometry/nifti-codec.mjs";
import type { NiftiGeometry } from "../geometry/nifti-volume.mjs";
import { loadProgressiveNifti, openNiftiSeries,
  type NiftiSeries, type ProgressiveHeader, type ProgressiveOptions, type RangeReader } from "../geometry/progressive.mjs";
import { loadGzipNifti, loadNiftiStream } from "../geometry/stream.mjs";

export type ImageSource = NiftiGeometry | Uint8Array | Blob | RangeReader<AbortSignal> | ReadableStream<Uint8Array>;
export interface LoadOptions {
  readonly signal?: AbortSignal;
  readonly mode?: "sequential" | "paged";
  /** Encoding of the bytes delivered to the viewer, after HTTP content decoding. */
  readonly compression?: "none" | "gzip";
  readonly maxBytes?: number;
  readonly chunkBytes?: number;
  readonly maxPreviewBytes?: number;
  readonly maxCompressedBytes?: number;
  readonly preference?: "auto" | "sform" | "qform";
}
export interface LoadedImage {
  image: NiftiGeometry;
  owned?: NiftiSeries<AbortSignal>;
}

function fileReader(file: Blob | Uint8Array): RangeReader<AbortSignal> {
  if (file instanceof Uint8Array) return {
    size: file.length,
    async read(offset, length, signal) {
      signal.throwIfAborted();
      return file.subarray(offset, offset + length);
    }
  };
  return {
    size: file.size,
    async read(offset, length, signal) {
      signal.throwIfAborted();
      const bytes = await file.slice(offset, offset + length).arrayBuffer();
      signal.throwIfAborted();
      return new Uint8Array(bytes);
    }
  };
}

export async function* compressedChunks(reader: RangeReader<AbortSignal>, chunkBytes: number, signal: AbortSignal) {
  const { size } = reader;
  for (let offset = 0; offset < size; offset += chunkBytes) {
    signal.throwIfAborted();
    const length = Math.min(chunkBytes, size - offset);
    const bytes = await reader.read(offset, length, signal);
    signal.throwIfAborted();
    if (!(bytes instanceof Uint8Array) || bytes.length !== length) throw new RangeError("Invalid gzip range");
    yield bytes;
  }
}

/** A fetch body may have no Content-Length or yield arbitrarily large chunks.
 * A cancelled pending read must release the stream even if no more bytes arrive. */
async function consumeBody(source: ReadableStream<Uint8Array>, gzip: boolean, config: ProgressiveOptions<AbortSignal>,
  maxCompressedBytes: number) {
  const { signal, chunkBytes, maxBytes } = config;
  const reader = source.getReader();
  let ended = false;
  async function* chunks() {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) { ended = true; return; }
      if (!(value instanceof Uint8Array) || !value.length) throw new RangeError("Expected a nonempty byte chunk");
      for (let start = 0; start < value.length; start += chunkBytes) yield value.subarray(start, start + chunkBytes);
    }
  }
  try {
    const limits = { ...config, maxDecodedBytes: maxBytes };
    return gzip
      ? await loadGzipNifti(chunks(), { ...limits, maxCompressedBytes, decompress: gzipDecoder(chunkBytes) })
      : await loadNiftiStream(chunks(), limits);
  } finally {
    if (!ended) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function gzipDecoder(chunkBytes: number) {
  return async function* decode(input: AsyncIterable<Uint8Array>, signal: AbortSignal) {
    // A single native transform write can synchronously enqueue its entire
    // expansion. Bound writes independently of the transport request size.
    async function* blocks() {
      for await (const bytes of input) {
        for (let at = 0; at < bytes.length; at += 4096) {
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
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        for (let i = 0; i < value.length; i += chunkBytes) yield value.subarray(i, i + chunkBytes);
      }
    } finally {
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  };
}

/** Decoded inputs are borrowed. The viewer owns only the series it opens. */
export async function readImage(source: ImageSource, options: LoadOptions,
  signal: AbortSignal, onPreview: (image: NiftiGeometry) => void,
  onHeader: (header: ProgressiveHeader) => void): Promise<LoadedImage> {
  signal.throwIfAborted();
  const { mode = "sequential", maxBytes = 256 * 1024 ** 2, chunkBytes = 256 * 1024,
    maxPreviewBytes = 16 * 1024 ** 2, maxCompressedBytes = maxBytes, compression, preference } = options;
  if (mode !== "sequential" && mode !== "paged") throw new RangeError("Unknown loading mode");
  if (compression !== undefined && compression !== "gzip" && compression !== "none") {
    throw new RangeError("Unknown input compression");
  }
  if (![maxBytes, chunkBytes, maxCompressedBytes].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new RangeError("Expected positive integer byte limits");
  }
  if ("sample" in source) {
    if (compression === "gzip") throw new RangeError("Already decoded image");
    return { image: source };
  }
  const config: ProgressiveOptions<AbortSignal> = {
    maxBytes, chunkBytes, maxPreviewBytes, signal, preference, onPreview, onHeader, allowIndexOnly: true
  };
  if ("getReader" in source) {
    if (mode === "paged") throw new RangeError("Response body requires a sequential read");
    return { image: await consumeBody(source, compression === "gzip", config, maxCompressedBytes) };
  }
  const local = source instanceof Uint8Array || source instanceof Blob;
  const reader = local ? fileReader(source) : source;
  let gzip = compression === "gzip";
  if (local && compression === undefined) {
    const [a, b] = source instanceof Uint8Array ? source : await reader.read(0, 2, signal);
    signal.throwIfAborted();
    gzip = a === 31 && b === 139;
  }
  if (gzip) {
    if (mode === "paged") throw new RangeError("Gzip input requires a sequential read");
    if (!Number.isSafeInteger(reader.size) || reader.size < 1 || reader.size > maxCompressedBytes) {
      throw new RangeError("Gzip input exceeds compressed limit or has invalid size");
    }
    const image = await loadGzipNifti(compressedChunks(reader, chunkBytes, signal), {
      ...config, maxCompressedBytes, maxDecodedBytes: maxBytes, decompress: gzipDecoder(chunkBytes)
    });
    return { image };
  }
  if (source instanceof Uint8Array && mode === "sequential") {
    if (source.length > maxBytes) throw new RangeError("Image exceeds memory budget");
    return { image: decodeNifti(source, preference) };
  }
  if (mode === "sequential") return { image: await loadProgressiveNifti(reader, config) };
  const owned = await openNiftiSeries(reader, config);
  try {
    await owned.loadFrame(0);
    return { image: owned, owned };
  } catch (error) {
    owned.dispose();
    throw error;
  }
}
