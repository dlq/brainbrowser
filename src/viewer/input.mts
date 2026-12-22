// SPDX-License-Identifier: AGPL-3.0-or-later
import { decodeNifti } from "../geometry/nifti-codec.mjs";
import { hostTurns } from "../geometry/viewer.mjs";
import { decodeMgh, mghHeaderBytes, prepareMgh } from "../geometry/mgh.mjs";
import type { MghImage, ScalarImage } from "../geometry/index.mjs";
import {
  loadProgressiveNifti,
  openNiftiSeries,
  type NiftiSeries,
  type ProgressiveHeader,
  type ProgressiveOptions,
  type RangeReader
} from "../geometry/progressive.mjs";
import { loadGzipNifti, loadNiftiStream } from "../geometry/stream.mjs";
import { waitForInput, ignoreCleanup } from "../geometry/input-wait.mjs";
import { gzipDecoder, readerChunks } from "./byte-stream.mjs";
import { inputError } from "./errors.mjs";

function invalidOptions(detail: string) {
  return inputError("invalid-options", new RangeError(detail));
}

function inputLimit(detail: string) {
  return inputError("input-limit", new RangeError(detail));
}

function checkSize(size: number, min: number, max: number, detail: string) {
  if (!Number.isSafeInteger(size) || size < min) throw inputError("image-read", new RangeError(detail));
  if (size > max) throw inputLimit(detail);
}

// The geometry package reports both malformed data and unsupported images.
// Neither error implies a file exceeded the configured limit.
function decode<T>(read: () => T) {
  try {
    return read();
  } catch (cause) {
    throw inputError("image-read", cause);
  }
}

type ByteStream = ReadableStream<Uint8Array>;
/** A sequential host can open a fresh body with the viewer's abort signal.
 * The host owns transport policy, status checks and content decoding. */
export type ImageSource =
  | ScalarImage
  | Uint8Array
  | Blob
  | RangeReader<AbortSignal>
  | ByteStream
  | ((signal: AbortSignal) => ByteStream | Promise<ByteStream>);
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
  if (file instanceof Uint8Array)
    return {
      size: file.length,
      async read(offset, length, signal) {
        signal.throwIfAborted();
        return file.subarray(offset, offset + length);
      }
    };
  return {
    size: file.size,
    async read(offset, length, signal) {
      // Blob.arrayBuffer has no abort signal. Release the consumer even
      // during the two-byte gzip check, before a decoder owns the read.
      const bytes = await waitForInput(signal, () => file.slice(offset, offset + length).arrayBuffer());
      return new Uint8Array(bytes);
    }
  };
}

// A late body can outlive the load. Keep its cleanup independent of the
// calling scope so an unresolved host promise cannot retain the scan.
function cancelLateBody(body: ByteStream) {
  return body.cancel();
}

/** A fetch body may have no Content-Length or yield arbitrarily large chunks.
 * A cancelled pending read must release the stream even if no more bytes arrive. */
async function consumeBody(
  source: ReadableStream<Uint8Array>,
  gzip: boolean,
  config: ProgressiveOptions<AbortSignal>,
  maxCompressedBytes: number,
  mgh: boolean
) {
  const { signal, chunkBytes, maxBytes } = config;
  const reader = source.getReader();
  let ended = false;
  async function* chunks() {
    let remaining = maxCompressedBytes;
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        ended = true;
        return;
      }
      if (!(value instanceof Uint8Array) || !value.length)
        throw inputError("image-read", new RangeError("Expected a nonempty byte chunk"));
      if (mgh && gzip && (remaining -= value.length) < 0) throw inputLimit("MGZ exceeds compressed limit");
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
    if (!ended) void reader.cancel().catch(ignoreCleanup);
    reader.releaseLock();
  }
}

/** Retain only the raw voxels, one sample-aligned block at a time. Consume
 * any FreeSurfer footer and the gzip trailer before publishing the image. */
