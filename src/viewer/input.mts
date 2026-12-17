// SPDX-License-Identifier: AGPL-3.0-or-later
import { decodeNifti } from "../geometry/nifti-codec.mjs";
import { hostTurns } from "../geometry/host-turn.mjs";
import { decodeMgh, mghHeaderBytes, prepareMgh, type MghImage } from "../geometry/mgh.mjs";
import type { ScalarImage } from "../geometry/scalar-image.mjs";
import { loadProgressiveNifti, openNiftiSeries,
  type NiftiSeries, type ProgressiveHeader, type ProgressiveOptions, type RangeReader } from "../geometry/progressive.mjs";
import { loadGzipNifti, loadNiftiStream } from "../geometry/stream.mjs";

export type ImageSource = ScalarImage | Uint8Array | Blob | RangeReader<AbortSignal> | ReadableStream<Uint8Array>;
export interface LoadOptions {
  readonly signal?: AbortSignal;
  /** NIfTI by default. MGH and gzip-compressed MGZ are sequential only. */
  readonly format?: "nifti" | "mgh";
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
  image: ScalarImage;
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

async function* readerChunks(reader: RangeReader<AbortSignal>, chunkBytes: number, signal: AbortSignal) {
  const { size } = reader;
  for (let offset = 0; offset < size; offset += chunkBytes) {
    signal.throwIfAborted();
    const length = Math.min(chunkBytes, size - offset);
    const bytes = await reader.read(offset, length, signal);
    signal.throwIfAborted();
    if (!(bytes instanceof Uint8Array) || bytes.length !== length) throw new RangeError("Invalid input range");
    yield bytes;
  }
}
export { readerChunks as compressedChunks };

/** A fetch body may have no Content-Length or yield arbitrarily large chunks.
 * A cancelled pending read must release the stream even if no more bytes arrive. */
async function consumeBody(source: ReadableStream<Uint8Array>, gzip: boolean, config: ProgressiveOptions<AbortSignal>,
  maxCompressedBytes: number, mgh: boolean) {
  const { signal, chunkBytes, maxBytes } = config;
  const reader = source.getReader();
  let ended = false;
  async function* chunks() {
    let remaining = maxCompressedBytes;
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) { ended = true; return; }
      if (!(value instanceof Uint8Array) || !value.length) throw new RangeError("Expected a nonempty byte chunk");
      if (mgh && gzip && (remaining -= value.length) < 0) throw new RangeError("MGZ exceeds compressed limit");
      for (let start = 0; start < value.length; start += chunkBytes) yield value.subarray(start, start + chunkBytes);
    }
  }
  try {
    if (mgh) return await loadMgh(chunks(), gzip, config);
    const limits = { ...config, maxDecodedBytes: maxBytes };
    return gzip
      ? await loadGzipNifti(chunks(), { ...limits, maxCompressedBytes, decompress: gzipDecoder(chunkBytes) })
      : await loadNiftiStream(chunks(), limits);
  } finally {
    if (!ended) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** A host range can remain pending after abort. Release the loader's blocks
 * without waiting for the range or the decoder to acknowledge cancellation. */
async function nextChunk(input: AsyncIterator<Uint8Array>, signal: AbortSignal) {
  signal.throwIfAborted();
  let abort!: () => void;
  try {
    return await new Promise<IteratorResult<Uint8Array>>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort);
      input.next().then(resolve, reject);
    });
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

/** Retain only the raw voxels, one sample-aligned block at a time. Consume
 * any FreeSurfer footer and the gzip trailer before publishing the image. */
