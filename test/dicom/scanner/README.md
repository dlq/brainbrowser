# Verify physical MRI and CT phantom scans

The [DICOM pilot](../../../docs/formats/dicom.md) has an opt-in comparison
against SimpleITK and GDCM. It uses two complete scanner acquisitions of
physical test objects. Keep the files in a new scratch directory. The
default suite uses synthetic data and never downloads these images.

## Run

Use Python 3.14, Node 24 and the [locked browser tools](../../README.md).
From the repository root, allow about 31 MiB for downloads and 84 MiB for
the resulting test files, plus the Python environment and browser.

```sh
npm ci --ignore-scripts --prefix test
npm run build:geometry --prefix test
npm run browsers --prefix test -- chromium
scratch=$(mktemp -d)
python3.14 -m venv "$scratch/env"
"$scratch/env/bin/python" -m pip install --only-binary=:all: -r test/dicom/scanner/requirements.txt
"$scratch/env/bin/python" -I test/dicom/scanner/reference.py "$scratch/scan" --download
node test/dicom/scanner/check.mjs "$scratch/scan"
```

Omit `--download` to regenerate the controls offline from the verified
files. Set `BROWSER_ENGINE=webkit` or `BROWSER_ENGINE=firefox` when using
those Playwright engines. A successful check prints four JSON lines,
one per modality for source and bundle. Check the process exit status
as well as the output.

## Controls

[reference.py](reference.py) pins the series by NCI Imaging Data Commons
object keys and [SHA-256](series.sha256). GDCM identifies the physical
order and decodes modality values. SimpleITK converts each volume to NIfTI
and locates the probes in LPS millimetres. The reference flips X and Y to
report RAS. The browser loads the NIfTI and verifies a second SHA-256
over its decoded samples against the original SimpleITK array.

| Series | Grid | Samples | Physical probes |
| --- | --- | ---: | ---: |
| Siemens Espree, 30° T1 MRI | 416 × 512 × 12 | 2,555,904 | 179 |
| GE Discovery CT750 HD | 512 × 512 × 49 | 12,845,056 | 343 |

[check.mjs](check.mjs) supplies the original DICOM files through a browser
file input in object-key order and then in reverse order. It tests the
same optional DICOM plugin with source scripts and the built volume
viewer. The browser uses local files and intercepted module requests.

- Compare every DICOM value to the independently converted NIfTI.
  CT instance numbers descend with increasing physical slice position.
  The stored padding value −2000 becomes −3024 after the CT intercept.
  The 2,732,828 such samples must be missing in BrainBrowser. All other
  values must match exactly.
- Check seven positions per plane, including corners and asymmetric
  interior points. On five central MRI planes, SimpleITK also selects
  the centres of the [19 phantom tubes](https://www.cancerimagingarchive.net/wp-content/uploads/RIDER_MR_Phantom_Data_Summary.pdf).
  Each plane must have 19 four-connected components above intensity 20
  with area greater than 100 mm². These thresholds apply only to this scan.
- Check classic coordinates, the plugin sampler, `createClassicImage`
  and the NIfTI geometry against those RAS points within 10⁻⁵ mm.
  Check exact nearest indices, quantitative values and axial grayscale
  pixels, including transparent CT borders. MRI presets vary by slice,
  so the viewer must use the full data range. CT has a shared window.

Both series are axial, single-frame, explicit VR little endian. These
tests establish agreement with an independent decoder on those inputs.
They do not establish scanner calibration, clinical accuracy, compressed
or enhanced DICOM support, or accuracy on oblique patient scans.

## Data attribution

The series come from The Cancer Imaging Archive via
[NCI Imaging Data Commons](https://portal.imaging.datacommons.cancer.gov/).
The [IDC index](https://pypi.org/project/idc-index-data/25.1.1/) identifies
the collections and series. See the
[TCIA usage policy](https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/).

- Jackson, Edward F. (2015). [RIDER PHANTOM MRI](https://doi.org/10.7937/k9/tcia.2015.mi4qddhu)
  [Data set]. The Cancer Imaging Archive.
  [Collection](https://www.cancerimagingarchive.net/collection/rider-phantom-mri/) ·
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
- Zhao, B., Li, Q., Liang, Y., Yang, H., Gavrielides, M. A., Schwartz, L. H.,
  Sullivan, D. C., & Petrick, N. A. (2021).
  [QIBA Anthropomorphic Abdominal Phantom CT Scans](https://doi.org/10.7937/TCIA.RMV0-9Y95)
  [Data set]. The Cancer Imaging Archive.
  [Collection](https://www.cancerimagingarchive.net/collection/qiba-ct-liver-phantom/) ·
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

The DICOM files remain unchanged. The conversion and numerical references
are generated locally. Keep the accompanying `NOTICE.txt` with them.
