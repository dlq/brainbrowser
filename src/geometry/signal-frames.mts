// SPDX-License-Identifier: AGPL-3.0-or-later
// Direct and paged readers validate the limit before starting a probe.
// For a single sample choose frame zero. Otherwise include both endpoints.
// The product can exceed safe integer precision on a valid NIfTI-2 series.
export function* signalFrames(frames: number, limit: number) {
  const count = Math.min(frames, limit);
  const span = BigInt(frames - 1),
    intervals = BigInt(Math.max(1, count - 1));
  for (let n = 0; n < count; n++) {
    yield count === frames ? n : Number((BigInt(n) * span + intervals / 2n) / intervals);
  }
}
