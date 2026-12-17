// SPDX-License-Identifier: AGPL-3.0-or-later
// Test-only binding shared by the prototype and the native imaging panel.
import { createViewer, type Viewer, type Point } from "../../vendor/viewer/index.mjs";
import type { ViewerAdapter } from "../../src/webview/viewerState.js";

export async function openBrainBrowser(bytes: ArrayBuffer, mount: HTMLElement): Promise<ViewerAdapter> {
  const lifetime = new AbortController();
  const viewer = createViewer(mount, { centerSpace: "rasVoxel", display: { cursor: false, window: [0, 255] } });
  function close() {
    lifetime.abort();
    viewer.dispose();
  }
  window.addEventListener("pagehide", close, { once: true, signal: lifetime.signal });
  try {
    await viewer.load(new Uint8Array(bytes), { signal: lifetime.signal, maxPreviewBytes: 0 });
    return navigation(viewer);
  } catch (error) {
    close();
    throw error;
  }
}

export function navigation(viewer: Viewer): ViewerAdapter {
  const image = viewer.image;
  if (!image) throw new Error("Missing image");
  const dimensions = image.rasDimensions;
  if (!dimensions) throw new Error("Host requires an unambiguous voxel orientation");
  function point(values: readonly number[]): Point {
    if (values.length !== 3) throw new Error("Expected three coordinates");
    return [values[0], values[1], values[2]];
  }
  return {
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
}