async function loadMgh(source: AsyncIterable<Uint8Array>, gzip: boolean, config: ProgressiveOptions<AbortSignal>) {
  const { signal, maxBytes, chunkBytes, onHeader } = config;
  const blockBytes = 256 * 1024;
  const blocks: DataView[] = [];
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
      const { done, value: chunk } = await waitForInput(signal, () => input.next());
      signal.throwIfAborted();
      if (done) break;
      if (chunk.length > maxBytes - received) throw inputLimit("MGH exceeds decoded limit");
      for (let i = 0; i < chunk.length; ) {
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
          parsed = decode(() => prepareMgh(header, blocks, blockBytes));
          if (parsed.info.totalBytes > maxBytes - chunkBytes) throw inputLimit("MGH exceeds memory budget");
          onHeader?.(parsed.info);
          signal.throwIfAborted();
        }
      }
      received += chunk.length;
    }
    if (!parsed || received < parsed.info.totalBytes)
      throw inputError("image-read", new RangeError("Truncated MGH input"));
    return parsed.image;
  } finally {
    signal.removeEventListener("abort", turns.cancel);
    void input.return?.().catch(ignoreCleanup);
  }
}

type ReadOptions = Omit<LoadOptions, "mode" | "maxPreviewBytes">;

/** MGH and MGZ retain the reconstruction's surface-to-scanner RAS transform. */
export function readScalarImage(source: ImageSource, options: ReadOptions & { format: "mgh" }): Promise<MghImage>;
/** Decode a complete image for sampling or a registered slice overlay without
 * mounting a viewer. Only complete sequential inputs are returned. */
export function readScalarImage(source: ImageSource, options?: ReadOptions): Promise<ScalarImage>;
export async function readScalarImage(source: ImageSource, options: ReadOptions = {}): Promise<ScalarImage> {
  if ("mode" in options || "maxPreviewBytes" in options) {
    throw invalidOptions("A standalone image requires full sequential decoding without preview options");
  }
  const signal = options.signal ?? new AbortController().signal;
  const { image } = await readImage(source, { ...options, maxPreviewBytes: 0 }, signal);
  signal.throwIfAborted();
  return image;
}

