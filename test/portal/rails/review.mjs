// SPDX-License-Identifier: AGPL-3.0-or-later
// Synthetic plugin for the single-file Rails QC page. Keep the binding
// separate from the untrusted JSON returned by the record endpoint.
import { createViewer } from "./vendor/viewer/index.mjs";
import { watchPanels } from "./panels.mjs";

const source = { id: "phantom-reflected", revision: "v1" };
const review = window.review = { current: null, published: 0, settled: 0, disposed: 0 };

function mount(panel, lifetime) {
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Refresh finding";
  const slot = document.createElement("div");
  panel.replaceChildren(reload, slot);
  let active;

  async function refresh() {
    active?.abort();
    const owner = active = new AbortController();
    const { signal } = owner;
    slot.dataset.status = "loading";
    slot.replaceChildren();
    try {
      const fetchPart = part => fetch("/userfiles/6/review/" + part, { signal, cache: "no-store" });
      const [image, record] = await Promise.all([fetchPart("image"), fetchPart("record")]);
      const [buffer, text] = await Promise.all([image.arrayBuffer(), record.text()]);
      if (!image.ok || !record.ok) throw new Error("Unavailable");
      signal.throwIfAborted();

      // Keep canvases and note detached until the source, geometry,
      // selected frame and sampled scalar have all been checked.
      const bytes = new Uint8Array(buffer);
      const hosts = ["saved", "comparison"].map(name => {
        const host = document.createElement("div");
        host.dataset.view = name;
        return host;
      });
      const [saved, comparison] = hosts.map(host => {
        const viewer = createViewer(host);
        signal.addEventListener("abort", () => {
          viewer.dispose();
          review.disposed++;
        }, { once: true });
        return viewer;
      });
      await Promise.all([saved.load(bytes, { signal }), comparison.load(bytes, { signal })]);
      const finding = await saved.restoreFinding(source, JSON.parse(text));
      await comparison.restoreFinding(source, finding);
      if (review.beforePublish) await review.beforePublish();
      signal.throwIfAborted();
      const note = document.createElement("p");
      note.dataset.note = "";
      note.textContent = finding.note;
      review.current = { saved, comparison, capture: () => saved.captureFinding(source, note.textContent) };
      signal.addEventListener("abort", () => {
        review.current = null;
        slot.replaceChildren();
      }, { once: true });
      slot.replaceChildren(note, ...hosts);
      slot.dataset.status = "ready";
      review.published++;
    } catch {
      if (signal.aborted) return;
      owner.abort();
      slot.textContent = "Finding unavailable";
      slot.dataset.status = "unavailable";
    } finally {
      review.settled++;
    }
  }

  lifetime.addEventListener("abort", () => active?.abort(), { once: true });
  reload.addEventListener("click", refresh, { signal: lifetime });
  refresh();
}

review.stop = watchPanels(document.body, mount);
