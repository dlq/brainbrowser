# SPDX-License-Identifier: AGPL-3.0-or-later
"""Regenerate the synthetic MINC fixtures and cross-check with NiBabel.

Python 3.14, numpy 2.5.5, h5py 3.16.0, scipy 1.18.1 and nibabel 5.5.0.
No external images. Run only to refresh these fixtures, never during CI.
"""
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


def raw(dtype):
    limits = np.iinfo(dtype)
    values = limits.min + RAMP * ((limits.max - limits.min) // 15)
    return np.stack((values, values)).astype(dtype)


def minc2(path):
    with h5py.File(path, "w", libver="earliest") as f:
        root = f.create_group("minc-2.0")
        root.create_group("info")
        dims = root.create_group("dimensions")
        for name, (size, start, step) in AXES.items():
            axis = dims.create_dataset(name, data=np.int32(0), track_times=False)
            axis.attrs["length"] = np.uint32(size)
            axis.attrs["start"] = np.float64(start)
            axis.attrs["step"] = np.float64(step)
        group = root.create_group("image/0")
        image = group.create_dataset("image", data=raw(np.uint32), track_times=False)
        image.attrs["dimorder"] = np.bytes_(",".join(AXES))
        for key, data in [("image-min", [-5., 10.]), ("image-max", [10., 40.])]:
            var = group.create_dataset(key, data=data, track_times=False)
            var.attrs["dimorder"] = np.bytes_("zspace")


def minc1(path, dtype):
    records = dtype == np.uint16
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
        image = f.createVariable("image", {np.int32: "i", np.uint16: "h", np.float32: "f"}[dtype], order)
        if records:
            image.signtype = b"unsigned"
            image[:] = np.stack([raw(dtype), raw(dtype)]).view(np.int16)
        elif dtype == np.float32:
            image[:] = VALUES
        else:
            image.signtype = b"signed__"
            image[:] = raw(dtype)
        for key, data in [("image-min", [-5., 10.]), ("image-max", [10., 40.])]:
            var = f.createVariable(key, "d", order[:-2])
            var[:] = [data, np.add(data, 100)] if records else data


for name, dtype in [("signed32", np.int32), ("unsigned32", np.uint32),
                    ("float32", np.float32), ("records", np.uint16)]:
    path = ROOT / (name + ".mnc")
    if dtype == np.uint32:
        minc2(path)
    else:
        minc1(path, dtype)
    read = nib.load(path)
    expected = np.stack((VALUES, VALUES + 100)) if dtype == np.uint16 else VALUES
    np.testing.assert_allclose(read.get_fdata(), expected, atol=1e-12)
    np.testing.assert_allclose(read.affine, [
        [0, 0, -2, 11], [0, 3, 0, -20], [4, 0, 0, 30], [0, 0, 0, 1]
    ])
