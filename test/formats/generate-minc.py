# SPDX-License-Identifier: AGPL-3.0-or-later
"""Regenerate the synthetic MINC fixtures and cross-check with NiBabel.

Python 3.14, numpy 2.5.5, h5py 3.16.0, scipy 1.18.1 and nibabel 5.5.0.
No external images. Run only to refresh these fixtures, never during CI.
"""
from io import BytesIO
from pathlib import Path

import h5py
import nibabel as nib
import numpy as np
from scipy.io import netcdf_file

ROOT = Path(__file__).resolve().parent
AXES = {"zspace": (2, 30, 4), "yspace": (3, -20, 3), "xspace": (4, 11, -2)}
# Both extremes and ten interior values, all exact fifteenths of the range.
RAMP = np.arange(12).reshape(3, 4)
RAMP[-1, -1] = 15
VALUES = np.stack((RAMP - 5, 10 + 2 * RAMP))
DOUBLES = VALUES.astype(np.float64)
DOUBLES[0, 0, :2] = [1 + 2.0**-40, 1]
DOUBLES[1, -1, -1] = 2.0**140
# Signed integers with two calibration intervals and out-of-range codes.
CODES = np.stack([2 * RAMP - 6] * 2).astype(np.int32)
MINIMA = np.array([-(2.0**30), 2.0**30])
CALIBRATED = MINIMA[:, None, None] + np.clip(RAMP - 1, 0, 8) / 2


