const { join } = require("node:path");
const phantom = require("./phantom.cjs");

// This previous position would fit perfectly into the gap at slice 1.
const oldPosition = [0x20, 0x32, "DS", "10\\20\\34"];
const history = [
  [0x18, 0x86, "IS", 2], oldPosition, [0x20, 0x100, "IS", 3],
  [0x28, 0x120, "SS", 1000], [0x28, 0x1050, "DS", 1000], [0x28, 0x1051, "DS", 10],
  [0x28, 0x1052, "DS", -7], [0x28, 0x1053, "DS", 3]
];

// Expected order and signs describe how stored columns, rows and slices
// map to RAS. The oracle below evaluates each absolute point independently.
const cases = {
  single: { axes: "xyz", signs: "--+" },
  axial: { axes: "xyz", signs: "--+", mr: true, history },
  signed: { axes: "xyz", signs: "--+", signed: true },
  scaled: { axes: "xyz", signs: "--+", scaled: true },
  sagittal: { axes: "yzx", signs: "-+-", sagittal: true },
  coronal: {
    axes: "xzy", signs: "-++",
    orientation: [1, 0, 0, 0, 0, 1],
    position: k => [10, 20 - 4 * k, 30]
  },
  oblique: {
    axes: "xyz", signs: "--+",
    orientation: [0.8, 0.6, 0, -0.48, 0.64, 0.6],
    position: k => [10 + 1.44 * k, 20 - 1.92 * k, 30 + 3.2 * k]
  },
  reflected: {
    axes: "xyz", signs: "+--",
    orientation: [-1, 0, 0, 0, 1, 0],
    position: k => [10, 20, 30 - 4 * k]
  },
  inPlaneSwap: {
    axes: "yxz", signs: "---",
    orientation: [0, 1, 0, 1, 0, 0],
    position: k => [10, 20, 30 - 4 * k]
  }
};

const invalid = {
  duplicate: { position: [10, 20, 30] },
  irregular: { position: [10, 20, 36] },
  tilted: { position: [11, 20, 34] },
  rows: { rows: 5 },
  columns: { columns: 7 },
  rowSpacing: { spacing: [4, 2] },
  columnSpacing: { spacing: [3, 5] },
  zeroSpacing: { spacing: [0, 2] },
  nonunit: { orientation: [1.1, 0, 0, 0, 1, 0] },
  inconsistent: { orientation: [-1, 0, 0, 0, 1, 0] },
  degenerate: { orientation: [1, 0, 0, 1, 0, 0] },
  missing: { position: [] },
  historicalOnly: { position: null, history: [oldPosition] },
  multiframe: { frames: 2 }
};

