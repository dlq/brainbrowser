// SPDX-License-Identifier: AGPL-3.0-or-later
export interface PlaybackClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
}

export function playback(clock: PlaybackClock, move: (frame: number) => Promise<void>,
  report: (cause: unknown) => void) {
  let pending: number | undefined;
  let generation = 0;
  let active = false;
  function pause() {
    generation++;
    if (pending !== undefined) clock.cancel(pending);
    pending = undefined;
    active = false;
  }

  function play(frame: number, count: number, fps: number) {
    if (!Number.isFinite(fps) || fps <= 0 || fps > 120) throw new RangeError("Invalid playback rate");
    pause();
    if (count <= 1) return;
    const first = frame === count - 1 ? 0 : frame;
    const start = clock.now();
    const id = generation;
    let shown = frame;
    active = true;
    async function tick() {
      if (id !== generation) return;
      pending = undefined;
      // Derive the frame from elapsed time, including time spent on slow IO.
      const next = Math.min(count - 1, first + Math.floor((clock.now() - start) * fps / 1000));
      if (next !== shown) {
        try {
          await move(next);
        } catch (cause) {
          if (id === generation) { pause(); report(cause); }
          return;
        }
        if (id !== generation) return;
        shown = next;
      }
      if (next === count - 1) pause();
      else pending = clock.request(tick);
    }
    pending = clock.request(tick);
  }
  return { pause, play, get active() { return active; } };
}
