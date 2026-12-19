// SPDX-License-Identifier: AGPL-3.0-or-later
import { createSampledNiftiGeometry, type NiftiGeometry } from "./nifti-volume.mjs";
import {
  createNiftiSampler,
  niftiHeaderSize,
  parseNiftiHeader,
  parseNiftiPrefix,
  type NiftiHeader
} from "./nifti-codec.mjs";
import { selectNiftiAffine } from "./nifti-affine.mjs";
import { signalFrames } from "./signal-frames.mjs";
import { hostTurns } from "./host-turn.mjs";
import type { Point, Position } from "./voxel-geometry.mjs";
import type { MeasurementReport } from "./measurement.mjs";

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
  /** Permit stored-index inspection even when no physical transform can be selected. */
  readonly allowIndexOnly?: boolean;
  onHeader?(info: ProgressiveHeader): void | Promise<void>;
}

export interface ProgressiveOptions<S extends CancellationSignal = CancellationSignal> extends SeriesOptions<S> {
  /** Header plus first frame. Zero disables the preview. */
  readonly maxPreviewBytes: number;
  onPreview?(image: NiftiGeometry): void | Promise<void>;
}

export interface SignalOptions<S extends CancellationSignal = CancellationSignal> {
  /** Upper bound on sampled frames, including both endpoints when possible. */
  readonly maxSamples: number;
  /** Cancels just this probe. The series stays usable. */
  readonly signal?: S;
}

export interface NiftiSeries<S extends CancellationSignal = CancellationSignal> extends NiftiGeometry {
  readonly header: NiftiHeader;
  /** Currently resident file bytes, excluding request staging and metadata. */
  readonly cachedBytes: number;
  /** Maximum bytes per page. The final page of each frame can be shorter. */
  readonly pageBytes: number;
  readonly capacityBytes: number;
  /** Load the stored Z slice containing the desired points. Both indices are zero-based. */
  loadSlice(frame: number, k: number, signal?: S): Promise<void>;
  /** Require the entire frame to fit at once. */
  loadFrame(frame: number, signal?: S): Promise<void>;
  /** Read one scalar at a valid location and frame without changing the page cache. */
  readVoxel(position: Position, frame: number, signal?: S): Promise<number | null>;
  /** Sample one voxel through time, retaining the original frame indices. */
  sampleSignal(position: Position, options: SignalOptions<S>): Promise<MeasurementReport["samples"]>;
  isResident(frame: number, k: number): boolean;
  /** Invalidate pending reads and release the cache. Abort the signal to stop host IO. */
  dispose(): void;
}

/** @internal Keep errors consistent for hosts that omit signal.reason. */
export function abortReason(signal: CancellationSignal) {
  const { reason } = signal;
  return reason === undefined ? Object.assign(new Error("NIfTI load cancelled"), { name: "AbortError" }) : reason;
}

// Join once per operation, never once per range. A custom signal may carry
// provider-specific state and cannot be replaced with a native AbortSignal.
function transferSignal<S extends CancellationSignal>(lifetime: S, request: S = lifetime): S {
  if (request === lifetime) return lifetime;
  const { AbortSignal } = globalThis as typeof globalThis & {
    AbortSignal?: { prototype: S; any?(signals: S[]): S };
  };
  if (
    AbortSignal?.any &&
    Object.getPrototypeOf(request) === AbortSignal.prototype &&
    Object.getPrototypeOf(lifetime) === AbortSignal.prototype
  ) {
    return AbortSignal.any([lifetime, request]);
  }
  return request;
}

// A stalled host promise keeps the race result alive. Only attach the
// caller's (potentially large) abort reason after leaving that race.
const stopped = Symbol("stopped");

