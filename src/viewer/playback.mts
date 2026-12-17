// SPDX-License-Identifier: AGPL-3.0-or-later
export interface PlaybackClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
}

export function playback(clock: PlaybackClock, move: (frame: number, signal: AbortSignal) => Promise<void>,
  report: (cause: unknown) => void) {
  let pending: number | undefined;
  let active: AbortController | undefined;
  function pause() {
    if (pending !== undefined) clock.cancel(pending);
    pending = undefined;
    const previous = active;
    active = undefined;
    previous?.abort();
  }

  function play(frame: number, count: number, fps: number) {
    if (!Number.isFinite(fps) || fps <= 0 || fps > 120) throw new RangeError("Invalid playback rate");
    pause();
    if (count <= 1) return;
    const restart = frame === count - 1;
    const first = restart ? 0 : frame;
    // On restart the initial frame is not on screen yet. Anchor elapsed
    // time to its request so a delayed first tick cannot skip it entirely.
    let start = restart ? undefined : clock.now();
    let shown = frame;
    active = new AbortController();
    const { signal } = active;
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
      else pending = clock.request(tick);
    }
    pending = clock.request(tick);
  }
  return { pause, play, get active() { return !!active; } };
}
