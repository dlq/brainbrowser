// SPDX-License-Identifier: AGPL-3.0-or-later
import { abortReason, type CancellationSignal } from "./progressive.mjs";

/** Stop waiting even if the provider ignores abort. The host promise must
 * not retain the caller's signal, abort reason or staging buffers. A value
 * supplied after cancellation may still need to be released. */
export async function waitForInput<T>(
  signal: CancellationSignal,
  start: () => T | Promise<T>,
  releaseLate?: (value: T) => void | Promise<void>
): Promise<T> {
  if (signal.aborted) throw abortReason(signal);
  let stop!: () => void;
  let pending: Promise<T> | undefined;
  try {
    const value = await new Promise<T>((resolve, reject) => {
      stop = () => reject();
      signal.addEventListener("abort", stop);
      pending = Promise.resolve(start());
      pending.then(resolve, reject);
      // A provider can abort synchronously before returning its promise.
      if (signal.aborted) stop();
    });
    if (signal.aborted) throw abortReason(signal);
    return value;
  } catch (error) {
    if (!signal.aborted) throw error;
    if (pending && releaseLate) void pending.then(releaseLate).catch(ignoreCleanup);
    throw abortReason(signal);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

// Do not attach a cleanup closure that captures the abandoned reader.
export function ignoreCleanup() {}
