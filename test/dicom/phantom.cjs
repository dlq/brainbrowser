// Minimal DICOM Part 10 parser fixtures, generated entirely in memory.
// These small datasets exercise the loader, not full modality conformance.
function encode(group, id, vr, value, implicit) {
  let data;
  if (Buffer.isBuffer(value)) {
    data = value;
  } else if (vr === "SS") {
    data = Buffer.alloc(2);
    data.writeInt16LE(value);
  } else if (vr === "US" || vr === "UL") {
    data = Buffer.alloc(vr === "US" ? 2 : 4);
    data.writeUIntLE(value, 0, data.length);
  } else {
    data = Buffer.from(String(value), "ascii");
    if (data.length % 2) data = Buffer.concat([data, Buffer.from([vr === "UI" ? 0 : 32])]);
  }

  const long = !implicit && (vr === "OB" || vr === "OW" || vr === "SQ");
  const tag = Buffer.alloc(long ? 12 : 8);
  tag.writeUInt16LE(group, 0);
  tag.writeUInt16LE(id, 2);
  if (implicit) tag.writeUInt32LE(data.length, 4);
  else {
    tag.write(vr, 4);
    tag.writeUIntLE(data.length, long ? 8 : 6, long ? 4 : 2);
  }
  return Buffer.concat([tag, data]);
}

function phantom(slice, options = {}) {
  const { sagittal, series = 1, scaled, descending, signed, position, orientation } = options;
  const syntax = options.transferSyntax ?? "1.2.840.10008.1.2.1";
  // Part 10 group 2 always uses explicit VR, even for an implicit VR dataset.
  const element = (group, id, vr, value) => encode(group, id, vr, value, group !== 2 && syntax === "1.2.840.10008.1.2");
  const sequence = (id, ...fields) =>
    element(0x0400, id, "SQ", encode(0xfffe, 0xe000, null, Buffer.concat(fields), true));
  const allocated = options.allocated ?? 16;
  const bits = options.bits ?? allocated;
  const base = options.base ?? (signed ? -1000 : 1000 * series);
  const uid = "2.25.154473825454133622542510213835185469967";
  const sopClass = options.sopClass ?? "1.2.840.10008.5.1.4.1.1." + (options.mr ? "4" : "2");
  const sop = uid + ".1." + series + "." + (slice + 1);
  const meta = Buffer.concat([
    element(2, 1, "OB", Buffer.from([0, 1])),
    element(2, 2, "UI", sopClass),
    element(2, 3, "UI", sop),
    element(2, 0x10, "UI", syntax),
    element(2, 0x12, "UI", uid + ".2")
  ]);
  const pos = position || (sagittal ? [10 + 4 * slice, 20, 30] : [10, 20, 30 + 4 * slice]);
  const cosines = orientation || (sagittal ? [0, 1, 0, 0, 0, 1] : [1, 0, 0, 0, 1, 0]);
  const width = allocated / 8;
  const length = 5 * 7 * width;
  const pixels = Buffer.alloc(length + length % 2);
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 5; col++) {
      const raw = base + 100 * slice + 10 * row + col;
      pixels.writeUIntLE(raw & (2 ** bits - 1), width * (5 * row + col), width);
    }
  }
  return Buffer.concat([
    Buffer.alloc(128), Buffer.from("DICM"), element(2, 0, "UL", meta.length), meta,
    element(8, 0x16, "UI", sopClass),
    element(8, 0x18, "UI", sop),
    element(8, 0x60, "CS", options.mr ? "MR" : "CT"),
    ...(options.thickness === null ? [] : [element(0x18, 0x50, "DS", options.thickness ?? 4)]),
    ...(options.echo === undefined ? [] : [element(0x18, 0x86, "IS", options.echo)]),
    ...(options.gap === null ? [] : [element(0x18, 0x88, "DS", options.gap ?? 4)]),
    element(0x20, 0x0d, "UI", uid + ".3"),
    element(0x20, 0x0e, "UI", uid + ".4." + series),
    element(0x20, 0x11, "IS", series),
    element(0x20, 0x13, "IS", descending ? 3 - slice : slice + 1),
    ...(position === null ? [] : [element(0x20, 0x32, "DS", pos.join("\\"))]),
    element(0x20, 0x37, "DS", cosines.join("\\")),
    element(0x20, 0x52, "UI", options.frameOfReferenceUID ?? uid + ".5"),
    ...(options.time === undefined ? [] : [element(0x20, 0x100, "IS", options.time)]),
    element(0x28, 2, "US", 1),
    element(0x28, 4, "CS", options.photometric ?? "MONOCHROME2"),
    ...(options.frames === undefined ? [] : [element(0x28, 8, "IS", options.frames)]),
    element(0x28, 0x10, "US", options.rows ?? 7),
    element(0x28, 0x11, "US", options.columns ?? 5),
    element(0x28, 0x30, "DS", (options.spacing ?? [3, 2]).join("\\")),
    element(0x28, 0x100, "US", allocated),
    element(0x28, 0x101, "US", bits),
    element(0x28, 0x102, "US", options.highBit ?? bits - 1),
    element(0x28, 0x103, "US", options.unsigned ? 0 : 1),
    ...(options.padding ?? []).map((n, i) =>
      element(0x28, 0x120 + i, options.paddingVR ?? (options.unsigned ? "US" : "SS"), n)),
    ...(options.window ? [element(0x28, 0x1050, "DS", options.window[0]),
      element(0x28, 0x1051, "DS", options.window[1])] : []),
    ...(options.mr ? [] : [element(0x28, 0x1052, "DS", options.intercept ?? (scaled ? -7 : 0)),
      element(0x28, 0x1053, "DS", options.slope ?? (scaled ? 2 : 1))]),
    ...(options.voi ? [element(0x28, 0x1056, "CS", options.voi)] : []),
    // Original Attributes Sequence records a previous version of the image.
    ...(options.history ? [sequence(0x0561,
      sequence(0x0550, ...options.history.map(field => element(...field))),
      element(0x0400, 0x0562, "DT", "20260101000000"),
      element(0x0400, 0x0563, "LO", "TESTONLY"),
      element(0x0400, 0x0564, "LO", "TESTONLY"),
      element(0x0400, 0x0565, "CS", "CORRECT"))] : []),
    ...(options.shape ? [element(0x2050, 0x20, "CS", options.shape)] : []),
    element(0x7fe0, 0x10, allocated === 8 ? "OB" : "OW", pixels.subarray(0, options.pixelBytes))
  ]);
}

module.exports = phantom;
