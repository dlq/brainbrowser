// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

const note = "Synthetic <QC> & follow-up";
const saved = '[data-view="saved"] canvas[data-plane="axial"]';
const comparison = '[data-view="comparison"] canvas[data-plane="axial"]';
const corruptions = [
  record => { record.state.source.revision = "v2"; },
  // Keep the landmark consistent with the edited affine. Only the live
  // image can tell us that this internally consistent grid is wrong.
  record => { record.state.grid.affine[0][3]++; record.state.worldMM[0]++; },
  record => { record.value++; },
  record => { record.state.extra = "unexpected"; }
];

async function checkLandmark(page, input) {
  const canvas = page.locator(saved);
  await canvas.waitFor();
  assert.ok(await page.locator("[data-note]").evaluate((element, text) =>
    element.textContent === text && element.childElementCount === 0, note));
  assert.deepEqual(await page.evaluate(() => {
    const { rasVoxel, storedVoxel, worldMM, frame, value } = review.current.saved.selection;
    return { rasVoxel, storedVoxel, worldMM, frame, value };
  }), { rasVoxel: [9, 17, 8], storedVoxel: [22, 17, 8], worldMM: [-76, -7.5, -12], frame: 7, value: 128 });
  assert.deepEqual(input.state.display, { layout: "axial", convention: "radiological", window: [0, 255], zoom: 1 });
  // Inside the selected voxel, clear of the two cursor strokes.
  assert.deepEqual(await canvas.evaluate(c =>
    [...c.getContext("2d").getImageData(312, 281, 1, 1).data]), [128, 128, 128, 255]);
  await page.locator(comparison).press("ArrowRight");
  assert.equal(await page.evaluate(() => review.current.comparison.selection.value), 129);
  const captured = await page.evaluate(() => review.current.capture());
  assert.ok(isDeepStrictEqual(captured, input), "Recaptured finding differs from the editor record");
}

async function checkCleared(page) {
  assert.ok(await page.evaluate(marker => !review.current &&
    !document.querySelector("[data-note],canvas") && !document.body.textContent.includes(marker), note));
}

export function reviewCheck() {
  let editorRecord, corrupt, revoked = false;
  const denials = [];
  return {
    active: false,
    expectedDenial(event) {
      return revoked && /404/.test(event.text()) && event.location().url.includes("/userfiles/6/review/");
    },
    artifact(path, { status, bytes, contentType, cache }) {
      assert.match(path, /^\/userfiles\/6\/review\/(image|record)$/);
      assert.match(cache, /no-store/);
      const headers = { "Cache-Control": cache };
      if (revoked) {
        assert.equal(status, 404);
        assert.equal(bytes.length, 0);
        denials.push(path);
        return { status, headers, body: "" };
      }
      assert.equal(status, 200);
      let body = Buffer.from(bytes, "base64");
      if (path.endsWith("/record")) {
        assert.equal(contentType, "application/json");
        const input = JSON.parse(body);
        editorRecord ??= input;
        if (corrupt) {
          // Mutate only the intercepted response. Leave the export intact.
          corrupt(input);
          body = Buffer.from(JSON.stringify(input));
        }
      } else assert.equal(contentType, "application/octet-stream");
      return { status, headers, contentType, body };
    },
    async verify(page, base, send) {
      this.active = true;
      await page.goto(base);
      await page.getByRole("button", { name: "Open finding" }).click();
      const refresh = () => page.getByRole("button", { name: "Refresh finding" }).click();
      const settled = n => page.waitForFunction(count => review.settled === count, n);
      await page.locator('[data-status="ready"]').waitFor();
      await checkLandmark(page, editorRecord);

      for (const [index, mutate] of corruptions.entries()) {
        corrupt = mutate;
        await refresh();
        await settled(index + 2);
        await checkCleared(page);
        assert.equal(await page.evaluate(() => review.published), 1);
      }
      corrupt = null;
      await refresh();
      await page.locator('[data-status="ready"]').waitFor();
      await checkLandmark(page, editorRecord);

      // Hold an already verified result across a second refresh. Revocation
      // must clear both views and prevent this older result from reappearing.
      await page.evaluate(() => {
        review.beforePublish = () => new Promise(resolve => { review.release = resolve; });
      });
      await refresh();
      await page.waitForFunction(() => !!review.release);
      await checkCleared(page);
      assert.deepEqual(await send({ command: "revoke" }), { revoked: true });
      revoked = true;
      await refresh();
      await page.locator('[data-status="unavailable"]').waitFor();
      await page.evaluate(() => review.release());
      await settled(corruptions.length + 4);
      await checkCleared(page);
      assert.deepEqual(denials.sort(), ["/userfiles/6/review/image", "/userfiles/6/review/record"]);
      await page.evaluate(() => review.stop());
      const totals = await page.evaluate(() => ({ published: review.published, disposed: review.disposed }));
      assert.deepEqual(totals, { published: 2, disposed: 2 * (corruptions.length + 3) });
      return { ...totals, rejected: corruptions.length, denied: denials.length };
    }
  };
}
