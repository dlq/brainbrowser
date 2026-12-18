// SPDX-License-Identifier: AGPL-3.0-or-later
import { reportFixture } from "./report.mjs";

// Simulate Play while a manual seek is loading, or change speed while a
// provider still owns a playback read. The provider may issue a new command
// synchronously on cancellation. No superseded clock may survive the call.
export async function verifyPlaybackControls(page) {
  await page.evaluate(async raw => {
    const { createViewer } = await import("./lib/viewer/index.mjs");
    const bytes = Uint8Array.from(raw);
    async function exercise(action, manual) {
      const node = document.body.appendChild(document.createElement("div"));
      const check = (ok, what) => { if (!ok) throw Error(action + ": " + what); };
      let now = 0, sequence = 0, stall = true, replacement;
      const tasks = new Map();
      const viewer = createViewer(node, { clock: {
        now: () => now,
        request(fn) { tasks.set(++sequence, fn); return sequence; },
        cancel(id) { tasks.delete(id); }
      } });
      const tick = async ms => {
        now = ms;
        const work = [...tasks.values()];
        tasks.clear();
        await Promise.all(work.map(run => run()));
      };
      const started = Promise.withResolvers(), gate = Promise.withResolvers();
      const source = { size: bytes.length, async read(offset, length, signal) {
        if (stall && offset === (manual ? 982 : 702)) {
          stall = false;
          signal.addEventListener("abort", () => {
            if (action === "dispose") viewer.dispose();
            if (action === "replace") replacement = viewer.load(bytes);
            if (action === "restart") viewer.play(2);
            if (action === "seek") replacement = viewer.setFrame(3);
          }, { once: true });
          started.resolve(signal);
          await gate.promise;
          if (action === "reject") throw Error("seek failed");
        }
        return bytes.slice(offset, offset + length);
      } };
      const events = [], frames = [], stale = [], errors = [];
      viewer.on("error", event => errors.push(event.stage));
      viewer.on("playback", event => {
        if (!Object.isFrozen(event) || event.playing !== viewer.playing) stale.push(event);
        events.push([event.id, event.playing]);
      });
      const off = viewer.on("playback", () => stale.push("unsubscribed"));
      off();
      try {
        await viewer.load(source, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
        viewer.on("selection", event => frames.push(event.frame));
        if (!manual) viewer.play(5, "every-frame");
        const pending = manual ? viewer.setFrame(2).catch(error => error.message) : tick(220);
        const signal = await started.promise;
        if (manual) {
          viewer.play(); // Default to 5 fps starting when the seek settles.
          // The clock must not preempt the requested frame or count read time.
          await tick(1500);
          check(!signal.aborted && viewer.playing && !tasks.size, "preempted pending seek");
          if (action === "pause") viewer.pause();
        } else {
          viewer.play(10);
          check(signal.aborted, "old playback request still active");
        }
        gate.resolve();
        const result = await pending;
        await replacement;
        await Promise.resolve();
        check(!errors.length && !stale.length, "stale event or reported error");
        if (manual) {
          if (action === "reject") {
            check(result === "seek failed" && viewer.selection.frame === 0, "failed seek recovery");
          } else {
            check(frames.join() === "2", "initial seek");
            await tick(1699);
            check(viewer.selection.frame === 2, "seek time counted as playback");
            await tick(1700);
            check(frames.join() === (action === "pause" ? "2" : "2,3"), "played from stale frame");
          }
        } else if (action === "restart") {
          check(tasks.size === 1 && viewer.playing, "duplicate clock");
          await tick(719);
          check(viewer.selection.frame === 0, "wrong playback rate");
          await tick(720);
          check(frames.join() === "1", "lost provider restart");
          viewer.pause();
        } else {
          const expected = { dispose: undefined, replace: 0, seek: 3 };
          check(viewer.selection?.frame === expected[action], "lost newer command");
        }
        await Promise.resolve();
        check(!tasks.size && !viewer.playing && !stale.length, "playback still active");
        const expected = action === "dispose" ? [[1, true]] : [[1, true], [action === "replace" ? 2 : 1, false]];
        check(JSON.stringify(events) === JSON.stringify(expected), "playback events " + JSON.stringify(events));
      } finally {
        gate.resolve();
        viewer.dispose();
        node.remove();
      }
    }
    for (const action of ["forward", "pause", "reject", "dispose", "replace", "restart", "seek"]) {
      let deadline;
      try {
        await Promise.race([exercise(action, ["forward", "pause", "reject"].includes(action)),
          new Promise((_, reject) => { deadline = setTimeout(() => reject(Error("Blocked " + action)), 5000); })]);
      } finally { clearTimeout(deadline); }
    }
  }, [...reportFixture()]);
  console.log("Playback control events passed delayed seeks, natural completion and reentrant speed changes");
}
