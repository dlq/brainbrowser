// SPDX-License-Identifier: AGPL-3.0-or-later
// Awaiting an immediately fulfilled promise only runs more microtasks.
// Give host input and abort timers a turn during long sequences of reads.
// Each serial producer owns one counter and at most one pending timer.
export function hostTurns() {
  const host = globalThis as typeof globalThis & {
    setTimeout(callback: () => void, ms: number): unknown;
    clearTimeout(id: unknown): void;
  };
  let count = 0;
  let resume: (() => void) | undefined;
  function check() {
    if (++count < 1024) return;
    count = 0;
    if (typeof host.setTimeout !== "function" || typeof host.clearTimeout !== "function") return;
    return new Promise<void>(resolve => {
      const id = host.setTimeout(finish, 0);
      function finish() {
        resume = undefined;
        resolve();
      }
      resume = () => {
        host.clearTimeout(id);
        finish();
      };
    });
  }
  return { check, cancel: () => resume?.() };
}