// One read at a time, with prompt rejection even when a host ignores abort.
// Scope the live cancel function to the pending operation only.
function transport<S extends CancellationSignal>(reader: RangeReader<S>, options: SeriesOptions<S>) {
  // Do not capture options in the returned closures. The header callback
  // can hold the host's entire source, even after close() drops the reader.
  const { maxBytes, chunkBytes, preference, allowIndexOnly } = options;
  let { onHeader } = options;
  const { size } = reader;
  if (
    ![size, maxBytes, chunkBytes].every(Number.isSafeInteger) ||
    size < 352 ||
    chunkBytes <= 0 ||
    352 + Math.min(352, chunkBytes) > maxBytes
  ) {
    throw new RangeError("Invalid source size, chunk size or memory budget");
  }
  // Release both host references. A signal can own large abort reasons
  // or listeners even after the underlying byte source is gone.
  let source: { reader: RangeReader<S>; signal: S } | undefined = { reader, signal: options.signal };
  let cancel: (() => void) | undefined;
  function check(request?: S) {
    const signal = source?.signal;
    if (signal?.aborted) throw abortReason(signal);
    if (request?.aborted) throw abortReason(request);
    // Either structural signal can run host code while answering aborted.
    if (!source) throw new Error("NIfTI reader disposed");
    return source;
  }
  function close() {
    const signal = source?.signal;
    source = undefined;
    cancel?.();
    return signal;
  }
  async function step<T>(task: () => T | Promise<T>, child?: S): Promise<T> {
    const { signal } = check(child);
    const request = child ?? signal;
    let rejectStep!: (reason: unknown) => void;
    const interrupted = new Promise<never>((_, reject) => {
      rejectStep = reject;
    });
    const stop = () => rejectStep(stopped);
    cancel = stop;
    try {
      signal.addEventListener("abort", stop);
      if (request !== signal) request.addEventListener("abort", stop);
      const value = await Promise.race([
        interrupted,
        Promise.resolve().then(() => {
          check(request);
          return task();
        })
      ]);
      check(request);
      return value;
    } catch (error) {
      if (error !== stopped) throw error;
      if (request.aborted) throw abortReason(request);
      if (signal.aborted) throw abortReason(signal);
      throw new Error("NIfTI reader disposed");
    } finally {
      cancel = undefined;
      signal.removeEventListener("abort", stop);
      if (request !== signal) request.removeEventListener("abort", stop);
    }
  }
  const turns = hostTurns();
  function checkpoint(request: S) {
    const pause = turns.check();
    if (pause) return step(() => pause, request).finally(turns.cancel);
  }
  async function range(start: number, length: number, request: S = check().signal) {
    const pause = checkpoint(request);
    if (pause) await pause;
    const part = await step(() => check().reader.read(start, length, request), request);
    if (!(part instanceof Uint8Array) || part.byteLength !== length) {
      throw new RangeError("Range reader returned an unexpected byte count or type");
    }
    return part;
  }
  async function fill(target: Uint8Array, start: number, limit = chunkBytes, request: S = check().signal) {
    for (let n = 0; n < target.length; ) {
      const length = Math.min(limit, target.length - n);
      target.set(await range(start + n, length, request), n);
      n += length;
    }
  }
  async function header(exactSize = true) {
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
    const parsed = exactSize ? parseNiftiHeader(prefix, size) : parseNiftiPrefix(prefix, size);
    if (!selectNiftiAffine(parsed.nifti, preference).affineMM && !allowIndexOnly) {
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
  return { check, close, step, range, fill, header, announce, checkpoint };
}

type Sampler = (index: number) => number;

// Keep these closures outside the loader's scope. A retained preview must
// hold only frame zero, and neither image should keep the host reader alive.
function blockSampler(blocks: Sampler[], blockVoxels: number): Sampler {
  return index => blocks[Math.floor(index / blockVoxels)](index % blockVoxels);
}

function seriesSampler(first: Sampler, tail: Sampler, frameVoxels: number): Sampler {
  return index => (index < frameVoxels ? first(index) : tail(index - frameVoxels));
}

/** Sequential compatibility path. Fetch the rest only after preview, retaining
 * independent raw blocks for synchronous, arbitrary access when complete. */
export async function loadProgressiveNifti<S extends CancellationSignal>(
  reader: RangeReader<S>,
  options: ProgressiveOptions<S>
): Promise<NiftiGeometry> {
  return loadSequentialNifti(reader, options);
}

/** @internal Streams with unknown size must verify EOF and decoder integrity. */
export async function loadSequentialNifti<S extends CancellationSignal>(
  reader: RangeReader<S>,
  options: ProgressiveOptions<S>,
  finish?: () => Promise<void>
): Promise<NiftiGeometry> {
  const { maxPreviewBytes, chunkBytes, maxBytes, onPreview, preference } = options;
  if (!Number.isSafeInteger(maxPreviewBytes) || maxPreviewBytes < 0) {
    throw new RangeError("Invalid preview budget");
  }
  const io = transport(reader, options);
  const header = await io.header(!finish);
  const {
    nifti,
    info: { frameBytes, frames, offset, totalBytes },
    bytesPerVoxel
  } = header;
  const payload = totalBytes - offset;
  const blockBytes = 8 * 1024 * 1024;
  const largestRange = Math.min(chunkBytes, blockBytes, Math.max(frameBytes, payload - frameBytes));
  if (payload > maxBytes - largestRange) throw new RangeError("NIfTI load exceeds memory budget");
  await io.announce(header);

  // Sequential hosts must consume the extension region without buffering it.
  for (let n = header.version === 1 ? 352 : 544; n < offset; ) {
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
  if (frames === 1) {
    if (finish) await io.step(finish);
    return preview;
  }
  if (onPreview && offset + frameBytes <= maxPreviewBytes) {
    await io.step(() => onPreview(preview));
  }
  const tail = await readBlocks(offset + frameBytes, payload - frameBytes);
  io.check();
  if (finish) await io.step(finish);
  const count = frameBytes / bytesPerVoxel;
  return createSampledNiftiGeometry(nifti, frames, seriesSampler(first, tail, count), preference);
}

// Serialize page fills and probes. Only the transport owns the reader.
function readQueue<S extends CancellationSignal>(check: (request?: S) => { signal: S }) {
  // Unlink cancelled waiters immediately. Chaining promises here retains
  // every superseded task and its signal until a stalled transfer settles.
  const waiting = new Set<() => void>();
  let busy = false;
  function waitForTurn(request: S, signal: S) {
    if (!busy) {
      busy = true;
      return;
    }
    return new Promise<void>((resolve, reject) => {
      function start() {
        if (request !== signal) request.removeEventListener("abort", stop);
        resolve();
      }
      function stop() {
        request.removeEventListener("abort", stop);
        waiting.delete(start);
        reject(abortReason(request));
      }
      waiting.add(start);
      if (request !== signal) request.addEventListener("abort", stop);
    });
  }
  return async function enqueue<T>(task: () => Promise<T>, request: S) {
    // A custom request's aborted getter can synchronously dispose the series.
    const { signal } = check();
    if (request.aborted) throw abortReason(request);
    await waitForTurn(request, signal);
    try {
      check(request);
      return await task();
    } catch (error) {
      // In-flight and queued calls keep their own signal until settlement.
      if (signal.aborted) throw abortReason(signal);
      throw error;
    } finally {
      const next = waiting.values().next().value;
      if (next) {
        waiting.delete(next);
        next();
      } else busy = false;
    }
  };
}

const maxSlots = 4096;

function pageLayout(
  { dimensions: [, , nz], frames, frameBytes, offset, totalBytes }: ProgressiveHeader,
  maxBytes: number,
  chunkBytes: number
) {
  const sliceBytes = frameBytes / nz;
  if (sliceBytes >= maxBytes) throw new RangeError("One stored slice and a range must fit the memory budget");

  // Keep pages aligned to whole slices and clip the last page of each frame.
  // Requiring page depth to divide nz can turn a prime depth into millions
  // of one-slice slots. Bound slot metadata even for very small transfers.
  const wholeFrame = frameBytes < maxBytes;
  const staging = Math.min(chunkBytes, frameBytes, maxBytes - (wholeFrame ? frameBytes : sliceBytes));
  const minimum = wholeFrame ? Math.ceil(nz / maxSlots) : 1;
  const depth = Math.min(nz, Math.max(minimum, Math.floor(Math.min(chunkBytes, maxBytes - staging) / sliceBytes)));
  const pageBytes = depth * sliceBytes;
  const capacityBytes = Math.min(maxBytes - Math.min(staging, pageBytes), totalBytes - offset, maxSlots * pageBytes);
  function pageFor(frame: number, k: number) {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= frames || !Number.isSafeInteger(k) || k < 0 || k >= nz)
      throw new RangeError("Invalid frame or stored slice");
    return frame * frameBytes + Math.floor(k / depth) * pageBytes;
  }
  return { staging, capacityBytes, pageBytes, perFrame: Math.ceil(nz / depth), pageFor };
}

/** Read only metadata until loadSlice or loadFrame is requested. This path
 * requires repeatable random ranges from the same immutable source. */
export async function openNiftiSeries<S extends CancellationSignal>(
  reader: RangeReader<S>,
  options: SeriesOptions<S>
): Promise<NiftiSeries<S>> {
  const { maxBytes, chunkBytes, preference } = options;
  const io = transport(reader, options);
  const header = await io.header();
  const enqueue = readQueue(io.check);
  const { frames, frameBytes, offset } = header.info;
  const { staging, capacityBytes, pageBytes, perFrame, pageFor } = pageLayout(header.info, maxBytes, chunkBytes);
  const pageVoxels = pageBytes / header.bytesPerVoxel;
  const frameVoxels = frameBytes / header.bytesPerVoxel;
  type Slot = { bytes: Uint8Array; sample: Sampler };
  // Keys are byte offsets relative to the start of the voxel payload.
  const cache = new Map<number, Slot>();
  let cachedBytes = 0;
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
  const image = createSampledNiftiGeometry(
    header.nifti,
    frames,
    index => {
      const local = (index % frameVoxels) % pageVoxels;
      return cache.get((index - local) * header.bytesPerVoxel)?.sample(local) ?? null;
    },
    preference
  );
  await io.announce(header);

  async function ensure(page: number, request: S) {
    io.check();
    if (touch(page)) return io.checkpoint(request);
    const start = offset + page;
    const length = Math.min(pageBytes, frameBytes - (page % frameBytes));
    let first: Uint8Array | undefined;
    if (cachedBytes + length > capacityBytes || cache.size === maxSlots) {
      // Reuse the existing staging allowance. A stalled or cancelled first
      // range must leave the oldest page readable until replacement starts.
      first = await io.range(start, Math.min(length, staging), request);
      io.check(request);
      do {
        const oldest = cache.keys().next().value!;
        const slot = cache.get(oldest)!;
        cache.delete(oldest);
        cachedBytes -= slot.bytes.length;
        if (slot.bytes.length === length) spare = slot;
      } while (cachedBytes + length > capacityBytes);
    }
    if (spare?.bytes.length !== length) {
      spare = undefined;
      const bytes = new Uint8Array(length);
      spare = { bytes, sample: createNiftiSampler(header, bytes) };
    }
    const slot = spare;
    if (first) slot.bytes.set(first);
    const copied = first?.length ?? 0;
    first = undefined; // Release the staging range before requesting the rest.
    if (copied < length) await io.fill(slot.bytes.subarray(copied), start + copied, staging, request);
    io.check(request);
    cache.set(page, slot);
    cachedBytes += length;
    spare = undefined;
  }
  // A seek or multi-frame probe uses one request. Releasing the next
  // waiter's listener can cancel it, so verify after every queue handoff.
  function operation(child?: S) {
    const { signal } = io.check();
    const request = transferSignal(signal, child);
    function verify() {
      if (signal.aborted) throw abortReason(signal);
      io.check(request);
    }
    return { request, verify };
  }
  async function schedule(frame: number, k?: number, child?: S) {
    const { request, verify } = operation(child);
    await enqueue(async () => {
      const page = pageFor(frame, k ?? 0);
      const count = k === undefined ? perFrame : 1;
      if (k === undefined && frameBytes > capacityBytes) {
        throw new RangeError("Frame exceeds cache capacity. Load individual slices instead");
      }
      // During a partial retry, filling a missing prefix must not evict and
      // re-read the rest of the same frame from a one-frame cache.
      if (count > 1 && (cachedBytes + frameBytes > capacityBytes || cache.size + count > maxSlots)) {
        for (let n = 0; n < count; n++) touch(page + n * pageBytes);
      }
      for (let n = 0; n < count; n++) {
        if (request.aborted) throw abortReason(request);
        await ensure(page + n * pageBytes, request);
      }
    }, request);
    verify();
  }
  function probeVoxel(position: Position) {
    const voxel = image.locate(position).nearestStoredVoxel;
    if (!voxel) throw new RangeError("Signal point outside the image");
    return voxel;
  }
  // Use the same bytes, scaling and queue for a single lookup and a trace.
  // A probe never evicts a displayed page or changes its recency.
  function readSample([i, j, k]: Point, frame: number, request: S) {
    const page = pageFor(frame, k);
    const [nx, ny] = image.dimensions;
    const width = header.bytesPerVoxel;
    const within = i + nx * (j + ny * k);
    return enqueue(async () => {
      const resident = cache.get(page);
      if (resident) {
        const pause = io.checkpoint(request);
        if (pause) await pause;
        return resident.sample(within % pageVoxels);
      }
      const start = offset + frame * frameBytes + within * width;
      if (staging >= width) return createNiftiSampler(header, await io.range(start, width, request))(0);
      // Assemble one scalar from short transfers.
      spare = undefined;
      if (cachedBytes + width + staging > maxBytes) {
        throw new RangeError("Insufficient staging space for a nonresident scalar");
      }
      const bytes = new Uint8Array(width);
      await io.fill(bytes, start, staging, request);
      return createNiftiSampler(header, bytes)(0);
    }, request);
  }
  function checkedSample(value: number, verify: () => void) {
    verify();
    return Number.isFinite(value) ? value : null;
  }
  async function readVoxel(position: Position, frame: number, child?: S) {
    const { request, verify } = operation(child);
    return checkedSample(await readSample(probeVoxel(position), frame, request), verify);
  }
  async function sampleSignal(position: Position, { maxSamples, signal: child }: SignalOptions<S>) {
    const { request, verify } = operation(child);
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) throw new RangeError("Invalid signal sample limit");
    const voxel = probeVoxel(position);
    const samples = [];
    for (const frame of signalFrames(frames, maxSamples)) {
      if (request.aborted) throw abortReason(request);
      const value = await readSample(voxel, frame, request);
      samples.push(Object.freeze({ frame, value: checkedSample(value, verify) }));
    }
    return Object.freeze(samples);
  }
  function dispose() {
    const signal = io.close();
    cache.clear();
    cachedBytes = 0;
    spare = undefined;
    // Host teardown may inspect the series, reenter dispose or throw.
    signal?.removeEventListener("abort", dispose);
  }
  io.check().signal.addEventListener("abort", dispose);
  return Object.freeze({
    ...image,
    header,
    pageBytes,
    capacityBytes,
    get cachedBytes() {
      return cachedBytes;
    },
    isResident: (frame: number, k: number) => cache.has(pageFor(frame, k)),
    loadSlice: (frame: number, k: number, request?: S) =>
      Number.isSafeInteger(k) ? schedule(frame, k, request) : Promise.reject(new RangeError("Invalid stored slice")),
    loadFrame: (frame: number, request?: S) => schedule(frame, undefined, request),
    readVoxel,
    sampleSignal,
    dispose
  });
}
