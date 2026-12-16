// SPDX-License-Identifier: AGPL-3.0-or-later
import { createSampledNiftiGeometry, type NiftiGeometry } from "./nifti-volume.mjs";
import { createNiftiSampler, niftiHeaderSize, parseNiftiHeader, type NiftiHeader } from "./nifti-codec.mjs";
import { selectNiftiAffine } from "./nifti-affine.mjs";
import type { Point } from "./voxel-geometry.mjs";

/** Structural subset of AbortSignal so this package remains DOM-independent. */
export interface CancellationSignal {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: "abort", listener: () => void): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

/** One immutable host snapshot. Each read returns exactly length bytes. */
export interface RangeReader<S extends CancellationSignal = CancellationSignal> {
  readonly size: number;
  read(offset: number, length: number, signal: S): Promise<Uint8Array>;
}

export interface ProgressiveHeader {
  readonly dimensions: Point;
  readonly frames: number;
  readonly offset: number;
  readonly frameBytes: number;
  readonly totalBytes: number;
}

export interface SeriesOptions<S extends CancellationSignal = CancellationSignal> {
  readonly signal: S;
  /** Binary working set including the largest outstanding range. */
  readonly maxBytes: number;
  readonly chunkBytes: number;
  readonly preference?: "auto" | "sform" | "qform";
  onHeader?(info: ProgressiveHeader): void | Promise<void>;
}

export interface ProgressiveOptions<S extends CancellationSignal = CancellationSignal> extends SeriesOptions<S> {
  /** Header plus first frame. Zero disables the preview. */
  readonly maxPreviewBytes: number;
  onPreview?(image: NiftiGeometry): void | Promise<void>;
}

export interface NiftiSeries extends NiftiGeometry {
  readonly header: NiftiHeader;
  /** Currently resident file bytes, excluding request staging and metadata. */
  readonly cachedBytes: number;
  readonly pageBytes: number;
  readonly capacityBytes: number;
  /** Load the stored Z slice containing the desired points. Both indices are zero-based. */
  loadSlice(frame: number, k: number): Promise<void>;
  /** Require the entire frame to fit at once. */
  loadFrame(frame: number): Promise<void>;
  isResident(frame: number, k: number): boolean;
  /** Invalidate pending reads and release the cache. Abort the signal to stop host IO. */
  dispose(): void;
}

function abortReason(signal: CancellationSignal) {
  return signal.reason ?? Object.assign(new Error("NIfTI load cancelled"), { name: "AbortError" });
}

// One read at a time, with prompt rejection even when a host ignores abort.
// Scope the live cancel function to the pending operation only.
function transport<S extends CancellationSignal>(reader: RangeReader<S>, options: SeriesOptions<S>) {
  const { signal, maxBytes, chunkBytes, preference } = options;
  let { onHeader } = options;
  const { size } = reader;
  if (![size, maxBytes, chunkBytes].every(Number.isSafeInteger) || size < 352 || chunkBytes <= 0 ||
      352 + Math.min(352, chunkBytes) > maxBytes) {
    throw new RangeError("Invalid source size, chunk size or memory budget");
  }
  let source: RangeReader<S> | null = reader;
  let cancel: (() => void) | undefined;
  function check() {
    if (signal.aborted) throw abortReason(signal);
    if (!source) throw new Error("NIfTI reader disposed");
    return source;
  }
  function close() {
    source = null;
    cancel?.();
  }
  async function step<T>(task: () => T | Promise<T>): Promise<T> {
    check();
    let rejectStep!: (reason: unknown) => void;
    const interrupted = new Promise<never>((_, reject) => { rejectStep = reject; });
    const stop = () => rejectStep(signal.aborted ? abortReason(signal) : new Error("NIfTI reader disposed"));
    cancel = stop;
    signal.addEventListener("abort", stop);
    try {
      const value = await Promise.race([interrupted, Promise.resolve().then(() => {
        check();
        return task();
      })]);
      check();
      return value;
    } finally {
      cancel = undefined;
      signal.removeEventListener("abort", stop);
    }
  }
  async function range(start: number, length: number) {
    const part = await step(() => check().read(start, length, signal));
    if (!(part instanceof Uint8Array) || part.byteLength !== length) {
      throw new RangeError("Range reader returned an unexpected byte count or type");
    }
    return part;
  }
  async function fill(target: Uint8Array, start: number, limit = chunkBytes) {
    for (let n = 0; n < target.length;) {
      const length = Math.min(limit, target.length - n);
      target.set(await range(start + n, length), n);
      n += length;
    }
  }
  async function header() {
    check();
    let prefix = new Uint8Array(352);
    await fill(prefix, 0);
    const length = niftiHeaderSize(prefix);
    if (length > prefix.length) {
      if (length > size || length + prefix.length > maxBytes) {
        throw new RangeError("Truncated NIfTI-2 header or insufficient memory budget");
      }
      const full = new Uint8Array(length);
      full.set(prefix);
      prefix = full;
      await fill(prefix.subarray(352), 352);
    }
    const parsed = parseNiftiHeader(prefix, size);
    if (!selectNiftiAffine(parsed.nifti, preference).affineMM) {
      throw new RangeError("Expected a usable NIfTI transform with known spatial units");
    }
    return parsed;
  }
  async function announce({ info }: NiftiHeader) {
    const notify = onHeader;
    onHeader = undefined;
    if (notify) await step(() => notify(info));
    check();
  }
  return { check, close, step, range, fill, header, announce };
}

