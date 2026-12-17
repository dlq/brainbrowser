# SPDX-License-Identifier: AGPL-3.0-or-later
"""Regenerate the synthetic, non-clinical DICOM parser fixtures.

Python 3.14, pydicom 3.0.1, numpy 2.5.5. All identifiers are invented
test sentinels. No external images or metadata are read.
"""
from pathlib import Path

import numpy as np
from pydicom import Dataset, FileMetaDataset, dcmread
from pydicom.pixels import apply_modality_lut, apply_windowing
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, ImplicitVRLittleEndian


ROOT = Path(__file__).resolve().parent
BASE = "2.25.302719010001234567890"
RAW = np.array([[-2048, -2047, -5, -2], [0, 2, 3, 5], [7, 8, 9, 10]], dtype="<i2")

for number, syntax in [(1, ExplicitVRLittleEndian), (2, ImplicitVRLittleEndian)]:
    image = Dataset()
    image.file_meta = FileMetaDataset()
    image.file_meta.TransferSyntaxUID = syntax
    image.SOPClassUID = CTImageStorage
    image.SOPInstanceUID = BASE + ".1." + str(number)
    image.StudyInstanceUID = BASE + ".2"
    image.SeriesInstanceUID = BASE + ".3." + str(number)
    image.FrameOfReferenceUID = BASE + ".4"
    image.PatientName = "TESTONLY^DUMMY"
    image.PatientID = "TESTONLY-ID"
    image.add_new((0x0011, 0x0010), "LO", "TESTONLY-CREATOR")
    image.add_new((0x0011, 0x1001), "LO", "TESTONLY-PRIVATE")
    image.Modality = "CT"
    image.Rows, image.Columns = RAW.shape
    image.ImagePositionPatient = [7, 11, 13]
    image.ImageOrientationPatient = [.8, .6, 0, -.6, .8, 0]
    image.PixelSpacing = [3, 2]
    image.SliceThickness = 4
    image.PhotometricInterpretation = f"MONOCHROME{number}"
    image.SamplesPerPixel = 1
    image.BitsAllocated = 16
    image.BitsStored = 12
    image.HighBit = 11
    image.PixelRepresentation = 1
    image.PixelPaddingValue = -2047 if number == 1 else -2048
    image.PixelPaddingRangeLimit = -2048 if number == 1 else -2047
    image.RescaleSlope = 2
    image.RescaleIntercept = -5
    image.WindowCenter = .5
    image.WindowWidth = 21
    image.PixelData = RAW.tobytes()
    path = ROOT / f"mono{number}.dcm"
    image.save_as(path, enforce_file_format=True)
    check = dcmread(path)
    np.testing.assert_array_equal(check.pixel_array, RAW)
    modality = apply_modality_lut(check.pixel_array, check)
    np.testing.assert_array_equal(modality, RAW * 2 - 5)
    # Convert pydicom's signed 12-bit rescaled output range to a unit interval.
    windowed = (apply_windowing(modality, check) + 4101) / 8190
    np.testing.assert_allclose(windowed, np.clip((modality + 10) / 20, 0, 1))
