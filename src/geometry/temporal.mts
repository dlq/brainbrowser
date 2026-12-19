// SPDX-License-Identifier: AGPL-3.0-or-later
type Samples = ArrayLike<number | null>;

export interface TemporalExtremum {
  readonly frame: number;
  readonly value: number;
}

export interface TemporalBin {
  /** Zero-based frame interval [start, end). */
  readonly start: number;
  readonly end: number;
  readonly min: TemporalExtremum | null;
  readonly max: TemporalExtremum | null;
}

export interface TemporalEvent {
  readonly onset: number;
  readonly duration: number;
  readonly label: string;
}

export interface TemporalSeries {
  /** Frame start times in seconds, on the same clock as the events. */
  readonly times: ArrayLike<number>;
  /** Exclusive end of the final frame, if known. */
  readonly endTime?: number;
  readonly signal: Samples;
  readonly motion?: Samples;
  readonly confounds?: Readonly<Record<string, Samples>>;
  readonly events?: readonly TemporalEvent[];
}

export interface TemporalFrame {
  readonly frame: number;
  readonly time: number;
  readonly value: number | null;
  readonly motion: number | null;
  readonly confounds: Readonly<Record<string, number | null>>;
  readonly events: readonly TemporalEvent[];
}

function count(samples: Samples): number {
  if (!Number.isSafeInteger(samples?.length) || samples.length < 1) {
    throw new RangeError("Expected at least one temporal sample");
  }
  return samples.length;
}

function sample(value: number | null): number | null {
  if (value !== null && typeof value !== "number") throw new TypeError("Expected a numeric sample or null");
  return Number.isFinite(value) ? value : null;
}

/** One pass, at most maxBins bins. Ties retain the earliest original frame. */
export function temporalEnvelope(values: Samples, maxBins: number): readonly TemporalBin[] {
  const n = count(values);
  if (!Number.isSafeInteger(maxBins) || maxBins < 1) throw new RangeError("Expected positive bin count");
  const bins = Math.min(maxBins, n);
  const result: TemporalBin[] = [];
  let start = 0;
  for (let bin = 0; bin < bins; bin++) {
    const end = Math.floor(((bin + 1) * n) / bins);
    let min: TemporalExtremum | null = null;
    let max: TemporalExtremum | null = null;
    for (let frame = start; frame < end; frame++) {
      const value = sample(values[frame]);
      if (value === null) continue;
      if (!min || value < min.value) min = { frame, value };
      if (!max || value > max.value) max = { frame, value };
    }
    result.push(
      Object.freeze({
        start,
        end,
        min: min && Object.freeze(min),
        max: max && Object.freeze(max)
      })
    );
    start = end;
  }
  return Object.freeze(result);
}

/** Motion and confounds are already aligned to the signal by the host.
 * An event belongs to every frame interval it overlaps. A zero-duration
 * event belongs to the interval containing its onset. Without endTime,
 * the last frame samples events only at its recorded time. */
export function inspectFrame(series: TemporalSeries, frame: number): TemporalFrame {
  const { times, signal, motion, confounds = {}, events = [], endTime } = series;
  const n = count(signal);
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= n) throw new RangeError("Frame outside signal");
  if (times?.length !== n) throw new RangeError("Expected one time per signal frame");
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(times[i]) || (i > 0 && times[i] <= times[i - 1])) {
      throw new RangeError("Expected strictly increasing finite frame times");
    }
  }
  if (endTime !== undefined && (!Number.isFinite(endTime) || endTime <= times[n - 1])) {
    throw new RangeError("Invalid end of final frame");
  }

  function aligned(values: Samples) {
    if (values?.length !== n) throw new RangeError("Motion and confounds must match signal length");
    return sample(values[frame]);
  }

  const time = times[frame];
  const end = frame + 1 < n ? times[frame + 1] : endTime;
  const active: TemporalEvent[] = [];
  for (const { onset, duration, label } of events) {
    const stop = onset + duration;
    if (
      !Number.isFinite(onset) ||
      !Number.isFinite(duration) ||
      duration < 0 ||
      !Number.isFinite(stop) ||
      typeof label !== "string"
    ) {
      throw new TypeError("Invalid timed event");
    }
    const startsInTime = end === undefined ? onset <= time : onset < end;
    if (startsInTime && (duration === 0 ? onset >= time : stop > time)) {
      active.push(Object.freeze({ onset, duration, label }));
    }
  }

  return Object.freeze({
    frame,
    time,
    value: sample(signal[frame]),
    motion: motion === undefined ? null : aligned(motion),
    confounds: Object.freeze(
      Object.fromEntries(Object.entries(confounds).map(([key, values]) => [key, aligned(values)]))
    ),
    events: Object.freeze(active)
  });
}
