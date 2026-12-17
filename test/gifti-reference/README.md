# Independent GIFTI fixtures

The [generator](generate.py) uses NiBabel to write a synthetic, tilted
four-vertex patch, one scalar per vertex and a separate label map.
All three files use the default
GIFTI writer. The XML keeps its standard DOCTYPE, empty metadata, identity
coordinate matrices and unknown coordinate spaces. The DTD URL is part of
the file header. Reading these files needs no network access.

| Vertex ID | XYZ | Scalar | Label ID |
| --- | --- | --- | --- |
| 0 | −2.5, −1, 0.25 | −2.5 | 7 |
| 1 | 4, −1, 0.25 | 0 | 0 |
| 2 | 4, 3, 1.25 | 0.125 | 42 |
| 3 | −2.5, 3, 1.25 | 12.25 | 7 |

[The surface](patch.surf.gii) stores the two triangles in the order
`[2, 0, 1]`, `[2, 3, 0]`. Both normals point toward positive Z.
Coordinates and [shape values](patch.shape.gii) are float32. Triangle
indices and [label IDs](patch.label.gii) are signed int32.

| Label ID | Name | RGBA |
| --- | --- | --- |
| 0 | Background | 0, 0, 0, 0 |
| 7 | A & B | 1, 0, 0.5, 1 |
| 42 | C &lt; D | 0.25, 0.75, 1, 0.5 |

## Reproduction

Run from the repository root to compare all three files byte for byte.
Append `--write` to replace the fixtures after an intentional change.

```sh
uv run --isolated --no-project --no-cache --python 3.14 \
  --with numpy==2.5.5 --with nibabel==5.5.0 --with packaging==26.4 \
  python -I test/gifti-reference/generate.py
```

NiBabel uses zlib framing for its `GZipBase64Binary` arrays. Generation
produced identical bytes on repeated runs with Python 3.14.11 and zlib
1.2.12 on a little-endian machine. A different compressor can produce
different bytes for the same arrays.
