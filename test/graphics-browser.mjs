// SPDX-License-Identifier: AGPL-3.0-or-later
import playwright from "playwright";

// An opt-in hardware trial must fail if Chromium substitutes its software
// renderer. Keep diagnostics separate from benchmark JSON on stdout.
export async function launchGraphicsBrowser(engine) {
  const options = { headless: process.env.BB_HEADED !== "1" };
  if (process.env.BB_REQUIRE_METAL !== "1") return playwright[engine].launch(options);
  if (engine !== "chromium" || process.platform !== "darwin") {
    throw Error("BB_REQUIRE_METAL requires Chromium on macOS");
  }
  const browser = await playwright.chromium.launch({ ...options, args: ["--enable-gpu", "--use-angle=metal"] });
  try {
    const page = await browser.newPage();
    const renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    });
    await page.close();
    validateMetal(renderer);
    const session = await browser.newBrowserCDPSession();
    const { gpu } = await session.send("SystemInfo.getInfo");
    await session.detach();
    const device = gpu.devices.find(d => d.deviceString.includes("ANGLE Metal Renderer"));
    if (!device) throw Error("Metal device unavailable in Chromium diagnostics");
    console.error("Verified WebGL2 device", device.deviceString, device.driverVendor, device.driverVersion);
    return browser;
  } catch (error) {
    await browser.close();
    throw error;
  }
}

export function validateMetal(renderer) {
  if (process.env.BB_REQUIRE_METAL === "1" &&
      (!/ANGLE Metal Renderer: (Apple|AMD|Intel|NVIDIA)/i.test(renderer) || /SwiftShader|software/i.test(renderer))) {
    throw Error("Expected a Metal device, received " + renderer);
  }
}