def raw(dtype):
    limits = np.iinfo(dtype)
    values = limits.min + RAMP * ((limits.max - limits.min) // 15)
    return np.stack((values, values)).astype(dtype)


def image_group(f, big_start=False, pyramid=False):
    root = f.create_group("minc-2.0")
    root.create_group("info")
    dims = root.create_group("dimensions")
    for name, (size, start, step) in AXES.items():
        axis = dims.create_dataset(name, data=np.int32(0), track_times=False)
        axis.attrs["length"] = np.uint32(size)
        axis.attrs.create("start", start, dtype=">f8" if big_start else np.float64)
        axis.attrs["step"] = np.float64(step)
    if pyramid:
        # Deliberately write the low-resolution level first.
        levels = root.create_group("image", track_order=True)
        low = levels.create_group("1")
        preview = low.create_dataset("image", data=np.array([[[0, 1]]], dtype=np.uint8),
                                     compression="gzip")
        preview.attrs["dimorder"] = np.bytes_(",".join(AXES))
        low.create_dataset("image-min", data=np.float64(0))
        low.create_dataset("image-max", data=np.float64(1))
        return levels.create_group("0")
    return root.create_group("image/0")


def minc2(path, samples, calibrated, *, chunked=False, dense=None):
    with h5py.File(path, "w", libver="v108" if dense else "earliest") as f:
        group = image_group(f, big_start=chunked)
        if dense == "links":
            # 25 links fit the first heap block, leaving 16 zero bytes.
            # The final link starts a second block.
            info = f["minc-2.0/info"]
            for j in range(26):
                info.create_dataset(f"entry{j:03}", data=np.int32(j), track_times=False)
        # Vary the byte order independently of the container and test
        # two int16 bounds followed by four bytes of attribute padding.
        if chunked:
            samples = samples.astype(">i4")
        layout = {"chunks": (2, 2, 3), "compression": "gzip"} if chunked else {}
        image = group.create_dataset("image", data=samples, track_times=False,
                                     track_order=dense == "attributes", **layout)
        # A fixed-width string this large forces a separate huge-object
        # index. Its value is required to interpret the image.
        image.attrs.create("dimorder", np.bytes_(",".join(AXES)), dtype="S4096" if dense == "attributes" else None)
        if calibrated:
            image.attrs["valid_range"] = np.array([-4, 12], dtype=">i2" if chunked else np.float64)
        if dense == "attributes":
            # Each attribute index has room for 29 records per leaf. The
            # 30th forces a split with critical metadata in the children.
            for dataset in (f["minc-2.0/dimensions/xspace"], image):
                for j in range(30 - len(dataset.attrs)):
                    dataset.attrs[f"entry{j:03}"] = np.int32(j)
        for key, data in scale_tables(calibrated):
            if chunked:
                data = data.astype(">f8")
            var = group.create_dataset(key, data=data, track_times=False)
            var.attrs["dimorder"] = np.bytes_("zspace")
    if chunked:
        # The first block skips DEFLATE. The other three cross the X or Y
        # edge and include padding between valid rows or planes.
        with h5py.File(path, "r+") as f:
            image = f["minc-2.0/image/0/image"]
            image.id.write_direct_chunk((0, 0, 0), samples[:, :2, :3].tobytes(), filter_mask=1)
        # Check the two older message layouts used by minc-loader.test.mjs.
        # A v1 object header reserves 32 bytes for all three encodings.
        original = path.read_bytes()
        start = original.index(bytes([8, 0, 32, 0, 0, 0, 0, 0, 3, 2, 4])) + 8
        for version in (1, 2):
            legacy = bytearray(original)
            prefix = bytes([version, 4, 2]) + bytes(5)
            legacy[start:start + 32] = prefix + original[start + 3:start + 27]
            with h5py.File(BytesIO(legacy), "r") as f:
                np.testing.assert_array_equal(nib.minc2.Minc2File(f).get_scaled_data(), CALIBRATED)
    elif calibrated and not dense:
        # Match the legacy contiguous image-max variants in minc-loader.test.mjs.
        original = path.read_bytes()
        start = original.rindex(bytes([8, 0, 24]) + bytes(5) + bytes([3, 1])) + 8
        address = original[start + 2:start + 10]
        for version in (1, 2):
            for rank, last in ((1, 0), (2, 8)):
                legacy = bytearray(original)
                prefix = bytes([version, rank, 1]) + bytes(5)
                legacy[start:start + 24] = prefix + address + bytes([2, 0, 0, 0, last, 0, 0, 0])
                with h5py.File(BytesIO(legacy), "r") as f:
                    np.testing.assert_array_equal(nib.minc2.Minc2File(f).get_scaled_data(), CALIBRATED)


def rgb_minc2(path):
    # Permute the spatial axes and split the RGB triplets between chunks.
    y, z, x = np.indices((3, 2, 4), dtype=np.uint8)
    n = x + 4 * y + 12 * z
    rgb = np.stack((n, 100 + n, 255 - n), axis=-1)
    with h5py.File(path, "w", libver="v108") as f:
        group = image_group(f)
        vector = f["minc-2.0/dimensions"].create_dataset("vector_dimension", data=np.int32(0))
        vector.attrs["length"] = np.uint32(3)
        image = group.create_dataset("image", data=rgb, chunks=(2, 2, 3, 2), compression="gzip")
        image.attrs["dimorder"] = np.bytes_("yspace,zspace,xspace,vector_dimension")
        group.create_dataset("image-max", data=np.float64(255))
        group.create_dataset("image-min", data=np.float64(0))
    read = nib.load(path)
    np.testing.assert_array_equal(read.get_fdata(), rgb)
    np.testing.assert_array_equal(read.affine, [
        [0, 0, -2, 11], [3, 0, 0, -20], [0, 4, 0, 30], [0, 0, 0, 1]
    ])


rgb_minc2(ROOT / "rgb2.mnc")


def sparse_minc2(path, floating):
    # Exercise both generations of fill messages. Only the final edge
    # block exists, and its two samples are separated by padding on disk.
    with h5py.File(path, "w", libver="v108" if floating else "earliest") as f:
        group = image_group(f)
        image = group.create_dataset("image", shape=(2, 3, 4), chunks=(2, 2, 3), compression="gzip",
                                     dtype=">f4" if floating else ">i2", fillvalue=np.nan if floating else -2)
        image.attrs["dimorder"] = np.bytes_(",".join(AXES))
        if not floating:
            image.attrs["valid_range"] = np.array([-4, 12], dtype=">i2")
        image[:, 2, 3] = [12, 4]
        assert image.id.get_num_chunks() == 1
        # The scale tables have no allocated storage.
        for name, fill, chunks in [("image-min", -8, None), ("image-max", 24, (2,))]:
            table = group.create_dataset(name, (2,), dtype=">f8", chunks=chunks, fillvalue=fill)
            table.attrs["dimorder"] = np.bytes_("zspace")
            assert table.id.get_storage_size() == 0
    expected = np.full((2, 3, 4), np.nan if floating else -4.)
    expected[:, 2, 3] = [12, 4] if floating else [24, 8]
    np.testing.assert_array_equal(nib.load(path).get_fdata(), expected)


sparse_minc2(ROOT / "sparse2.mnc", False)
sparse_minc2(ROOT / "missing2.mnc", True)


def scale_tables(calibrated):
    if calibrated:
        return [("image-min", MINIMA), ("image-max", MINIMA + 4)]
    return [("image-min", [-5., 10.]), ("image-max", [10., 40.])]


def indexed_minc2(path, dense):
    # HDF5 addresses and lengths are independent. Use opposite widths
    # for the old symbol tables and the newer dense attribute index.
    props = h5py.h5p.create(h5py.h5p.FILE_CREATE)
    props.set_obj_track_times(False)
    offset, length = (8, 4) if dense else (4, 8)
    props.set_sizes(offset, length)
    access = h5py.h5p.create(h5py.h5p.FILE_ACCESS)
    first = h5py.h5f.LIBVER_V18 if dense else h5py.h5f.LIBVER_EARLIEST
    access.set_libver_bounds(first, h5py.h5f.LIBVER_V18)
    with h5py.File(h5py.h5f.create(bytes(path), fcpl=props, fapl=access)) as f:
        group = image_group(f)
        image = group.create_dataset("image", data=CODES, dtype="i1" if dense else ">i2", track_times=False)
        if dense:
            # A depth-two name index has internal nodes below the root.
            for i in range(700):
                image.attrs[f"e{i}"] = np.int8(i % 128)
        else:
            # Force the image group to split without storing 140 datasets.
            value = group.create_dataset("extra", data=np.int32(0), track_times=False)
            for i in range(140):
                group[f"e{i:03}"] = value
        image.attrs["dimorder"] = np.bytes_(",".join(AXES))
        image.attrs["valid_range"] = np.array([-4, 12], dtype=np.int8)
        for key, data in scale_tables(True):
            var = group.create_dataset(key, data=data, track_times=False)
            var.attrs["dimorder"] = np.bytes_("zspace")
    scan = nib.load(path)
    np.testing.assert_array_equal(scan.get_fdata(), CALIBRATED)
    np.testing.assert_array_equal(scan.affine, [
        [0, 0, -2, 11], [0, 3, 0, -20], [4, 0, 0, 30], [0, 0, 0, 1]
    ])


indexed_minc2(ROOT / "symbols2.mnc", False)
indexed_minc2(ROOT / "deep2.mnc", True)


def chunk_tree_minc2(path):
    # One raw-data leaf holds 64 chunks. Write 72 in reverse frame
    # order so the reader must follow multiple leaf nodes and their keys.
    frames = np.stack([VALUES + 100 * t for t in range(3)])
    with h5py.File(path, "w", libver="v108") as f:
        group = image_group(f)
        time = f["minc-2.0/dimensions"].create_dataset("time", data=np.int32(0))
        time.attrs["length"] = np.uint32(3)
        time.attrs["start"] = np.float64(0)
        time.attrs["step"] = np.float64(1.5)
        image = group.create_dataset("image", frames.shape, dtype=">f4",
                                     chunks=(1, 1, 1, 1), compression="gzip")
        image.attrs["dimorder"] = np.bytes_("time,zspace,yspace,xspace")
        for t in reversed(range(3)):
            image[t] = frames[t]
            image.flush()
        assert image.id.get_num_chunks() == 72
        offsets = [image.id.get_chunk_info_by_coord((t, 0, 0, 0)).byte_offset for t in range(3)]
        assert offsets[0] > offsets[1] > offsets[2]
        group.create_dataset("image-min", data=np.float64(frames.min()))
        group.create_dataset("image-max", data=np.float64(frames.max()))
    # Read zooms in MINC storage order. NiBabel's generic image
    # header replaces its first three zooms with spatial spacing.
    with h5py.File(path, "r") as f:
        scan = nib.minc2.Minc2File(f)
        np.testing.assert_array_equal(scan.get_scaled_data(), frames)
        np.testing.assert_array_equal(scan.get_zooms(), (1.5, 4, 3, 2))
        np.testing.assert_array_equal(scan.get_affine(), [
            [0, 0, -2, 11], [0, 3, 0, -20], [4, 0, 0, 30], [0, 0, 0, 1]
        ])


chunk_tree_minc2(ROOT / "tree2.mnc")


def pyramid_minc2(path):
    with h5py.File(path, "w", libver="v108") as f:
        group = image_group(f, pyramid=True)
        # Store the full-resolution image inside its object header.
        props = h5py.h5p.create(h5py.h5p.DATASET_CREATE)
        props.set_obj_track_times(False)
        props.set_layout(h5py.h5d.COMPACT)
        space = h5py.h5s.create_simple(CODES.shape)
        image = h5py.Dataset(h5py.h5d.create(group.id, b"image", h5py.h5t.STD_I16BE,
                                            space, dcpl=props))
        image[...] = CODES
        image.attrs["dimorder"] = np.bytes_(",".join(AXES))
        image.attrs["valid_range"] = np.array([-4, 12], dtype=np.int16)
        # Nine attributes move dimorder and valid_range into a dense
        # heap whose root still fits in a single direct block.
        for i in range(7):
            image.attrs[f"entry{i}"] = np.int16(i)
        for key, data in scale_tables(True):
            var = group.create_dataset(key, data=data)
            var.attrs["dimorder"] = np.bytes_("zspace")
    scan = nib.load(path)
    np.testing.assert_array_equal(scan.get_fdata(), CALIBRATED)
    np.testing.assert_array_equal(scan.affine, [
        [0, 0, -2, 11], [0, 3, 0, -20], [4, 0, 0, 30], [0, 0, 0, 1]
    ])


pyramid_minc2(ROOT / "pyramid2.mnc")


def minc1(path, dtype, calibrated, *, records=False, stored_range=False, global_scale=False):
    with netcdf_file(path, "w", version=1) as f:
        if records:
            f.createDimension("time", None)
            time = f.createVariable("time", "d", ("time",))
            time.spacing = b"regular__"
            time.step = np.float64(1.5)
            time.start = np.float64(0)
            time[:] = [0., 1.5]
        # NetCDF declaration order can differ from the image's storage order.
        names = reversed(AXES) if dtype == np.float32 else AXES
        for name in names:
            size, start, step = AXES[name]
            f.createDimension(name, size)
            axis = f.createVariable(name, "d", (name,))
            axis.spacing = b"regular__"
            if dtype == np.float32:
                axis.direction_cosines = np.eye(3)["xyz".index(name[0])]
            axis.start = np.float64(start)
            axis.step = np.float64(step)
            axis[:] = start + step * np.arange(size)
        order = (("time",) if records else ()) + tuple(AXES)
        types = {np.int8: "b", np.uint16: "h", np.int32: "i",
                 np.uint32: "i", np.float32: "f", np.float64: "d"}
        image = f.createVariable("image", types[dtype], order)
        if global_scale:
            # One scalar pair calibrates the entire image, including both
            # slices. Use a non-unit slope and a nonzero intercept.
            image.signtype = b"signed__"
            image.valid_range = np.array([0, 128], dtype=np.int32)
            image[:] = 2 * (VALUES + 5)
            for key, value in [("image-min", -5), ("image-max", 59)]:
                scale = f.createVariable(key, "d", ())
                scale[...] = value
            return
        if records:
            image.signtype = b"unsigned"
            image[:] = np.stack([raw(dtype), raw(dtype)]).view(np.int16)
        elif stored_range:
            # NetCDF classic uses signed storage even for MINC unsigned data.
            storage = np.dtype(types[dtype])
            image.signtype = b"signed__" if dtype == np.int8 else b"unsigned"
            limits = np.iinfo(dtype)
            bounds = np.array([limits.min, limits.max], dtype=dtype).view(storage)
            if dtype == np.uint16:
                image.valid_min, image.valid_max = bounds
            else:
                image.valid_range = bounds
            image[:] = raw(dtype).view(storage)
        elif dtype in (np.float32, np.float64):
            image[:] = DOUBLES if dtype == np.float64 else VALUES
        else:
            image.signtype = b"signed__"
            if calibrated:
                image.valid_min = np.float64(-4)
                image.valid_max = np.float64(12)
            image[:] = CODES if calibrated else raw(dtype)
        for key, data in scale_tables(calibrated):
            var = f.createVariable(key, "d", order[:-2])
            var[:] = [data, np.add(data, 100)] if records else data


for name, dtype, version in [("signed32", np.int32, 1), ("unsigned32", np.uint32, 2),
                             ("global1", np.int32, 1),
                             ("float32", np.float32, 1), ("records", np.uint16, 1),
                             ("double1", np.float64, 1), ("double2", np.float64, 2),
                             ("limits1", np.int32, 1), ("limits2", np.int32, 2),
                             ("chunks2", np.int32, 2), ("dense2", np.uint32, 2),
                             ("attributes2", np.int32, 2)]:
    path = ROOT / (name + ".mnc")
    calibrated = name.startswith("limits") or name in ("chunks2", "attributes2")
    if version == 2:
        if calibrated:
            samples = CODES
        elif dtype == np.float64:
            samples = DOUBLES
        else:
            samples = raw(dtype)
        dense = {"dense2": "links", "attributes2": "attributes"}.get(name)
        minc2(path, samples, calibrated, chunked=name == "chunks2", dense=dense)
    else:
        minc1(path, dtype, calibrated, records=name == "records", global_scale=name == "global1")
    read = nib.load(path)
    if calibrated or dtype == np.float64:
        np.testing.assert_array_equal(read.get_fdata(), CALIBRATED if calibrated else DOUBLES)
    else:
        expected = np.stack((VALUES, VALUES + 100)) if dtype == np.uint16 else VALUES
        np.testing.assert_allclose(read.get_fdata(), expected, rtol=0, atol=1e-12)
    np.testing.assert_allclose(read.affine, [
        [0, 0, -2, 11], [0, 3, 0, -20], [4, 0, 0, 30], [0, 0, 0, 1]
    ])


# NiBabel 5.5 treats unsigned MINC range attributes as signed NetCDF values.
# Verify the actual wire representation independently of its scaling path.
for name, dtype in [("byte", np.int8), ("ushort", np.uint16), ("uint", np.uint32)]:
    path = ROOT / (name + ".mnc")
    minc1(path, dtype, False, stored_range=True)
    with netcdf_file(path, "r", mmap=False) as f:
        data = f.variables["image"]
        storage = np.dtype(dtype).newbyteorder(">")
        np.testing.assert_array_equal(data[:].view(storage), raw(dtype))
        if name == "ushort":
            bounds = np.array([data.valid_min, data.valid_max])
        else:
            bounds = data.valid_range
        limits = np.iinfo(dtype)
        np.testing.assert_array_equal(bounds.astype(data.typecode()).view(dtype),
                                      [limits.min, limits.max])
