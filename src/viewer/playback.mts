// SPDX-License-Identifier: AGPL-3.0-or-later
export interface PlaybackClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
}

/** Follow elapsed time, or give each completed frame a full interval. */
export type PlaybackMode = "elapsed" | "every-frame";

export function playback(
  clock: PlaybackClock,
  move: (frame: number, signal: AbortSignal) => Promise<void>,
  report: (cause: unknown) => void,
  changed?: (playing: boolean) => void
) {
  let pending: number | undefined;
  let active: AbortController | undefined;
  let waiting: ((frame: number) => void) | undefined;
  let published = false;

  function publish() {
    if (published === !!active) return;
    published = !!active;
    changed?.(published);
  }

  function replace(next?: AbortController) {
    // Cancellation can synchronously start a different operation. Install
    // the new owner first so that operation can stop it, even before tick 1.
    const previous = active,
      handle = pending;
    active = next;
    pending = waiting = undefined;
    if (!!previous !== !!next && changed) queueMicrotask(publish);
    try {
      if (handle !== undefined) clock.cancel(handle);
    } finally {
      previous?.abort();
    }
  }
  function pause() {
    replace();
  }

  // During a paged seek the old frame is still visible. Anchor playback to
  // what actually becomes available, excluding time spent waiting for it.
  function seekSettled(frame: number | null) {
    const begin = waiting;
    waiting = undefined;
    if (!begin) return;
    if (frame === null) pause();
    else begin(frame);
  }

  function play(frame: number | null, count: number, fps: number, mode: PlaybackMode = "elapsed") {
    if (!Number.isFinite(fps) || fps <= 0 || fps > 120) throw new RangeError("Invalid playback rate");
    if (mode !== "elapsed" && mode !== "every-frame") throw new RangeError("Invalid playback mode");
    if (count <= 1) return pause();
    const job = new AbortController();
    const { signal } = job;
    let first: number, shown: number, start: number | undefined;
    try {
      replace(job);
      if (signal.aborted) return;
      if (frame === null) {
        // A delayed start belongs to playback. Keep its failure out of the seek's result.
        waiting = index => {
          try {
            begin(index);
          } catch (cause) {
            fail(cause);
          }
        };
      } else begin(frame);
    } catch (cause) {
      // Preserve synchronous exceptions for the caller of play().
      if (!signal.aborted) pause();
      throw cause;
    }

    function fail(cause: unknown) {
      if (signal.aborted) return;
      pause();
      report(cause);
    }

    function begin(index: number) {
      const restart = index === count - 1;
      first = restart ? 0 : index;
      shown = index;
      // A late first tick after restart must still show frame zero.
      start = restart ? undefined : clock.now();
      schedule();
    }
    function schedule() {
      if (signal.aborted) return;
      const handle = clock.request(tick);
      if (signal.aborted) clock.cancel(handle);
      else pending = handle;
    }
    async function tick() {
      if (signal.aborted) return;
      pending = undefined;
      try {
        const now = clock.now();
        if (signal.aborted) return;
        start ??= now;
        const steps = Math.floor(((now - start) * fps) / 1000);
        const next = Math.min(count - 1, first + (mode === "every-frame" ? Math.min(steps, 1) : steps));
        if (next !== shown) {
          await move(next, signal);
          if (signal.aborted) return;
          if (next === count - 1) return pause();
          shown = next;
          // A slow read can span several deadlines. In every-frame mode,
          // start the next interval only after this frame has been drawn.
          if (mode === "every-frame") {
            first = shown;
            start = clock.now();
          }
        }
        schedule();
      } catch (cause) {
        fail(cause);
      }
    }
  }
  return {
    pause,
    play,
    seekSettled,
    get active() {
      return !!active;
    }
  };
}
