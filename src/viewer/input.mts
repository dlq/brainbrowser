// SPDX-License-Identifier: AGPL-3.0-or-later
import { decodeNifti } from "../geometry/nifti-codec.mjs";
import type { NiftiGeometry } from "../geometry/nifti-volume.mjs";
import { loadProgressiveNifti, openNiftiSeries,
  type NiftiSeries, type ProgressiveHeader, type ProgressiveOptions, type RangeReader } from "../geometry/progressive.mjs";
import { loadGzipNifti } from "../geometry/stream.mjs";

export type ImageSource = NiftiGeometry | Uint8Array | Blob | RangeReader<AbortSignal>;
export interface LoadOptions {
  readonly signal?: AbortSignal;
  readonly mode?: "sequential" | "paged";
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

async function* compressedChunks(reader: RangeReader<AbortSignal>, chunkBytes: number, signal: AbortSignal) {
  for (let offset = 0; offset < reader.size; offset += chunkBytes) {
    yield await reader.read(offset, Math.min(chunkBytes, reader.size - offset), signal);
  }
}

function gzipDecoder(chunkBytes: number) {
  return async function* decode(input: AsyncIterable<Uint8Array>, signal: AbortSignal) {
    const iterator = input[Symbol.asyncIterator]();
    const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        const { value, done } = await iterator.next();
        if (done) controller.close();
        else controller.enqueue(value.buffer instanceof ArrayBuffer ? value as Uint8Array<ArrayBuffer> : value.slice());
      },
      async cancel() { await iterator.return?.(); }
    });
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
    maxPreviewBytes = 16 * 1024 ** 2, maxCompressedBytes = maxBytes, preference } = options;
  if (mode !== "sequential" && mode !== "paged") throw new RangeError("Unknown loading mode");
  if (![maxBytes, chunkBytes, maxCompressedBytes].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new RangeError("Expected positive integer byte limits");
  }
  if ("sample" in source) return { image: source };
  const config: ProgressiveOptions<AbortSignal> = {
    maxBytes, chunkBytes, maxPreviewBytes, signal, preference, onPreview, onHeader, allowIndexOnly: true
  };
  if (source instanceof Uint8Array && mode === "sequential" && !(source[0] === 31 && source[1] === 139)) {
    if (source.length > maxBytes) throw new RangeError("Image exceeds memory budget");
    return { image: decodeNifti(source, preference) };
  }
  const local = source instanceof Uint8Array || source instanceof Blob;
  const reader = local ? fileReader(source) : source;
  if (local) {
    const [a, b] = await reader.read(0, 2, signal);
    signal.throwIfAborted();
    if (a === 31 && b === 139) {
      if (mode === "paged") throw new RangeError("Gzip input requires a sequential read");
      if (reader.size > maxCompressedBytes) throw new RangeError("Gzip input exceeds compressed limit");
      const image = await loadGzipNifti(compressedChunks(reader, chunkBytes, signal), {
        ...config, maxCompressedBytes, maxDecodedBytes: maxBytes, decompress: gzipDecoder(chunkBytes)
      });
      return { image };
    }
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