async function verifyVolume({ name, input, axes, signs, invalid }) {
  const files = input.map((bytes, i) => new File([new Uint8Array(bytes)], i + ".dcm"));
  const loader = BrainBrowser.VolumeViewer.volume_loaders.dicom;
  let timer;
  let volume;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("DICOM loader timed out")), 5000);
    });
    volume = await Promise.race([
      loader({ dicom_file: files.length === 1 ? files[0] : files }),
      timeout
    ]);
  } catch (error) {
    if (invalid && error.code === "DICOM_GEOMETRY") return 0;
    throw new Error(name + ": " + error.message);
  } finally {
    clearTimeout(timer);
  }
  if (invalid) throw new Error(name + ": expected geometry rejection");

  const sizes = [5, 7, files.length];
  const order = volume.header.order;
  if (order.map(axis => axis[0]).join("") !== axes ||
      order.some((axis, n) => volume.header[axis].space_length !== sizes[n])) {
    throw new Error(name + ": wrong axis order or dimensions");
  }

  function expectedRAS(i, j, k) {
    switch (name) {
      case "sagittal": return [-10 - 4*k, -20 - 2*i, 30 + 3*j];
      case "coronal": return [-10 - 2*i, -20 + 4*k, 30 + 3*j];
      case "oblique": return [
        -10 - 1.6*i + 1.44*j - 1.44*k,
        -20 - 1.2*i - 1.92*j + 1.92*k,
         30 + 1.8*j + 3.2*k
      ];
      case "reflected": return [-10 + 2*i, -20 - 3*j, 30 - 4*k];
      case "inPlaneSwap": return [-10 - 3*j, -20 - 2*i, 30 - 4*k];
      default: return [-10 - 2*i, -20 - 3*j, 30 + 4*k];
    }
  }

  // Independently encode the same landmarks in NIfTI. Its file indices are
  // (row, reversed slice, column) to prevent aligned storage hiding a mistake.
  const sform = {
    axial: [[0, 0, -2, -10], [-3, 0, 0, -20], [0, -4, 0, 38]],
    sagittal: [[0, 4, 0, -18], [0, 0, -2, -20], [3, 0, 0, 30]],
    reflected: [[0, 0, 2, -10], [-3, 0, 0, -20], [0, 4, 0, 22]],
    oblique: [[1.44, 1.44, -1.6, -12.88], [-1.92, -1.92, -1.2, -16.16], [1.8, -3.2, 0, 36.4]]
  }[name];
  let nifti;
  if (sform) {
    const { createNiftiGeometry } = await import("https://geometry.test/geometry/nifti-volume.mjs");
    const bytes = window.niftiFixture([7, 3, 5], [3, 4, 2], 1, sform,
      (row, reverse, col) => 1000 + 100 * (2 - reverse) + 10 * row + col);
    const decoded = await new Promise(resolve =>
      BrainBrowser.VolumeViewer.volume_loaders.nifti1({ nii_source: bytes }, resolve));
    nifti = createNiftiGeometry(decoded);
  }

  let count = 0, paired = 0;
  for (let k = 0; k < files.length; k++) {
    for (let j = 0; j < 7; j++) {
      for (let i = 0; i < 5; i++) {
        const indices = [i, j, k];
        const label = name + " at " + indices.join(",");
        const mm = expectedRAS(i, j, k);
        const { x, y, z } = volume.voxelToWorld(i, j, k);
        const back = volume.worldToVoxel(...mm);
        if (![x, y, z].every((v, n) => Math.abs(v - mm[n]) < 1e-6) ||
            back.i !== i || back.j !== j || back.k !== k) {
          throw new Error(label + ": incorrect patient transform, expected RAS " + mm.join(","));
        }
        const raw = (name === "signed" ? -1000 : 1000) + 100*k + 10*j + i;
        const expected = name === "scaled" ? 2 * raw - 7 : raw;
        if (nifti) {
          const stored = { space: "storedVoxel", xyz: [j, 2 - k, i] };
          const world = nifti.locate(stored).worldMM;
          if (!world || !world.every((v, n) => Math.abs(v - mm[n]) < 1e-5) ||
              nifti.sample({ space: "worldMM", xyz: [x, y, z] }) !== expected) {
            throw new Error(label + ": NIfTI and DICOM disagree at patient landmark");
          }
          paired++;
        }
        volume.setWorldCoords(...mm);
        if (volume.getIntensityValue() !== expected || volume.getIntensityValue(i, j, k) !== expected) {
          throw new Error(label + ": expected intensity " + expected);
        }

        // Reversed axes must agree on zero-based cursor positions and slice pixels.
        order.forEach((axis, n) => {
          const expectedIndex = signs[n] === "-" ? sizes[n] - 1 - indices[n] : indices[n];
          if (volume.position[axis] !== expectedIndex) throw new Error(label + ": wrong cursor " + axis);
          const slice = volume.slice(axis);
          const col = volume.position[slice.width_space.name];
          const row = slice.height - 1 - volume.position[slice.height_space.name];
          if (slice.data[row * slice.width + col] !== expected) throw new Error(label + ": wrong slice " + axis);
        });
        count++;
      }
    }
  }
  return { count, paired };
}

async function verifyGrouping({ planes, invalid }) {
  const loader = BrainBrowser.VolumeViewer.volume_loaders.dicom;
  const buffers = planes.map(bytes => Uint8Array.from(bytes).buffer);
  const parse = buffer => daikon.Series.parseImage(new DataView(buffer));
  const images = buffers.map(buffer => Object.freeze(parse(buffer)));
  const groups = [[0, 2], [1, 3], [4], [5], [6, 7], [8], [9, 10]];
  async function reject(dicom_source) {
    try {
      await loader({ dicom_source });
    } catch (error) {
      if (error.code === "DICOM_SERIES") return;
      throw error;
    }
    throw new Error("DICOM accepted ambiguous or malformed group identifiers");
  }
  // Adjacent slices with different echo lists would otherwise fit perfectly.
  await reject(buffers.slice(0, 2));
  // Same study, series and grid, but different frames of reference.
  await reject([buffers[6], buffers[9]]);
  await reject({ images: [images[6], images[9]] });
  for (const dicom_source of [buffers, { images }]) {
    for (const [group, indices] of groups.entries()) {
      const volume = await loader({ dicom_source, selectSeries(choices) {
        if (JSON.stringify(choices) !== JSON.stringify(groups)) throw new Error("Wrong DICOM groups");
        return group;
      } });
      if (volume.data.length !== 35 * indices.length) throw new Error("Wrong DICOM group size");
      for (let k = 0; k < indices.length; k++) {
        const expected = 1000 * (group + 1) + 100 * k + 64;
        if (volume.getIntensityValue(4, 6, k) !== expected) throw new Error("Wrong DICOM group sample");
      }
    }
  }
  for (const bytes of invalid) await reject(Uint8Array.from(bytes).buffer);
  const malformed = parse(buffers[0]);
  malformed.tags["00180086"].value = [1, NaN];
  await reject({ images: [malformed] });
  const ambiguous = parse(buffers[0]);
  ambiguous.tags["0020000E"].value.push("2.25.42");
  await reject({ images: [ambiguous] });
}

