// SPDX-License-Identifier: AGPL-3.0-or-later
// Compile against the installed viewer with no third-party type packages.
import { enCA, frCA } from "@brainbrowser/viewer/locales";
import { createViewerLanguage, viewerErrorCode, viewerErrorMessage, type ViewerMessages } from "@brainbrowser/viewer";
import { createViewer, createIndexedGzipReader, readScalarImage, type MghImage,
  type Finding, type Viewer, type GzipMember, type PlaybackMode, type PNGOptions } from "@brainbrowser/viewer";
import { decodeNifti, createGridSampler, measureVoxel, type RangeReader } from "@brainbrowser/viewer/geometry";
import { defaultSliceDisplay } from "@brainbrowser/viewer/slices";
import { faceOctant } from "@brainbrowser/viewer/volume3d";
import { createSurface, createLineSegments } from "@brainbrowser/viewer/surface";
if (typeof createSurface !== "function" || typeof createLineSegments !== "function") throw Error("Missing surface adapter");
if (defaultSliceDisplay.layout !== "three" || faceOctant([1,1,1]).zoom !== 1) throw Error("Bad entry");
export async function surfaceGeometry(scan: Blob) {
  const image: MghImage = await readScalarImage(scan, { format: "mgh" });
  return image.surfaceToWorld;
}
export async function read(instance: Viewer, source: RangeReader<AbortSignal>, members: GzipMember[], response: Response) {
  await instance.load(createIndexedGzipReader(source, members), { mode: "paged" });
  if (response.body) await instance.load(response.body, { compression: "gzip" });
}
export function open(instance: Viewer, url: URL) {
  return instance.load(async signal => {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.body) throw Error("Missing image body");
    return response.body;
  }, { compression: "gzip" });
}
export async function mount(element: HTMLElement, bytes: Uint8Array) {
  const custom: ViewerMessages = { ...enCA, volume: "3D rendering" };
  const language = createViewerLanguage("en-CA", custom);
  language.duration(1.75);
  language.dateTime(0, { timeZone: "UTC", timeStyle: "short" });
  const instance: Viewer = createViewer(element, { centerSpace: "rasVoxel", locale: "fr-CA", messages: frCA });
  instance.setLocale("en-CA", custom);
  instance.on("error", event => {
    viewerErrorMessage(event.code, custom);
    viewerErrorCode(event.cause);
    event.message.toString();
  });
  instance.on("selection", point => point.storedVoxel);
  instance.on("playback", ({ id, playing }) => {
    const active: boolean = playing;
    if (id > 0 && active !== instance.playing) throw Error("Stale playback state");
  });
  const image = decodeNifti(bytes);
  const ref = { id: "image", revision: "1" };
  const binding = { image, source: { id: "other", revision: "2" }, registration: "same-world" as const };
  const probe = createGridSampler(image, image, { ...binding, frame: 0, interpolation: "nearest" });
  await instance.load(image);
  const mode: PlaybackMode = "every-frame";
  instance.play(5, mode);
  instance.pause();
  const saved: Finding = instance.captureFinding(ref, "QC");
  await instance.restoreFinding(ref, JSON.parse(JSON.stringify(saved)), { signal: new AbortController().signal });
  if (instance.image) measureVoxel(instance.image, { space: "storedVoxel", xyz: [0,0,0] }, [0]);
  instance.setOverlay({ ...binding, frame: "linked", opacity: 0.5, volume: "tint", style: {
    kind: "scalar", colorMap: "hot", interpolation: "linear", window: [0, 255]
  } });
  if (instance.selection) probe(instance.selection.storedVoxel);
  await instance.restore(ref, instance.capture(ref), binding);
  instance.setOverlay(null);
  await instance.setVolume("alongside", { cutaway: [1,-1,1] });
  const settings: PNGOptions = { panels: "visible", maxSize: 1024, caption: ["Registered scan"] };
  const png: Blob = await instance.exportPNG(settings);
  if (!png.size) throw Error("Empty view");
  return instance.dispose;
}