async function loadMgh(source: AsyncIterable<Uint8Array>, gzip: boolean, config: ProgressiveOptions<AbortSignal>) {
  const { signal, maxBytes, chunkBytes, onHeader } = config;
  const blockBytes = 256 * 1024;
  const blocks: DataView[] = [];
  if (mghHeaderBytes > maxBytes - chunkBytes) throw new RangeError("Insufficient MGH header and staging budget");
  const header = new Uint8Array(mghHeaderBytes);
  let parsed: ReturnType<typeof prepareMgh> | undefined;
  let received = 0;
  let target: Uint8Array = header;
  const input = (gzip ? gzipDecoder(chunkBytes)(source, signal) : source)[Symbol.asyncIterator]();
  // A host can fulfil every range immediately, and one large stream
  // chunk can produce many slices without yielding to the abort timer.
  const turns = hostTurns();
  signal.addEventListener("abort", turns.cancel);
  try {
    for (;;) {
      const pause = turns.check();
      if (pause) await pause;
      const { done, value: chunk } = await nextChunk(input, signal);
      signal.throwIfAborted();
      if (done) break;
      if (chunk.length > maxBytes - received) throw new RangeError("MGH exceeds decoded limit");
      for (let i = 0; i < chunk.length;) {
        if (!target.length && parsed) {
          const left = parsed.info.totalBytes - received - i;
          if (left <= 0) break;
          target = new Uint8Array(Math.min(blockBytes, left));
          blocks.push(new DataView(target.buffer));
        }
        const size = Math.min(chunk.length - i, target.length);
        target.set(chunk.subarray(i, i + size));
        target = target.subarray(size);
        i += size;
        if (!target.length && !parsed) {
          parsed = prepareMgh(header, blocks, blockBytes);
          if (parsed.info.totalBytes > maxBytes - chunkBytes) throw new RangeError("MGH exceeds memory budget");
          onHeader?.(parsed.info);
          signal.throwIfAborted();
        }
      }
      received += chunk.length;
    }
    if (!parsed || received < parsed.info.totalBytes) throw new RangeError("Truncated MGH input");
    return parsed.image;
  } finally {
    signal.removeEventListener("abort", turns.cancel);
    void input.return?.().catch(() => {});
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

type ReadOptions = Omit<LoadOptions, "mode" | "maxPreviewBytes">;

/** MGH and MGZ retain the reconstruction's surface-to-scanner RAS transform. */
export function readScalarImage(source: ImageSource, options: ReadOptions & { format: "mgh" }): Promise<MghImage>;
/** Decode a complete image for sampling or a registered slice overlay without
 * mounting a viewer. Only complete sequential inputs are returned. */
export function readScalarImage(source: ImageSource, options?: ReadOptions): Promise<ScalarImage>;
export async function readScalarImage(source: ImageSource, options: ReadOptions = {}): Promise<ScalarImage> {
  if ("mode" in options || "maxPreviewBytes" in options) {
    throw new RangeError("A standalone image requires full sequential decoding without preview options");
  }
  const signal = options.signal ?? new AbortController().signal;
  const { image } = await readImage(source, { ...options, maxPreviewBytes: 0 }, signal, () => {}, () => {});
  signal.throwIfAborted();
  return image;
}

/** Decoded inputs are borrowed. The viewer owns only the series it opens. */
export async function readImage(source: ImageSource, options: LoadOptions,
  signal: AbortSignal, onPreview: (image: ScalarImage) => void,
  onHeader: (header: ProgressiveHeader) => void): Promise<LoadedImage> {
  signal.throwIfAborted();
  const { format = "nifti", mode = "sequential", maxBytes = 256 * 1024 ** 2, chunkBytes = 256 * 1024,
    maxPreviewBytes = 16 * 1024 ** 2, maxCompressedBytes = maxBytes, compression, preference } = options;
  if (mode !== "sequential" && mode !== "paged") throw new RangeError("Unknown loading mode");
  if (format !== "nifti" && format !== "mgh") throw new RangeError("Unknown input format");
  const mgh = format === "mgh";
  if (mgh && (mode !== "sequential" || preference !== undefined ||
      (options.maxPreviewBytes !== undefined && options.maxPreviewBytes !== 0))) {
    throw new RangeError("MGH requires sequential loading without NIfTI transform or preview options");
  }
  if (compression !== undefined && compression !== "gzip" && compression !== "none") {
    throw new RangeError("Unknown input compression");
  }
  if (![maxBytes, chunkBytes, maxCompressedBytes].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw new RangeError("Expected positive integer byte limits");
  }
  if ("sample" in source) {
    if (mgh || compression === "gzip") throw new RangeError("Already decoded image");
    return { image: source };
  }
  const config: ProgressiveOptions<AbortSignal> = {
    maxBytes, chunkBytes, maxPreviewBytes, signal, preference, onPreview, onHeader, allowIndexOnly: true
  };
  if ("getReader" in source) {
    if (mode === "paged") throw new RangeError("Response body requires a sequential read");
    return { image: await consumeBody(source, compression === "gzip", config, maxCompressedBytes, mgh) };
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
    const chunks = readerChunks(reader, chunkBytes, signal);
    if (mgh) return { image: await loadMgh(chunks, true, config) };
    const image = await loadGzipNifti(chunks, {
      ...config, maxCompressedBytes, maxDecodedBytes: maxBytes, decompress: gzipDecoder(chunkBytes)
    });
    return { image };
  }
  if (source instanceof Uint8Array && mode === "sequential") {
    if (source.length > maxBytes) throw new RangeError("Image exceeds memory budget");
    return { image: mgh ? decodeMgh(source) : decodeNifti(source, preference) };
  }
  if (mgh) {
    if (!Number.isSafeInteger(reader.size) || reader.size < mghHeaderBytes || reader.size > maxBytes) {
      throw new RangeError("Invalid MGH size or decoded limit");
    }
    return { image: await loadMgh(readerChunks(reader, chunkBytes, signal), false, config) };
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