async function verifyInputs(buffers) {
  const [a, b, scaled, unsupported, shifted, timed, unsignedByte, signedByte, historical, unsignedWord, longUID] =
    buffers.map(bytes => new Uint8Array(bytes).buffer);
  const loader = BrainBrowser.VolumeViewer.volume_loaders.dicom;
  async function reject(description, code) {
    try {
      await loader(description);
    } catch (error) {
      if (error.code === code) return;
      throw error;
    }
    throw new Error("Expected " + code);
  }
  await reject({ dicom_source: [a, b] }, "DICOM_SERIES");
  await reject({ dicom_source: [b, a] }, "DICOM_SERIES");
  await reject({ dicom_source: [] }, "DICOM_INPUT");
  await reject({ dicom_source: { images: [{}] } }, "DICOM_INPUT");
  await reject({ dicom_source: longUID }, "DICOM_INPUT");
  await reject({ dicom_source: unsupported }, "DICOM_UNSUPPORTED");
  await reject({ dicom_source: shifted }, "DICOM_UNSUPPORTED");
  await reject({ dicom_source: [a, timed] }, "DICOM_SERIES");
  await reject({ dicom_source: a, maxBytes: 0 }, "DICOM_LIMIT");
  const noStudy = daikon.Series.parseImage(new DataView(a));
  delete noStudy.tags["0020000D"];
  await reject({ dicom_source: { images: [noStudy] } }, "DICOM_SERIES");
  // A long parse must yield before sorting, even for in-memory files.
  const parsing = new AbortController();
  setTimeout(() => parsing.abort(), 0);
  await reject({ dicom_source: Array(33).fill(a), signal: parsing.signal }, "DICOM_ABORTED");
  // Daikon exposes prior attributes through getters when a current tag is absent.
  const parsed = Object.freeze(daikon.Series.parseImage(new DataView(historical)));
  const current = await loader({ dicom_source: { images: [parsed] } });
  if (current.getIntensityValue(0, 0, 0) !== 1000 || current.getIntensityValue(1, 0, 0) !== 1001 ||
      current.dicom.window !== null || parsed.getDataScaleSlope() !== 3 || parsed.getEchoNumber() !== 2) {
    throw new Error("Historical attributes affected the volume or changed on the host image");
  }
  const trimmed = daikon.Series.parseImage(new DataView(historical));
  delete trimmed.tagsFlat;
  const sample = await loader({ dicom_source: { images: [Object.freeze(trimmed)] } });
  if (sample.getIntensityValue(1, 0, 0) !== 1001) throw new Error("Missing optional flattened tag cache");
  for (const [source, base] of [[unsignedByte, 180], [signedByte, -40]]) {
    const volume = await loader({ dicom_source: source });
    if (volume.data.length !== 35 || volume.getIntensityValue(0, 0, 0) !== base ||
        volume.getIntensityValue(4, 6, 0) !== base + 64) {
      throw new Error("Incorrect 8-bit samples or odd-length padding");
    }
  }
  // A signed byte and an unsigned 16-bit plane cannot share either
  // signed or unsigned 16-bit output without wrapping at one end.
  const mixed = await loader({ dicom_source: [unsignedWord, signedByte] });
  if (!(mixed.data instanceof Int32Array) || mixed.getIntensityValue(0, 0, 0) !== -40 ||
      mixed.getIntensityValue(4, 6, 1) !== 65164) {
    throw new Error("Mixed DICOM pixel representations lost their range");
  }
  await reject({ dicom_source: a, maxBytes: a.byteLength - 1 }, "DICOM_LIMIT");
  const images = [daikon.Series.parseImage(new DataView(scaled))];
  await reject({ dicom_source: { images }, maxBytes: 5 * 7 * 8 - 1 }, "DICOM_LIMIT");
  let calls = 0;
  await loader({ dicom_source: scaled }, volume => {
    calls++;
    if (volume.getIntensityValue(1, 2, 0) !== -1965) {
      throw new Error("Expected sign extension before linear scaling");
    }
  });
  if (calls !== 1) throw new Error("DICOM callback did not run exactly once");

  // Only the bundled page includes the full panel and loading modules.
  if (BrainBrowser.VolumeViewer.modules.loading) {
    const root = document.body.appendChild(document.createElement("div"));
    const viewer = await new Promise(resolve => BrainBrowser.VolumeViewer.start(root, resolve));
    const map = new File(["0 0 0\n1 1 1\n"], "grey.txt");
    let timer;
    try {
      const volume = await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("DICOM viewer retry timed out")), 5000);
        viewer.loadDefaultColorMapFromFile({ value: map.name, files: [map] }, "#ff0000", () => {
          viewer.loadVolume({
            type: "dicom", dicom_source: [a, b],
            onError(error) {
              if (error.code !== "DICOM_SERIES") return reject(error);
              viewer.loadVolume({ type: "dicom", dicom_source: a, onError: reject }, resolve);
            }
          }, () => reject(new Error("Mixed DICOM series loaded without selection")));
        });
      });
      if (viewer.volumes.length !== 1 || viewer.volumes[0] !== volume ||
          root.querySelectorAll("canvas").length !== 3 || volume.getIntensityValue() !== 1032) {
        throw new Error("DICOM retry lost its slot, panels or initial cursor");
      }
    } finally {
      clearTimeout(timer);
      viewer.dispose();
      root.remove();
    }
  }
}