type Sampler = (index: number) => number;

// Keep these closures outside the loader's scope. A retained preview must
// hold only frame zero, and neither image should keep the host reader alive.
function blockSampler(blocks: Sampler[], blockVoxels: number): Sampler {
  return index => blocks[Math.floor(index / blockVoxels)](index % blockVoxels);
}

function seriesSampler(first: Sampler, tail: Sampler, frameVoxels: number): Sampler {
  return index => index < frameVoxels ? first(index) : tail(index - frameVoxels);
}

/** Sequential compatibility path. Fetch the rest only after preview, retaining
 * independent raw blocks for synchronous, arbitrary access when complete. */
export async function loadProgressiveNifti<S extends CancellationSignal>(
  reader: RangeReader<S>, options: ProgressiveOptions<S>
): Promise<NiftiGeometry> {
  const { maxPreviewBytes, chunkBytes, maxBytes, onPreview, preference } = options;
  if (!Number.isSafeInteger(maxPreviewBytes) || maxPreviewBytes < 0) {
    throw new RangeError("Invalid preview budget");
  }
  const io = transport(reader, options);
  const header = await io.header();
  const { nifti, info: { frameBytes, frames, offset, totalBytes }, bytesPerVoxel } = header;
  const payload = totalBytes - offset;
  const blockBytes = 8 * 1024 * 1024;
  const largestRange = Math.min(chunkBytes, blockBytes, Math.max(frameBytes, payload - frameBytes));
  if (payload > maxBytes - largestRange) throw new RangeError("NIfTI load exceeds memory budget");
  await io.announce(header);

  // Sequential hosts must consume the extension region without buffering it.
  for (let n = header.version === 1 ? 352 : 544; n < offset;) {
    const count = Math.min(chunkBytes, maxBytes, offset - n);
    await io.range(n, count);
    n += count;
  }

  // All supported scalar widths divide the block size. Never grow a contiguous
  // allocation, and never let the preview closure retain the later frames.
  const blockVoxels = blockBytes / bytesPerVoxel;
  async function readBlocks(start: number, length: number) {
    const blocks: Sampler[] = [];
    for (let n = 0; n < length; n += blockBytes) {
      io.check();
      const block = new Uint8Array(Math.min(blockBytes, length - n));
      await io.fill(block, start + n);
      blocks.push(createNiftiSampler(header, block));
    }
    return blockSampler(blocks, blockVoxels);
  }
  const first = await readBlocks(offset, frameBytes);
  io.check();
  const preview = createSampledNiftiGeometry(nifti, 1, first, preference);
  if (frames === 1) return preview;
  if (onPreview && offset + frameBytes <= maxPreviewBytes) {
    await io.step(() => onPreview(preview));
  }
  const tail = await readBlocks(offset + frameBytes, payload - frameBytes);
  io.check();
  const count = frameBytes / bytesPerVoxel;
  return createSampledNiftiGeometry(nifti, frames, seriesSampler(first, tail, count), preference);
}

