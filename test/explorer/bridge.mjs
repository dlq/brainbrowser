// SPDX-License-Identifier: AGPL-3.0-or-later
// Two same-origin documents represent the sidebar and renderer webviews.
// Route their messages in memory and never read workspace files.
import { viewerFixture } from "./src/test/viewerFixture.js";

const child = window !== parent;
if (child) {
  const { port1, port2 } = new MessageChannel();
  parent.postMessage("bind", location.origin, [port2]);
  window.acquireVsCodeApi = () => ({ postMessage: message => port1.postMessage(message) });
  await import(location.pathname === "/control" ? "./src/webview/niftiClient.js" : "./prototype/web/native.mjs");
} else {
  const iframe = document.querySelector("iframe");
  const relay = message => iframe.contentWindow.postMessage(message, location.origin);
  const name = "Synthetic fMRI";
  let bytes = viewerFixture(8);
  // A negative x step gives the reference's reflected case.
  new DataView(bytes).setFloat32(280, -2, true);
  window.acquireVsCodeApi = () => ({ postMessage(message) {
    if (message.type === "control" && message.target === "fixture") {
      relay({ type: "imageControl", control: message.control });
    }
  } });
  window.addEventListener("message", ({ origin, source, data, ports }) => {
    if (origin === location.origin && source === iframe.contentWindow && data === "bind") {
      ports[0].onmessage = ({ data }) => receive(data);
      window.addEventListener("pagehide", () => ports[0].close(), { once: true });
    }
  });
  function receive(result) {
    if (result === "readNiftiChunk") {
      relay(bytes ? { type: "niftiChunk", bytes } : { type: "niftiEnd" });
      bytes = null;
    } else if (result?.type === "imageState") {
      const { signal, ...state } = result;
      window.state = state;
      if ("clipPlanes" in result) window.inspection = result;
      if (signal) window.trace = signal;
      postMessage({ type: "image", image: { name, target: "fixture", state, signal,
        context: "", source: "", metadata: [], metadataStatus: "", related: [] } }, location.origin);
    } else if (result?.type === "session") {
      window.inspection = result.state;
    } else if (result?.type === "saveScreenshot") {
      relay({ type: "captureScreenshot", request: "fixture", imageName: name });
    } else if (result?.type === "screenshotCaptured" && result.request === "fixture") {
      window.capture = result.bytes;
      relay({ type: "screenshotStatus", text: "Saved in memory" });
    }
  }
  await import("./src/webview/imageViewClient.js");
  iframe.src = location.pathname === "/sidebar-control" ? "/control" : "/viewer";
}
