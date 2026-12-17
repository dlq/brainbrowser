# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build independent DICOM controls from pinned physical phantom scans."""

import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import SimpleITK as sitk

HERE = Path(__file__).resolve().parent
IDC = "https://idc-open-data.s3.amazonaws.com/"
HAZEN = ("https://raw.githubusercontent.com/GSTT-CSC/hazen/"
         "0754026426b03f82d19f109a7f98c25a822e208f/")
ACR = HAZEN + "tests/data/acr/Siemens_Aera_1.5T_Remote/"
SERIES = {
    "mr": (IDC + "546f2dfe-b164-4f3b-abd5-fe46927024fc/{key}", (416, 512, 12)),
    "ct": (IDC + "ba4d2a30-4bb9-4d42-b051-c62d6f52ed14/{key}", (512, 512, 49)),
    "cor": (ACR + "COR/DICOM/0001/0001/{stem}", (256, 256, 11)),
    "sag": (ACR + "SAG/DICOM/0001/0001/{stem}", (256, 256, 11)),
}
NOTICE = """DICOM inputs unchanged. NIfTI conversions and numerical references generated locally.

Physical phantom data from The Cancer Imaging Archive via NCI Imaging Data Commons.

Jackson, Edward F. (2015). RIDER PHANTOM MRI [Data set]. The Cancer Imaging Archive.
https://doi.org/10.7937/k9/tcia.2015.mi4qddhu
https://creativecommons.org/licenses/by/3.0/

Zhao, B., Li, Q., Liang, Y., Yang, H., Gavrielides, M. A., Schwartz, L. H., Sullivan, D. C.,
& Petrick, N. A. (2021). QIBA Anthropomorphic Abdominal Phantom CT Scans [Data set].
The Cancer Imaging Archive. https://doi.org/10.7937/TCIA.RMV0-9Y95
https://creativecommons.org/licenses/by/4.0/

Coronal and sagittal ACR phantom test data from hazen, Drysdale et al.
https://github.com/GSTT-CSC/hazen/tree/0754026426b03f82d19f109a7f98c25a822e208f
Copyright 2023 Clinical Scientific Computing @ Guy's & St. Thomas' NHS Foundation Trust
See HAZEN-LICENSE.txt for the project's Apache License 2.0.
"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verified(path, url, expected, download):
    if not path.exists() and download:
        with urlopen(url, timeout=60) as response:
            data = response.read(1024**2)
        if digest(data) != expected:
            raise ValueError(f"Unexpected download for {path.name}")
        with path.open("xb") as out:
            out.write(data)
    if digest(path.read_bytes()) != expected:
        raise ValueError(f"Changed input for {path.name}")


def sources(root, download):
    verified(root / "HAZEN-LICENSE.txt", HAZEN + "LICENSE.txt",
             "6445ae2c806389e5d11c1dbf93b2137e75a1c892104fe81dce5edaf1d648bf40", download)
    for line in (HERE / "series.sha256").read_text().splitlines():
        expected, relative = line.split()
        name, key = relative.split("/")
        folder = root / name
        folder.mkdir(exist_ok=True)
        path = folder / key
        url = SERIES[name][0].format(key=key, stem=path.stem)
        verified(path, url, expected, download)
        yield relative


def tube_centres(plane):
    # Fixture-specific segmentation. The published phantom has 19 tubes.
    labels = sitk.ConnectedComponent(plane > 20)
    stats = sitk.LabelShapeStatisticsImageFilter()
    stats.Execute(labels)
    centres = [plane.TransformPhysicalPointToIndex(stats.GetCentroid(label))
               for label in stats.GetLabels() if stats.GetPhysicalSize(label) > 100]
    if len(centres) != 19 or any(plane[xy] <= 20 for xy in centres):
        raise ValueError("Expected 19 bright tube centres")
    return centres


def reference(root, name, paths):
    folder = root / name
    if set(folder.iterdir()) != paths:
        raise ValueError("Expected only the pinned slices in the series folder")
    reader = sitk.ImageSeriesReader()
    files = reader.GetGDCMSeriesFileNames(str(folder))
    size = SERIES[name][1]
    if len(files) != size[2] or {Path(p) for p in files} != paths:
        raise ValueError("Expected a single complete GDCM series")
    reader.SetFileNames(files)
    reader.MetaDataDictionaryArrayUpdateOn()
    image = reader.Execute()
    if image.GetSize() != size:
        raise ValueError("Unexpected scanner dimensions")

    # The measured coronal normal is about 0.8 degrees from the Y axis.
    # The sagittal scanner columns run along -Z and its rows along +Y in LPS.
    direction = np.reshape(image.GetDirection(), (3, 3))
    if name == "cor":
        np.testing.assert_allclose(direction[:, 2], [-0.000244, 0.999903, 0.013959], atol=1e-6)
    if name == "sag":
        np.testing.assert_allclose(direction, [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], atol=1e-6)

    # GDCM has already applied the CT rescale. Preserve its results, including
    # -3024 for the padded border, in a separate, unmodified NIfTI control.
    values = sitk.GetArrayViewFromImage(image)
    padding = None
    if name == "ct":
        for k in range(size[2]):
            tags = [float(reader.GetMetaData(k, key)) for key in
                    ("0028|0120", "0028|1053", "0028|1052", "0020|0013")]
            if tags != [-2000, 1, -1024, size[2] - k]:
                raise ValueError("Unexpected CT padding, scaling or instance order")
        padding = -3024
    count = 0 if padding is None else int(np.count_nonzero(values == padding))
    if count != (2732828 if name == "ct" else 0):
        raise ValueError("Unexpected padding count")

    # Sample asymmetric points and edges in every plane and recover the
    # tube centres independently on five central MRI sections.
    width, height, depth = size
    probes, origins = [], []
    for k in range(depth):
        # Preserve each scanner-reported position independently of GDCM's
        # regular-grid fit. The stored decimals round by fractions of a micron.
        x, y, z = map(float, reader.GetMetaData(k, "0020|0032").split("\\"))
        origins.append([-x, -y, z])
        points = [(0, 0), (0, height - 1), (width - 1, 0), (width - 1, height - 1),
                  (width // 2, height // 2), (width // 3, 2 * height // 5),
                  (3 * width // 5, height // 4)]
        if name == "mr" and 3 <= k <= 7:
            points.extend(tube_centres(image[:, :, k]))
        for i, j in points:
            x, y, z = image.TransformIndexToPhysicalPoint((i, j, k))
            probes.append([[i, j, k], [-x, -y, z], image[i, j, k]])

    target = root / f"{name}.nii"
    sitk.WriteImage(image, str(target))
    return {"size": size, "spacing": image.GetSpacing(), "padding": padding, "origins": origins,
            "padded": count, "probes": probes, "sha256": digest(target.read_bytes()),
            "samples": digest(values.tobytes())}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    root = args.folder.resolve()
    if root.is_relative_to(HERE.parents[2]):
        parser.error("Keep the phantom scans outside the repository")
    root.mkdir(parents=True, exist_ok=True)
    (root / "NOTICE.txt").write_text(NOTICE)
    inputs = list(sources(root, args.download))
    results = {name: reference(root, name, {root / p for p in inputs if p.startswith(name + "/")})
               for name in SERIES}
    (root / "reference.json").write_text(json.dumps(results))
