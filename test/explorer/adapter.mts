// SPDX-License-Identifier: AGPL-3.0-or-later
// Test-only replacement for the prototype's dynamic import. Its controls
// read synchronously, so borrow one fully decoded image for all queries.
import { createViewer, readScalarImage, type Point } from "../../vendor/viewer/index.mjs";
import type { ViewerAdapter } from "../../src/webview/viewerState.js";

export async function openBrainBrowser(bytes: ArrayBuffer, mount: HTMLElement): Promise<ViewerAdapter> {
  return (await openImage(bytes, mount)).adapter;
}

export async function openImage(bytes: ArrayBuffer, mount: HTMLElement) {
  const lifetime = new AbortController();
  const viewer = createViewer(mount, { centerSpace: "rasVoxel", display: { cursor: false, window: [0, 255] } });
  function close() {
    lifetime.abort();
    viewer.dispose();
  }
  window.addEventListener("pagehide", close, { once: true, signal: lifetime.signal });
  try {
    const image = await readScalarImage(new Uint8Array(bytes), { signal: lifetime.signal });
    const dimensions = image.rasDimensions;
    if (!dimensions) throw new Error("Host requires an unambiguous voxel orientation");
    function point(values: readonly number[]): Point {
      if (values.length !== 3) throw new Error("Expected three coordinates");
      return [values[0], values[1], values[2]];
    }
    await viewer.load(image);
    const adapter: ViewerAdapter = {
      frames: image.frames,
      dimensions: () => dimensions,
      coordinates() {
        const selection = viewer.selection;
        if (!selection?.rasVoxel) throw new Error("Selection unavailable");
        return { voxel: selection.rasVoxel, physical: selection.worldMM ?? undefined, units: "mm",
          transform: [image.transform.selected, ...image.transform.diagnostics].join(" ") };
      },
      physicalToVoxel(xyz) {
        const stored = image.locate({ space: "worldMM", xyz: point(xyz) }).nearestStoredVoxel;
        return stored ? image.locate({ space: "storedVoxel", xyz: stored }).rasVoxel ?? [] : [];
      },
      moveToVoxel(xyz) { viewer.setPosition({ space: "rasVoxel", xyz: point(xyz) }); },
      valueAt(xyz, frame) { return image.sample({ space: "rasVoxel", xyz: point(xyz) }, frame) ?? NaN; },
      selectFrame(index) { return viewer.setFrame(index); },
      onPositionChange(change) {
        viewer.on("selection", selected => { if (selected.origin === "position") change(); });
      }
    };
    return { adapter, viewer, image };
  } catch (error) {
    close();
    throw error;
  }
}
