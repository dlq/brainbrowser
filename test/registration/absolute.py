# SPDX-License-Identifier: AGPL-3.0-or-later
"""Estimate DWI-to-ACPC rotation using only two unweighted images."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import Request, urlopen
import zlib

from nibabel import Nifti1Header
import numpy as np
from scipy import ndimage, optimize
from scipy.spatial.transform import Rotation

INPUTS = [
    ("original", "https://raw.githubusercontent.com/dfsp-spirit/sub-01/"
     "165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi/sub-01_dwi.nii.gz",
     "ef522a1408433dd5f547ed6c5decaf99a33060b3e9a3ed923977add5a0d63bea"),
    ("acpc", "https://media.githubusercontent.com/media/dfsp-spirit/sub-01-derived/"
     "2c40f9587990324ca13cc750854df89b275d0768/bids/derivatives/qsiprep/sub-01/dwi/"
     "sub-01_space-ACPC_desc-preproc_dwi.nii.gz",
     "34c6084cccc7ed257a1cea9c85137f0f650ea28568ce2d2d9e96441f1016d660"),
]


def baseline(folder, download, name, url, digest):
    path = folder / (name + ".prefix")
    if download and not path.exists():
        request = Request(url, headers={"Range": "bytes=0-2097151"})
        with urlopen(request, timeout=60) as response:
            if response.status != 206:
                raise ValueError("Expected a partial response")
            data = response.read(2097152)
        if sha256(data).hexdigest() != digest:
            raise ValueError("Unexpected image prefix")
        with path.open("xb") as output:
            output.write(data)
    data = path.read_bytes()
    if sha256(data).hexdigest() != digest:
        raise ValueError("Changed image prefix")
    # Decode just the first frame. The prefix hashes cover the range
    # requests because these partial gzip members have no final trailer.
    decoder = zlib.decompressobj(wbits=31)
    header = Nifti1Header(decoder.decompress(data, 348))
    if (header.get_xyzt_units()[0] != "mm" or header.get_slope_inter() != (1, 0)
            or header.get_data_offset() != 352 or header.get_data_shape()[3] != 72):
        raise ValueError("Unexpected baseline geometry or intensity scaling")
    shape = header.get_data_shape()[:3]
    dtype = header.get_data_dtype()
    raw = decoder.decompress(decoder.unconsumed_tail, 4 + int(np.prod(shape)) * dtype.itemsize)
    values = np.frombuffer(raw, dtype=dtype, offset=4)
    # Each volume is centred independently below. Only the voxel-to-LPS
    # linear part is needed because translation is free in the fit.
    axes = np.diag([-1., -1., 1.]) @ header.get_best_affine()[:3, :3]
    return values.reshape(shape, order="F").astype(float), axes


def register(original, acpc, offset):
    source, source_axes = original
    target, target_axes = acpc
    inverse = np.linalg.inv(source_axes)
    src = np.asarray(ndimage.center_of_mass(np.maximum(source, 0)))
    dst = np.asarray(ndimage.center_of_mass(np.maximum(target, 0)))
    parameters = np.zeros(6)
    for step, blur in [(4, 1.5), (2, 0.5)]:
        moving = ndimage.gaussian_filter(source, blur)
        indices = [np.arange(offset, length, step) for length in target.shape]
        points = np.array(np.meshgrid(*indices, indexing="ij")).reshape(3, -1)
        mm = target_axes @ (points - dst[:, None])
        fixed = ndimage.gaussian_filter(target, blur)[tuple(points)]
        fixed -= fixed.mean()
        fixed /= np.sqrt(np.sum(fixed * fixed))

        def cost(p):
            # Pull target points back to original voxel coordinates.
            rotation = Rotation.from_rotvec(p[:3]).as_matrix()
            xyz = (inverse @ rotation.T) @ (mm - p[3:, None]) + src[:, None]
            samples = ndimage.map_coordinates(moving, xyz, order=1)
            samples -= samples.mean()
            return 1 - np.sum(samples * fixed) / np.sqrt(np.sum(samples * samples))

        result = optimize.minimize(cost, parameters, method="Powell", tol=1e-5)
        if not result.success or not np.isfinite(result.fun) or result.fun >= 0.1:
            raise ValueError("Insufficient b=0 registration agreement")
        parameters = result.x
    print(f"Image correlation on offset {offset} grid = {1 - result.fun:.4f}")
    return Rotation.from_rotvec(parameters[:3])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    if args.directory.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("Keep the images outside the repository")
    args.directory.mkdir(parents=True, exist_ok=True)
    images = [baseline(args.directory, args.download, *row) for row in INPUTS]
    fits = [register(*images, offset) for offset in (0, 1)]
    difference = np.degrees((fits[0].inv() * fits[1]).magnitude())
    if not np.isfinite(difference) or difference >= 0.5:
        raise ValueError("Divergent image rotations")
    print(f"Image rotation difference = {difference:.4f} degrees")
    (args.directory / "absolute.json").write_text(
        json.dumps([r.as_matrix().tolist() for r in fits], allow_nan=False))
