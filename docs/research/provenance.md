# Example assets and vendor sources

The SHA-256 digests of all 39 files below in the [fork](https://github.com/dlq/brainbrowser/tree/6f7ec256a688fc5687ab252759e51be2eae5caad/examples)
match the [2.5.6 inventory](baseline.json) at [`671e08b`](https://github.com/aces/brainbrowser/tree/671e08bf3581ed72bcf68114ee867dde4fe713c4).
The names beside the links identify Git contributors. The repository
history reviewed here leaves the original suppliers, permitted uses
and redistribution approval unresolved for these assets. Keep them out of
the [private packages](../guides/candidate-inventory.md). Check the original
data agreements and review embedded metadata before sharing any scan.

## Models and scans

Paths are relative to [examples/models](../../examples/models). Tarek Sherif
[reorganized the examples](https://github.com/aces/brainbrowser/tree/8eb27fedabc598480458d509ed35dc0313d31b0a/examples/models),
[standardized names](https://github.com/aces/brainbrowser/commit/ba4109280951470d5e7e6ac06055ea0b2f2c48a7)
and [recompressed 16 models and six colour maps](https://github.com/aces/brainbrowser/commit/b19015c7cac49760faee6fc7c9581e9e4207ffbc).
All 22 decompressed payloads match their immediate predecessors.
For eight large files the Git blob IDs in historical removal markers
match the corresponding compressed blobs at `8eb27fe`. These include
three MINC raw volumes and five model or scalar files.

| Files | Source evidence and limits |
| --- | --- |
| `atlas-labels.txt.gz`, `atlas-values.txt.gz` | Decompress to Nicolas Kassis's [AAL labels](https://github.com/aces/brainbrowser/blob/156cb045350d6577f3c186188d867221e531dd25/public/assets/aal_label.txt) and [AAL values](https://github.com/aces/brainbrowser/blob/ff5f5b94a133d383c094fcdb0ca354030bf48ed2/public/assets/aal_atlas.txt). Verify the atlas edition and mapping. |
| `brain-surface.obj.gz`, `cortical-thickness.txt.gz` | The mesh matches the earlier `realct.obj.gz` marker. The scalar payload matches [Kassis's realct.txt](https://github.com/aces/brainbrowser/blob/156cb045350d6577f3c186188d867221e531dd25/public/models/realct.txt). The [old website](https://github.com/aces/brainbrowser/blob/38cb0fbe6e5ec6c8aef56b8e04a259ca169991bc/views/partials/about.hbs#L26-L44) describes several surfaces without tying this pair to a study. |
| `dti.obj.gz`, `left-color-mesh.obj.gz`, `right-color-mesh.obj.gz` | Earlier DTI object marker and Kassis's [left](https://github.com/aces/brainbrowser/blob/156cb045350d6577f3c186188d867221e531dd25/public/models/left_color.obj.gz) and [right](https://github.com/aces/brainbrowser/blob/b7ec06dcc3ab804809036066226fda64b1d222f8/public/models/right_color.obj.gz) meshes. The demo combines the three. |
| `car.obj.gz` | Earlier car object marker. The decompressed header names MeshLab and `amV8.obj`. Check the original model source. |
| `freesurfer-surface.asc.gz`, `freesurfer-thickness.asc.gz` | Earlier left hemisphere white surface and thickness markers. The [demo](../../examples/surface-viewer-demo.html#L90-L91) reports 137,720 vertices. |
| `freesurfer-binary-surface.gz`, `freesurfer-binary-thickness.gz` | [Sherif's binary pair](https://github.com/aces/brainbrowser/commit/762c935ca623ddd23f4097d88edf08da880eb264) has 163,842 vertices. Treat the two meshes as distinct. |
| `dbs.json.gz`, `dbs-fibers.json.gz`, `dbs-vat.json.gz` | Sherif added the [DBS model](https://github.com/aces/brainbrowser/commit/abd1f341b0191fc7686985785f1588c8b88c0114) and then [fibres and VAT](https://github.com/aces/brainbrowser/commit/243357dafd6f12163db277448f1eeb64803da041). Verify the provenance of each layer. |
| `functional.mnc.header.gz`, `functional.mnc.raw.gz` | The historical header rename and raw blob marker trace to an IBIS Living Phantom file labelled DTI, 96 × 96 × 75 × 26. The generic demo name alone cannot establish fMRI. |
| `structural1.mnc.header.gz`, `structural1.mnc.raw.gz`, `structural2.mnc.header.gz`, `structural2.mnc.raw.gz` | Both historical pairs trace to IBIS Living Phantom files labelled T1-weighted. [Sherif added direction cosines](https://github.com/aces/brainbrowser/commit/5011f1ed078e22bf6a832de2e31888b6d4a3c19c) to all three MINC headers. |
| `functional.nii`, `structural.nii` | [Natacha Beck's NIfTI demo](https://github.com/aces/brainbrowser/commit/83d490b8b2594d4aa726774709aa7eabb5839a29). The 64 × 64 × 36 × 137 series is separate from the MINC example. |
| `dti.mgh.gz`, `t1.mgh.gz` | [Robert D. Vincent's MGH demo](https://github.com/aces/brainbrowser/commit/98d8426d05de8c69256d9e6cea4d2d17b993f067). Both files retain conversion metadata mentioning `mri_convert` and compressed NIfTI input. Review trailing metadata as well as headers. |

## Colour maps and icons

The [colour maps](../../examples/color-maps) match the linked text files
after decompression, except for the documented grayscale edit.

| Files | Source evidence |
| --- | --- |
| `blue.txt.gz`, `green.txt.gz`, `thermal.txt.gz` | Mia Petkova's [blue and green scales](https://github.com/aces/brainbrowser/commit/54a6e4baa8e03758789bf60af08e7e785e97bf02) and [thermal scale](https://github.com/aces/brainbrowser/commit/5286082712355a700fdbffae30a1bc4611505943). |
| `spectral.txt.gz`, `spectral-brainview.txt.gz` | Kassis's [gaolang_spectrum.txt](https://github.com/aces/brainbrowser/blob/535d19f6e7a6d9d31d9d0baa9fb5cdb7613ab1a1/assets/gaolang_spectrum.txt) and [spectral-brainview.txt](https://github.com/aces/brainbrowser/blob/63d2a3588d77142b0086a487c281e7a5aba1f572/public/spectrum/spectral-brainview.txt). |
| `gray-scale.txt.gz` | [Kassis's earlier map](https://github.com/aces/brainbrowser/blob/2ee2567705707fb5e6bdeb1bef999705303a166c/brainloaf/public/spectrum/gray_scale.txt). [Sherif changed 46 alpha entries](https://github.com/aces/brainbrowser/commit/91d14f8156c21a9a7b27aa29efa35ba13199ab4f), keeping 101 RGB triples and making all rows opaque. |

In [examples/img](../../examples/img), [Sherif's `ajax-loader.gif`](https://github.com/aces/brainbrowser/commit/54ebf0b2bc5fba4234989479c307e4a736a449f0)
contains the string `Created with ajaxload.info`.
[Beck added seven PNGs](https://github.com/aces/brainbrowser/commit/2bf03ee260c05e06df03d604f2100b30f40648f2)
without PNG text chunks. These are `3Dglasses_icon.png`, `axes_icon.png`,
`reset_icon.png`, `screenshot_icon.png`, `toggle_opacity_icon_oncustom.png`,
`toggle_opacity_icon_onoff.png` and `wireframe_icon.png`.

## Vendor revisions

- [Sherif's classic graphics update](https://github.com/aces/brainbrowser/commit/2997e52a10bd60254f111f21a624eb0423b62c87)
  uses [Three.js r69](https://github.com/mrdoob/three.js/blob/ca14c799205dd647d461bb3554d71186c4069d09/build/three.js).
  Lines 3–34,729 reproduce [local lines 33–34,759](../../src/brainbrowser/surface-viewer/lib/three.js#L33)
  after expanding tabs to two-column stops, indenting nonempty lines two
  spaces and assigning `var THREE = BrainBrowser.SurfaceViewer.THREE = …`.
  This changes whitespace even in shader strings. The local file adds
  the [r69 MIT notice](https://github.com/mrdoob/three.js/blob/ca14c799205dd647d461bb3554d71186c4069d09/LICENSE),
  a modification note and a strict function wrapper.
  The [local effect](../../examples/js/AnaglyphEffect.js) matches
  [r69 AnaglyphEffect](https://github.com/mrdoob/three.js/blob/ca14c799205dd647d461bb3554d71186c4069d09/examples/js/effects/AnaglyphEffect.js)
  after prefixing its assignment with `BrainBrowser.SurfaceViewer.` and
  adding `var THREE = BrainBrowser.SurfaceViewer.THREE;` inside.
- Both baseline pako files match [pako 1.0.1](https://github.com/nodeca/pako/blob/78603f42fc4b33393451a9377479d0869886429b/dist/pako.js)
  plus one final newline. The [upstream notice](https://github.com/nodeca/pako/blob/78603f42fc4b33393451a9377479d0869886429b/LICENSE)
  credits Vitaly Puzrin. The [baseline GIFTI reader](https://github.com/aces/brainbrowser/blob/1724689ea7530ecf4cf826174620a1113095b3ab/src/brainbrowser/workers/gifti-reader.js)
  and [GIFTI-Reader-JS 0.4.4](https://github.com/rii-mango/GIFTI-Reader-JS/blob/791b5f4badf0c9be3b0c1cd398b4f5ed3b400a3c/release/current/gifti-reader.js)
  share Git blob `2905ce1acf398e9c37a1835d0e24a71562630931`.
  Its [manifest](https://github.com/rii-mango/GIFTI-Reader-JS/blob/791b5f4badf0c9be3b0c1cd398b4f5ed3b400a3c/package.json)
  names Michael Martinez and leaves pako and sax versions open. Check the
  [RII-UTHSCSA notice](https://github.com/rii-mango/GIFTI-Reader-JS/blob/791b5f4badf0c9be3b0c1cd398b4f5ed3b400a3c/LICENSE)
  and embedded notices for historical builds. The [current build](../../scripts/build-classic.mjs)
  replaces both dependencies and copies the jQuery and jQuery UI notices.

To reproduce the Git comparisons, run the [inventory procedure](inventory.md#reproduce-the-inventory)
from a full checkout. For example, these two commands yield the same blob ID.

```sh
gzip -dc examples/models/atlas-labels.txt.gz | git hash-object --stdin
git rev-parse 156cb045350d6577f3c186188d867221e531dd25:public/assets/aal_label.txt
```

## NIfTI quaternion translation

Robert D. Vincent identified `nifti1_io.c` in his [17 February 2015
translation](https://github.com/aces/brainbrowser/blob/5b51d70b45f94ec125c6da9068f2814ad8cf7e52/src/brainbrowser/volume-viewer/volume-loaders/nifti1.js#L234-L291).
The calculation matches `nifti_quatern_to_mat44` from the [20 July 2010
nifticlib 2.0.0 release](https://sourceforge.net/projects/niftilib/files/nifticlib/nifticlib_2_0_0/).
The complete 270,348-byte C file in that archive matches the
[NIfTI Git revision `449a7d4`](https://github.com/NIFTI-Imaging/nifti_clib/blob/449a7d474645dc87782350d021a61bdef6d4293d/niftilib/nifti1_io.c#L1466-L1511)
byte for byte.

Two weeks before the translation, Vincent [edited the MINC to NIfTI
converter](https://github.com/BIC-MNI/minc-tools/commit/0cf34998c588c5a717d8bead0b847163baecb78c).
That revision includes [another copy of the routine](https://github.com/BIC-MNI/minc-tools/blob/0cf34998c588c5a717d8bead0b847163baecb78c/conversion/nifti1/nifti1_io.c#L1292-L1337)
in the same directory. Its [version string](https://github.com/BIC-MNI/minc-tools/blob/0cf34998c588c5a717d8bead0b847163baecb78c/conversion/nifti1/nifti1_io.c#L296)
identifies NIfTI library version 1.21 dated 5 September 2006.
Both C functions are identical from the signature through the closing
brace. Their calculation matches the original and current JavaScript
after normalization. Neither the [original pull request](https://github.com/aces/brainbrowser/pull/257)
nor these matches identify which revision Vincent consulted.

The first 24 lines of the 2010 release's C file credit Robert W. Cox and
revisions by Mark Jenkinson, Rick Reynolds and Kate Fissell. They include a public-domain
statement and an NIH disclaimer. The archive also includes a project
`LICENSE`. The [classic loader](../../src/brainbrowser/volume-viewer/volume-loaders/nifti1.js)
and minified volume bundle carry a [checked attribution](../../scripts/classic-notices.mjs).
This comparison covers the translated routine in the classic loader only.

The [original tarball](https://downloads.sourceforge.net/project/niftilib/nifticlib/nifticlib_2_0_0/nifticlib-2.0.0.tar.gz)
and [Debian's upstream copy](https://archive.debian.org/debian/pool/main/n/nifticlib/nifticlib_2.0.0.orig.tar.gz)
matched the 258,491 bytes and SHA-256 in the [Debian manifest](https://archive.debian.org/debian/pool/main/n/nifticlib/nifticlib_2.0.0-2.dsc).
To reproduce the comparison, save the original archive in `/tmp` and run
this Python snippet from the repository root. It compares the calculation
from the first quaternion expression through all three offsets. It omits
declarations, matrix initialization and the return statement.

```python
import hashlib, io, re, subprocess, tarfile
from pathlib import Path

def digest(data):
    return hashlib.sha256(data).hexdigest()

archive = Path("/tmp/nifticlib-2.0.0.tar.gz").read_bytes()
assert digest(archive) == "a3e988e6a32ec57833056f6b09f940c69e79829028da121ff2c5c6f7f94a7f88"
with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as files:
    c = files.extractfile("nifticlib-2.0.0/niftilib/nifti1_io.c").read()
assert digest(c) == "0064f6d73f7f180b3ea598e4726c1b7c8cdc5c019166d4177628305c73106ff5"

def routine(source):
    return re.search(rb"^mat44 nifti_quatern_to_mat44\([\s\S]*?^\}", source, re.M)[0]

assert digest(routine(c)) == "6fe9b7578e857393e69b32c64e83b8213af9a3a5fec15a76c17c53e699817b54"

def calculation(source, first, last):
    body = b"\n".join(source.splitlines()[first - 1:last])
    body = re.sub(rb"/\*.*?\*/|//[^\n]*|\s+", b"", body, flags=re.S)
    body = re.sub(rb"(?<=\d)l\b", b"", body)
    return body.replace(b"R.m[", b"m[").replace(b"Math.sqrt(", b"sqrt(")

path = "src/brainbrowser/volume-viewer/volume-loaders/nifti1.js"
original = subprocess.check_output(["git", "show", "5b51d70b:" + path])
reference = calculation(c, 1479, 1508)
assert digest(reference) == "304d5fa5df2150dd6ba8315119ec98715c33d5f281112981d1451b42dc125045"
current = Path(path).read_bytes()
lines = [line.strip() for line in current.splitlines()]
first = lines.index(b"a = 1.0 - (b * b + c * c + d * d);") + 1
last = lines.index(b"m[2][3] = qz;") + 1
assert reference == calculation(original, 254, 288) == calculation(current, first, last)
```

To check the MINC Tools copy, save the [raw file](https://raw.githubusercontent.com/BIC-MNI/minc-tools/0cf34998c588c5a717d8bead0b847163baecb78c/conversion/nifti1/nifti1_io.c)
as `/tmp/minc-nifti1_io.c`. Its Git blob ID is
`f2453d923b9db90579739967d49d38c3ab3139c1`. In the same Python session,
compare the complete C function and the normalized calculation.

```python
minc = Path("/tmp/minc-nifti1_io.c").read_bytes()
assert routine(minc) == routine(c)
assert calculation(minc, 1305, 1334) == reference
```