/** Decoded inputs are borrowed. The viewer owns only the series it opens. */
export async function readImage(
  source: ImageSource,
  options: LoadOptions,
  signal: AbortSignal,
  onPreview?: (image: ScalarImage) => void,
  onHeader?: (header: ProgressiveHeader) => void
): Promise<LoadedImage> {
  signal.throwIfAborted();
  const {
    format = "nifti",
    mode = "sequential",
    maxBytes = 256 * 1024 ** 2,
    chunkBytes = 256 * 1024,
    maxPreviewBytes = 16 * 1024 ** 2,
    maxCompressedBytes = maxBytes,
    compression,
    preference
  } = options;
  if (mode !== "sequential" && mode !== "paged") throw invalidOptions("Unknown loading mode");
  if (format !== "nifti" && format !== "mgh") throw invalidOptions("Unknown input format");
  const mgh = format === "mgh";
  if (
    mgh &&
    (mode !== "sequential" ||
      preference !== undefined ||
      (options.maxPreviewBytes !== undefined && options.maxPreviewBytes !== 0))
  ) {
    throw invalidOptions("MGH requires sequential loading without NIfTI transform or preview options");
  }
  if (compression !== undefined && compression !== "gzip" && compression !== "none") {
    throw invalidOptions("Unknown input compression");
  }
  if (![maxBytes, chunkBytes, maxCompressedBytes].every(value => Number.isSafeInteger(value) && value > 0)) {
    throw invalidOptions("Expected positive integer byte limits");
  }
  if ("sample" in source) {
    if (mgh || compression === "gzip") throw invalidOptions("Already decoded image");
    return { image: source };
  }
  if (preference !== undefined && !["auto", "sform", "qform"].includes(preference)) {
    throw invalidOptions("Expected auto, sform or qform");
  }
  if (!Number.isSafeInteger(maxPreviewBytes) || maxPreviewBytes < 0) throw invalidOptions("Invalid preview budget");
  let gzip = compression === "gzip";
  if (source instanceof Uint8Array) {
    if (compression === undefined) gzip = source[0] === 31 && source[1] === 139;
    if (!gzip && mode === "sequential") {
      if (source.length > maxBytes) throw inputLimit("Image exceeds memory budget");
      return { image: decode(() => (mgh ? decodeMgh(source) : decodeNifti(source, preference))) };
    }
  }
  if (mgh && mghHeaderBytes > maxBytes - chunkBytes) {
    throw inputLimit("Insufficient MGH header and staging budget");
  }
  // File and stream decoders can reject the same header for truncation,
  // unsupported data or a byte limit. Keep one conservative recovery path.
  // Once callbacks start, a failure can also come from a host or a preview draw.
  let announced = false;
  function readFailure(cause: unknown): never {
    if (signal.aborted || announced) throw cause;
    throw inputError("image-read", cause);
  }
  const config: ProgressiveOptions<AbortSignal> = {
    maxBytes,
    chunkBytes,
    maxPreviewBytes,
    signal,
    preference,
    onPreview,
    onHeader:
      onHeader || onPreview
        ? info => {
            announced = true;
            return onHeader?.(info);
          }
        : undefined,
    allowIndexOnly: true
  };
  if (typeof source === "function" || "getReader" in source) {
    if (mode === "paged") throw invalidOptions("Response body requires a sequential read");
    // A forward NIfTI stream retains one chunk while the range decoder
    // fills the initial 352-byte prefix. Check before requesting a body.
    if (!mgh && 352 + Math.min(352, chunkBytes) > maxBytes - chunkBytes) {
      throw inputLimit("Insufficient NIfTI header and staging budget");
    }
    const consume = (body: ByteStream) => consumeBody(body, gzip, config, maxCompressedBytes, mgh).catch(readFailure);
    if (typeof source !== "function") return { image: await consume(source) };
    // Cancelling a stream reader alone may leave a fetch waiting on the
    // network. Also stop the host transfer on failure, including standalone
    // reads, without aborting the caller's controller.
    const transfer = new AbortController();
    const request = AbortSignal.any([signal, transfer.signal]);
    try {
      const body = await waitForInput(request, () => source(request), cancelLateBody);
      if (typeof body?.getReader !== "function")
        throw inputError("image-read", new TypeError("Expected a readable byte stream"));
      return { image: await consume(body) };
    } catch (error) {
      transfer.abort();
      throw error;
    }
  }
  const file = source instanceof Uint8Array || source instanceof Blob;
  const reader = file ? fileReader(source) : source;
  function fromFile<T>(result: Promise<T>) {
    return file ? result.catch(readFailure) : result;
  }
  if (source instanceof Blob && compression === undefined) {
    const [a, b] = await reader.read(0, 2, signal);
    signal.throwIfAborted();
    gzip = a === 31 && b === 139;
  }
  if (gzip) {
    if (mode === "paged") throw invalidOptions("Gzip input requires a sequential read");
    checkSize(reader.size, 1, maxCompressedBytes, "Gzip input exceeds compressed limit or has invalid size");
    const chunks = readerChunks(reader, chunkBytes, signal);
    if (mgh) return { image: await fromFile(loadMgh(chunks, true, config)) };
    const decoded = loadGzipNifti(chunks, {
      ...config,
      maxCompressedBytes,
      maxDecodedBytes: maxBytes,
      decompress: gzipDecoder(chunkBytes)
    });
    return { image: await fromFile(decoded) };
  }
  if (mgh) {
    checkSize(reader.size, mghHeaderBytes, maxBytes, "Invalid MGH size or decoded limit");
    return { image: await fromFile(loadMgh(readerChunks(reader, chunkBytes, signal), false, config)) };
  }
  if (mode === "sequential") return { image: await fromFile(loadProgressiveNifti(reader, config)) };
  const owned = await fromFile(openNiftiSeries(reader, config));
  try {
    await owned.loadFrame(0);
    return { image: owned, owned };
  } catch (error) {
    owned.dispose();
    throw error;
  }
}