/** Read only metadata until loadSlice or loadFrame is requested. This path
 * requires repeatable random ranges from the same immutable source. */
export async function openNiftiSeries<S extends CancellationSignal>(
  reader: RangeReader<S>, options: SeriesOptions<S>
): Promise<NiftiSeries> {
  const { signal, maxBytes, chunkBytes, preference } = options;
  const io = transport(reader, options);
  const header = await io.header();
  const { dimensions: [, , nz], frames, frameBytes, offset, totalBytes } = header.info;
  const sliceBytes = frameBytes / nz;
  if (sliceBytes >= maxBytes) throw new RangeError("One stored slice and a range must fit the memory budget");

  // Pages divide a frame exactly, including at the last Z slice. Use smaller
  // ranges where needed so an otherwise fitting frame remains accessible.
  const staging = Math.min(chunkBytes, frameBytes, maxBytes - (frameBytes < maxBytes ? frameBytes : sliceBytes));
  let depth = Math.min(nz, Math.max(1, Math.floor(Math.min(chunkBytes, maxBytes - staging) / sliceBytes)));
  // Avoid an unbounded divisor search for large NIfTI-2 depths.
  if (nz % depth) {
    let d = 1;
    while (2 * d <= depth && nz % (2 * d) === 0) d *= 2;
    depth = d;
  }
  const pageBytes = depth * sliceBytes;
  const capacity = Math.min(Math.floor((maxBytes - Math.min(staging, pageBytes)) / pageBytes),
    (totalBytes - offset) / pageBytes);
  const perFrame = nz / depth;
  const pageVoxels = pageBytes / header.bytesPerVoxel;
  type Slot = { bytes: Uint8Array; sample: (index: number) => number };
  const cache = new Map<number, Slot>();
  let spare: Slot | undefined;
  // Refresh recency on explicit requests. Synchronous sampling while a frame
  // arrives must not change its eviction order or evict its earlier pages.
  function touch(page: number) {
    const slot = cache.get(page);
    if (slot && cache.size > 1) {
      cache.delete(page);
      cache.set(page, slot);
    }
    return slot;
  }
  const image = createSampledNiftiGeometry(header.nifti, frames, index => {
    const page = Math.floor(index / pageVoxels);
    return cache.get(page)?.sample(index % pageVoxels) ?? null;
  }, preference);
  await io.announce(header);

  async function ensure(page: number) {
    io.check();
    if (touch(page)) return;
    if (cache.size === capacity) {
      const oldest = cache.keys().next().value!;
      spare = cache.get(oldest);
      cache.delete(oldest);
    }
    if (!spare) {
      const bytes = new Uint8Array(pageBytes);
      spare = { bytes, sample: createNiftiSampler(header, bytes) };
    }
    const slot = spare;
    await io.fill(slot.bytes, offset + page * pageBytes, staging);
    io.check();
    cache.set(page, slot);
    spare = undefined;
  }
  function pageFor(frame: number, k: number) {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= frames ||
        !Number.isSafeInteger(k) || k < 0 || k >= nz) throw new RangeError("Invalid frame or stored slice");
    return frame * perFrame + Math.floor(k / depth);
  }
  let queue = Promise.resolve();
  function schedule(frame: number, k?: number) {
    const result = queue.then(async () => {
      io.check();
      const page = pageFor(frame, k ?? 0);
      const count = k === undefined ? perFrame : 1;
      if (count > capacity) throw new RangeError("Frame exceeds cache capacity. Load individual slices instead");
      for (let n = 0; n < count; n++) await ensure(page + n);
      io.check();
    });
    queue = result.catch(() => {});
    return result;
  }
  function dispose() {
    io.close();
    signal.removeEventListener("abort", dispose);
    cache.clear();
    spare = undefined;
  }
  io.check();
  signal.addEventListener("abort", dispose);
  return Object.freeze({
    ...image, header, pageBytes, capacityBytes: capacity * pageBytes,
    get cachedBytes() { return cache.size * pageBytes; },
    isResident: (frame: number, k: number) => cache.has(pageFor(frame, k)),
    loadSlice: (frame: number, k: number) => Number.isSafeInteger(k) ? schedule(frame, k) :
      Promise.reject(new RangeError("Invalid stored slice")),
    loadFrame: (frame: number) => schedule(frame),
    dispose
  });
}
