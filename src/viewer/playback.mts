// SPDX-License-Identifier: AGPL-3.0-or-later
export interface PlaybackClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
}

export function playback(clock: PlaybackClock, move: (frame: number, signal: AbortSignal) => Promise<void>,
  report: (cause: unknown) => void, changed?: (playing: boolean) => void) {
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
    const previous = active, handle = pending;
    active = next;
    pending = waiting = undefined;
    if (!!previous !== !!next && changed) queueMicrotask(publish);
    if (handle !== undefined) clock.cancel(handle);
    previous?.abort();
  }
  function pause() { replace(); }

  // During a paged seek the old frame is still visible. Anchor playback to
  // what actually becomes available, excluding time spent waiting for it.
  function seekSettled(frame: number | null) {
    const begin = waiting;
    waiting = undefined;
    if (!begin) return;
    if (frame === null) pause();
    else begin(frame);
  }

  function play(frame: number | null, count: number, fps: number) {
    if (!Number.isFinite(fps) || fps <= 0 || fps > 120) throw new RangeError("Invalid playback rate");
    if (count <= 1) return pause();
    const job = new AbortController();
    const { signal } = job;
    let first: number, shown: number, start: number | undefined;
    replace(job);
    if (signal.aborted) return;
    if (frame === null) waiting = begin;
    else begin(frame);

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
      // Derive the frame from elapsed time, including time spent on slow IO.
      const now = clock.now();
      start ??= now;
      const next = Math.min(count - 1, first + Math.floor((now - start) * fps / 1000));
      if (next !== shown) {
        try {
          await move(next, signal);
        } catch (cause) {
          if (!signal.aborted) { pause(); report(cause); }
          return;
        }
        if (signal.aborted) return;
        shown = next;
      }
      if (next === count - 1) pause();
      else schedule();
    }
  }
  return { pause, play, seekSettled, get active() { return !!active; } };
}
