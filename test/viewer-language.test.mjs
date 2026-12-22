// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import test from "node:test";
import { createViewerLanguage } from "../build/viewer/index.mjs";
import { enCA, frCA } from "../build/viewer/locales.mjs";

const en = createViewerLanguage();
const fr = createViewerLanguage("fr-ca", frCA);

test("bundled viewer catalogues have complete, matching placeholders and immutable keys", () => {
  assert.equal(en.locale, "en-CA");
  assert.equal(fr.locale, "fr-CA");
  assert.deepEqual(Object.keys(frCA).sort(), Object.keys(enCA).sort());
  for (const pack of [enCA, frCA]) assert.ok(Object.isFrozen(pack));
  assert.throws(() => createViewerLanguage("en_CA"), RangeError);
  assert.throws(() => createViewerLanguage("fr-CA"), /messages/);
  const { lightbox, ...missing } = frCA;
  assert.ok(lightbox);
  for (const bad of [missing, { ...frCA, lightbox: " " }, { ...frCA, lightbox: 42 }]) {
    assert.throws(() => createViewerLanguage("fr", bad), /lightbox/);
  }
  for (const bad of ["missing", "{frame} {coordinates} {typo}", "{frame} {coordinates} {value} {"]) {
    assert.throws(() => createViewerLanguage("fr", { ...frCA, storedVoxel: bad }), /storedVoxel/);
  }
  assert.throws(() => createViewerLanguage("fr", { ...frCA, obsolete: "test" }), /obsolete/);
  assert.throws(() => en.text("storedVoxel", {}), /coordinates/);
  assert.throws(() => en.text("constructor"), /Unknown/);
});

test("custom catalogues can reorder and repeat values without changing the defaults", () => {
  const custom = { ...enCA, lightboxTile: "De {count}, {index} ({index})" };
  const es = createViewerLanguage("es", custom);
  custom.lightboxTile = "";
  const values = { index: 2, count: 9 };
  assert.equal(es.text("lightboxTile", values), "De 9, 2 (2)");
  assert.equal(en.text("lightboxTile", values), "Lightbox 2 of 9.");
  assert.equal(fr.text("lightboxTile", values), "Mosaïque, coupe 2 sur 9.");
  assert.equal(en.text("axialSlice", { slice: "$&" }), "axial slice $&.");
});

test("displayed scientific measurements round-trip without rounding or grouping", () => {
  for (const value of [7 * Math.PI * 1e-9, 1e-22, -3.125, 0, 88888.123456789, 1e21, Number.MIN_VALUE, Number.MAX_VALUE]) {
    assert.equal(en.number(value), String(value));
    assert.equal(fr.number(value), String(value).replace(".", ","));
    assert.equal(Number(fr.number(value).replace(",", ".")), value);
  }
  assert.equal(fr.number(NaN), frCA.unavailable);
  assert.equal(en.list([12345, -5.5, 3]), "12345, -5.5, 3");
  assert.equal(fr.list([12345, -5.5, 3]), "12345; -5,5; 3");
  assert.equal(createViewerLanguage("ar-EG", enCA).direction, "rtl");
  assert.equal(createViewerLanguage("az-Arab", enCA).direction, "rtl");
  assert.equal(createViewerLanguage("az-Latn", enCA).direction, "ltr");
});

test("elapsed acquisition seconds never wrap at midnight or lose small offsets", () => {
  assert.equal(en.duration(2.5), "2.5 s");
  assert.equal(fr.duration(2.5), "2,5\u00a0s");
  assert.equal(fr.duration(86400.25), "86400,25\u00a0s");
  assert.equal(fr.duration(-0.0000001), "-1e-7\u00a0s");
  assert.equal(fr.duration(NaN), frCA.unavailable);
});

test("localized dates and clock times require an explicit zone and a real instant", () => {
  const midnight = new Date("2025-01-01T00:15:00Z");
  const toronto = { timeZone: "America/Toronto" };
  for (const language of [en, fr]) {
    for (const options of [{ dateStyle: "full" }, { timeStyle: "short", hour12: false },
      { dateStyle: "medium", timeStyle: "short" }]) {
      const format = { ...toronto, ...options };
      assert.equal(language.dateTime(midnight, format), new Intl.DateTimeFormat(language.locale, format).format(midnight));
      assert.equal(language.dateTime(+midnight, format), language.dateTime(midnight, format));
    }
    assert.equal(language.dateTime(midnight, { ...toronto, year: "numeric" }), "2024");
    assert.equal(language.dateTime(midnight, { timeZone: "UTC", year: "numeric" }), "2025");
  }
  const clock = { ...toronto, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  assert.equal(en.dateTime(Date.parse("2025-03-09T06:59:00Z"), clock), "01:59");
  assert.equal(en.dateTime(Date.parse("2025-03-09T07:00:00Z"), clock), "03:00");
  assert.throws(() => fr.dateTime(midnight, { dateStyle: "short" }), /time zone/);
  assert.throws(() => en.dateTime(midnight, { timeZone: "Somewhere" }), RangeError);
  assert.throws(() => fr.dateTime(new Date(NaN), toronto), RangeError);
  assert.throws(() => fr.dateTime("2025-01-01", toronto), TypeError);
});

test("French spoken indices distinguish frame 4 from zero-based index 3", () => {
  assert.equal(fr.text("storedVoxel", { coordinates: fr.list([25, 24, 24]), frame: 3, value: 192 }),
    "Voxel de stockage 25; 24; 24. Indice de l’image 3. Valeur 192.");
  assert.equal(fr.text("overlayVoxel", { frame: 0, value: 1 }),
    "Indice de l’image superposée 0. Valeur 1.");
});
