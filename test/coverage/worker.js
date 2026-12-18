// SPDX-License-Identifier: AGPL-3.0-or-later
// Added only to disposable browser workers. The viewer can terminate a
// worker immediately on reply, so send the counters before the result.
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  const send = self.postMessage.bind(self);
  self.postMessage = (...args) => {
    send({ __bbWorkerCoverage: globalThis.__coverage__ });
    return send(...args);
  };
}
