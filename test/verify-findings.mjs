// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { reportFixture } from "./report.mjs";

export async function verifyFindings(page) {
  await page.evaluate(async raw => {
    const { createViewer } = await import("./lib/viewer/index.mjs");
    const { decodeNifti, verifyFinding } = await import("./lib/geometry/index.mjs");
    const bytes = Uint8Array.from(raw);
    const node = document.body.appendChild(document.createElement("div"));
    const viewer = createViewer(node);
    const check = (condition, why) => { if (!condition) throw Error(why); };
    const ref = { id: "phantom", revision: "v1" };
    const note = "Synthetic <private> annotation";
    const point = { space: "storedVoxel", xyz: [1,2,3] };
    async function rejects(task, name) {
      const error = await task.then(() => null, cause => cause);
      check(error?.name === name && !error.message.includes(note), "Expected private " + name);
    }
    try {
      let preflight, captures = 0;
      viewer.on("preview", () => {
        try { viewer.captureFinding(ref, note); } catch { captures++; }
        preflight = rejects(viewer.restoreFinding(ref, {}), "Error");
      });
      await viewer.load(new Blob([bytes]));
      await preflight;
      check(captures === 1, "Cannot save or open a provisional measurement");
      viewer.setPosition(point);
      viewer.setDisplay({ layout: "lightbox", lightbox: { plane: "sagittal", first: 0, count: 3, step: 1 },
        window: [0,4000], zoom: 1.5, convention: "radiological", cursor: false, colorMap: "hot" });
      await viewer.setFrame(3);
      const finding = viewer.captureFinding(ref, note);
      const json = JSON.stringify(finding);
      check(finding.state.display.layout === "sagittal" && finding.state.worldMM.join() === "12,26,42" &&
        finding.value === 3321 && Object.isFrozen(finding.state.storedVoxel), "Base finding");
      const image = decodeNifti(bytes);
      check(verifyFinding(image, ref, JSON.parse(json)).value === 3321, "Independent verification");

      // A borrowed decoder can abort or move the cursor synchronously.
      // Interrupt both verification and a later read during painting.
      let interrupt, remaining;
      await viewer.load({ ...image, sample(position, frame) {
        if (frame === 3 && --remaining === 0) interrupt();
        return image.sample(position, frame);
      } });
      for (const [action, read, expected] of [
        ["verify", 1], ["draw", 2], ["edit during verification", 1, 0], ["edit during draw", 2, 3000]
      ]) {
        await viewer.reset();
        const pixels = () => Array.from(node.querySelectorAll("canvas"), c =>
          c.toDataURL() + c.getAttribute("aria-description")).join();
        const before = pixels(), seen = [], stop = new AbortController();
        const unsubscribe = viewer.on("selection", s => seen.push(s.value));
        remaining = read;
        let edited;
        interrupt = () => {
          if (expected === undefined) return stop.abort();
          viewer.setPosition({ space: "storedVoxel", xyz: [0, 0, 0] });
          edited = pixels();
        };
        await rejects(viewer.restoreFinding(ref, finding, { signal: stop.signal }), "AbortError");
        unsubscribe();
        check(remaining <= 0, "Missed " + action + " callback");
        if (expected !== undefined) {
          check(seen.join() === String(expected) && viewer.selection.value === expected &&
            pixels() === edited, "Overwrote a newer cursor on " + action);
        } else {
          check(!seen.length && viewer.selection.frame === 0 && viewer.selection.value === 232 && before === pixels(),
            "Interrupted " + action + " changed the visible measurement");
        }
      }

      // Replacing the image inside a decoder releases the previous grid.
      // The interrupted draw must not recreate canvases on that detached grid.
      const grid = node.querySelector(".brainbrowser-slices");
      let replacement;
      remaining = 2;
      interrupt = () => { replacement = viewer.load(image); };
      await rejects(viewer.restoreFinding(ref, finding), "AbortError");
      await replacement;
      check(!grid.isConnected && !grid.querySelector("canvas"), "Repainted a disposed slice view");

      // A one-frame reader must recover the previous frame on rejection,
      // including when a transfer has already displaced some visible pages.
      let reads = 0, gate;
      const reader = { size: bytes.length, async read(start, length) {
        reads++;
        if (gate && start === 1332) {
          gate.waiting.resolve();
          await gate.release.promise;
        }
        return bytes.slice(start, start + length);
      } };
      await viewer.load(reader, { mode: "paged", maxBytes: 422, chunkBytes: 70 });
      await viewer.reset();
      const published = [];
      const off = viewer.on("selection", current => published.push(current));
      const original = JSON.stringify(viewer.capture(ref)), priorReads = reads;
      const invalid = JSON.parse(json);
      invalid.state.grid.frames++;
      await rejects(viewer.restoreFinding(ref, invalid), "RangeError");
      await rejects(viewer.restoreFinding({ ...ref, revision: "v2" }, finding), "RangeError");
      await rejects(viewer.restoreFinding(ref, { ...finding, extra: note }), "TypeError");
      check(reads === priorReads, "Invalid record initiated a remote request");
      await rejects(viewer.restoreFinding(ref, { ...finding, value: 0 }), "RangeError");
      check(viewer.selection.value === 232 && !published.length &&
        JSON.stringify(viewer.capture(ref)) === original, "Unverified frame escaped");
      for (const edit of ["abort", "position", "replace", "none"]) {
        gate = { waiting: Promise.withResolvers(), release: Promise.withResolvers() };
        const stop = new AbortController();
        const input = JSON.parse(json);
        const pending = viewer.restoreFinding(ref, input, { signal: stop.signal });
        const result = edit === "none" ? pending : rejects(pending, "AbortError");
        await gate.waiting.promise;
        input.note = "changed";
        input.state.storedVoxel[0] = 0;
        if (edit === "abort") stop.abort();
        if (edit === "position") viewer.setPosition({ space: "storedVoxel", xyz: [2,2,0] });
        const replacement = edit === "replace" && viewer.setFrame(1);
        gate.release.resolve();
        const verified = await result;
        await replacement;
        if (edit === "none") {
          check(verified.note === note && Object.isFrozen(verified) &&
            JSON.stringify(viewer.captureFinding(ref, verified.note)) === json, "Portable finding round trip");
          check(viewer.display.layout === "sagittal" && viewer.display.colorMap === "gray" &&
            viewer.display.cursor && viewer.selection.value === 3321 && viewer.selection.origin === "restore",
            "Saved plane and neutral display");
        } else {
          const expected = { abort: 232, position: 22, replace: 1232 }[edit];
          check(viewer.selection.value === expected && published.every(p => p.frame !== 3), "Stale " + edit);
          await viewer.reset();
        }
      }
      check(!JSON.stringify(published).includes(note) && !node.textContent.includes(note), "Note leaked into the UI");
      off();

      // Hosts may reuse cursor coordinates for each call and supply private
      // fields on Location. Neither should travel with a published selection.
      const scratch = [0,0,0];
      const transform = structuredClone(image.transform);
      transform.privateNote = transform.sform.privateNote = note;
      const host = {
        ...image, dimensions: [...image.dimensions], transform,
        timing: { stepSeconds: 2, offsetSeconds: 0, privateNote: note },
        presentation: { window: [0, 4000], inverted: false, isPadding: () => false },
        locate(input) {
          const loc = image.locate(input);
          if (!loc.nearestStoredVoxel) return loc;
          scratch.splice(0, 3, ...loc.nearestStoredVoxel);
          return { ...loc, nearestStoredVoxel: scratch, storedVoxel: scratch, privateNote: note };
        }
      };
      await viewer.load(host);
      viewer.setPosition(point);
      const selected = viewer.selection;
      host.locate({ space: "storedVoxel", xyz: [4,5,2] });
      check(!("privateNote" in selected) && selected.storedVoxel.join() === "1,2,3" &&
        Object.isFrozen(selected.nearestStoredVoxel) && viewer.selection.value === 321,
        "Host location changed the published or selected voxel");
      const access = viewer.image, metadata = access.transform;
      check(viewer.timing === access.timing && viewer.sliceCounts === access.rasDimensions &&
        access.transform === metadata && !JSON.stringify(access).includes(note) &&
        Object.isFrozen(metadata.sform.matrix[0]) && Object.isFrozen(access.dimensions) &&
        Object.isFrozen(access.presentation.window), "Image metadata must be a private, stable copy");
      host.dimensions[0] = 99;
      transform.sform.matrix[0][3] = 70;
      host.presentation.window[1] = 50;
      check(access.dimensions[0] === 5 && metadata.sform.matrix[0][3] === 10 &&
        access.presentation.window[1] === 4000, "Borrowed metadata changed with host buffers");
      const padding = access.presentation.isPadding;
      await viewer.load(image);
      await rejects(Promise.resolve().then(() => access.transform), "InvalidStateError");
      await rejects(Promise.resolve().then(() => padding(point, 0)), "InvalidStateError");
    } finally {
      viewer.dispose();
      node.remove();
    }
  }, Array.from(reportFixture()));
  console.log("Findings passed private capture, paged verification, recovery, cancellation and mutable host coordinates");
}