module.exports = async function verifyDicom(page) {
  await page.addScriptTag({ path: require.resolve("daikon/release/current/daikon-min.js") });
  await page.addScriptTag({ path: join(__dirname, "../../src/plugins/dicom.js") });
  await page.evaluate(verifyGrouping, {
    planes: [
      [1, 1000, "1\\2", 3], [0, 2000, "1\\3", 3], [0, 1000, "+01\\02", "+03"],
      [1, 2000, "1\\3", 3], [0, 3000, "1", 3], [0, 4000, "1\\2", 4],
      [1, 5000], [0, 5000, "", ""], [0, 6000, undefined, 0]
    ].map(([k, base, echo, time]) => Array.from(phantom(k, { mr: true, base, echo, time })))
      .concat([0, 1].map(k => Array.from(phantom(k, { mr: true, base: 7000, frameOfReferenceUID: "2.25.42" })))),
    invalid: [
      { echo: "1\\2X" }, { echo: "0000000000001" }, { echo: "-2147483649" },
      { time: "1X" }, { time: "1\\2" }, { time: "2147483648" }
    ].map(fields => Array.from(phantom(0, { mr: true, ...fields })))
  });
  await require("./pilot.cjs")(page);
  await page.evaluate(verifyInputs,
    [phantom(0), phantom(1, { series: 2 }), phantom(0, { bits: 12, signed: true, scaled: true }),
      phantom(0, { photometric: "RGB" }), phantom(0, { bits: 12, highBit: 15 }),
      phantom(1, { time: 2 }), phantom(0, { allocated: 8, unsigned: true, base: 180 }),
      phantom(0, { allocated: 8, base: -40 }),
      phantom(0, { mr: true, history, transferSyntax: "1.2.840.10008.1.2" }),
      phantom(1, { unsigned: true, base: 65000 }), phantom(0, { transferSyntax: "1".repeat(65) })]
      .map(bytes => Array.from(bytes)));
  let points = 0, comparisons = 0;
  for (const [name, config] of Object.entries(cases)) {
    // Shuffle files and reverse Instance Numbers to test physical ordering.
    const input = (name === "single" ? [0] : [2, 0, 1]).map(k => Array.from(phantom(k, {
      ...config, descending: true, position: config.position?.(k),
      history: k === 0 ? config.history : undefined
    })));
    const { count, paired } = await page.evaluate(verifyVolume, { name, input, axes: config.axes, signs: config.signs });
    points += count;
    comparisons += paired;
  }
  if (comparisons !== 4 * 5 * 7 * 3) throw new Error("Missing DICOM and NIfTI landmark checks");
  for (const [name, config] of Object.entries(invalid)) {
    const input = [phantom(0), phantom(1, config), phantom(2)].map(bytes => Array.from(bytes));
    await page.evaluate(verifyVolume, { name, input, invalid: true });
  }
  console.log("DICOM", points, "patient-space samples,", comparisons, "NIfTI matches and",
    Object.keys(invalid).length, "geometry rejections passed");
};
