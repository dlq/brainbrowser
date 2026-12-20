# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reject bad downloads before npm runs. No network, dependencies or full checkout needed."""
import hashlib
import runpy
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path
from unittest.mock import patch

rebuild = runpy.run_path(str(Path(__file__).with_name("source.py")))["rebuild"]


class SourceDownload(unittest.TestCase):
    def test_invalid_archives(self):
        commit = "a" * 40
        key = f"brainbrowser-{commit}/LICENSE"
        data = b"example"
        entry = {"path": "LICENSE", "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        for reason, changes, members in [
            ("committed checkout", ["LICENSE"], [(key, data)]),
            ("Missing LICENSE", [], [("brainbrowser-other/LICENSE", data)]),
            ("Duplicate", [], [(key, data), (key, data)]),
            ("size differs", [], [(key, data[:-1])]),
            ("hash differs", [], [(key, b"changed")]),
        ]:
            with self.subTest(reason=reason), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                archive = root / "source.zip"
                with zipfile.ZipFile(archive, "w") as bundle, warnings.catch_warnings():
                    warnings.filterwarnings("ignore", message="Duplicate name")
                    for path, content in members:
                        bundle.writestr(path, content)
                source = {"commit": commit, "differingPaths": changes, "files": [entry]}
                with patch("subprocess.run") as npm:
                    with self.assertRaisesRegex(SystemExit, reason):
                        rebuild(archive, {"source": source}, root / "build")
                    npm.assert_not_called()


if __name__ == "__main__":
    unittest.main()