export async function verifyFindingFiles(page, url) {
  const scan = Buffer.from(reportFixture());
  const note = "<em>Synthetic annotation</em>";
  const ready = () => page.waitForFunction(() => !document.getElementById("finding-toggle").disabled);
  async function load(name, buffer) {
    await page.setInputFiles("#local", { name, buffer, mimeType: "application/octet-stream" });
    await ready();
    assert.equal(await page.textContent("#frame-number"), "1 / 4");
    assert.equal(await page.inputValue("#finding-note"), "");
    await page.click("#finding-toggle");
  }
  async function reopen(buffer, ok) {
    await page.setInputFiles("#finding-file", { name: "check.json", mimeType: "application/json", buffer });
    await page.waitForFunction(() => document.getElementById("finding-cancel").hidden);
    assert.match(await page.textContent("#finding-status"), ok ? /^Verified/ : /^Cannot verify/);
    assert.equal(await page.inputValue("#finding-note"), ok ? note : "");
  }
  await page.goto(url + "viewer/");
  await ready();
  await load("private-scan.nii", scan);
  await page.selectOption("#layout", "axial");
  await page.selectOption("#convention", "radiological");
  await page.selectOption("#magnification", "1.5");
  await page.fill("#point", "1, 2, 3");
  await page.press("#point", "Enter");
  await page.locator("#time").press("End");
  await page.waitForFunction(() => document.getElementById("scalar").textContent === "Value 3321");
  await page.fill("#finding-note", note);
  const event = page.waitForEvent("download");
  await page.click("#finding-save");
  const download = await event;
  assert.equal(download.suggestedFilename(), "brainbrowser-finding.json");
  const bytes = Buffer.concat(await (await download.createReadStream()).toArray());
  assert(!bytes.includes("private-scan"));
  const saved = JSON.parse(bytes);
  const hash = bytes => createHash("sha256").update(bytes).digest();
  assert.deepEqual(saved.state.source, { id: "local", revision: "blocks-v1." + hash(hash(scan)).toString("hex") });
  assert.equal(saved.value, 3321);
  assert.equal(saved.note, note);
  await load("renamed.nii", scan);
  // Hold a file block before the first fingerprint completes. Changing
  // selection must not silently attach an old note to a different point.
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      Blob.prototype.arrayBuffer = read;
      await new Promise(resolve => { window.releaseBlock = resolve; });
      return read.call(this);
    };
  });
  await page.click("#finding-save");
  await page.waitForFunction(() => !!window.releaseBlock);
  await page.fill("#point", "2, 2, 2");
  await page.press("#point", "Enter");
  await page.evaluate(() => window.releaseBlock());
  assert.equal(await page.textContent("#finding-status"), "Cancelled.");
  await reopen(Buffer.alloc(32769), false);
  await reopen(Buffer.from(JSON.stringify({ ...saved, value: 100 })), false);
  assert.equal(await page.textContent("#frame-number"), "1 / 4");
  await reopen(bytes, true);
  assert.equal(await page.inputValue("#point"), "1, 2, 3");
  assert.equal(await page.inputValue("#volume"), "off");
  assert.equal(await page.inputValue("#layout"), "axial");
  assert.equal(await page.inputValue("#magnification"), "1.5");
  assert.equal(await page.inputValue("#convention"), "radiological");
  assert.equal(await page.textContent("#scalar"), "Value 3321");
  assert.equal(await page.locator("#finding-panel em").count(), 0);
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.locator("#time").press("Home");
  await page.waitForFunction(() => document.getElementById("frame-number").textContent === "1 / 4");
  assert.equal(await page.inputValue("#finding-note"), "");
  const changed = Buffer.from(scan);
  changed[352] ^= 1; // Another voxel, same grid, revision must still change.
  await load("renamed.nii", changed);
  await reopen(bytes, false);
  assert.equal(await page.textContent("#frame-number"), "1 / 4");
  console.log("Finding files passed local scan identity, renamed file, tampering and privacy checks");
}
