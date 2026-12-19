# SPDX-License-Identifier: AGPL-3.0-or-later
"""Verify the dev.42 evaluation ZIP from a clean, built checkout of the pin."""
import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

REVISION = "c8a60953eb0c81d85a543e519e8558906778d61d"
INVENTORY = "22859ae19f5cbbb4cee6c75458011eb1fa685e2ba0a5982e0280bc5903eed49b"
ARCHIVE = "7a0a4307de748617fcfedc922f150d53143aa59d25e09b891780eacec7c25a6c"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def reproduce(root):
    def run(*command):
        return subprocess.check_output(command, cwd=root)

    if run("git", "rev-parse", "HEAD").decode().strip() != REVISION:
        raise SystemExit(f"Expected a checkout of {REVISION}")
    if run("git", "status", "--porcelain"):
        raise SystemExit("Expected a clean checkout")

    # Check the complete report, including the exact Git revision, before
    # using its paths. Only the classic assets and packages ship in this ZIP.
    raw = run("node", "scripts/candidate-inventory.mjs")
    if digest(raw) != INVENTORY:
        raise SystemExit(f"Unexpected inventory SHA-256 {digest(raw)}")
    inventory = json.loads(raw)
    files = {
        "README.md": Path(__file__).with_name("evaluation.md").read_bytes(),
        "LICENSE": (root / "LICENSE").read_bytes(),
        "inventory.json": raw,
    }
    for entry in inventory["classic"] + inventory["packages"]:
        name = entry["path"]
        data = (root / name).read_bytes()
        if digest(data) != entry["sha256"]:
            raise SystemExit(f"File changed since inventory generation: {name}")
        files[name] = data
    files["SHA256SUMS"] = "".join(
        f"{digest(data)}  {name}\n" for name, data in sorted(files.items())
    ).encode()

    # Avoid host timestamps, platform-specific permissions and zlib versions.
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(f"brainbrowser-private-{REVISION[:7]}/{name}")
            info.create_system = 3  # Unix
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    result = output.getvalue()
    if digest(result) != ARCHIVE:
        raise SystemExit(f"Unexpected ZIP SHA-256 {digest(result)}")
    return result


def check_consumers(content, root):
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if not npm:
        raise SystemExit("npm is required to check offline consumers")
    with TemporaryDirectory(prefix="brainbrowser-consumers-") as work:
        # Only extract after reproduce() verifies the complete pinned ZIP.
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            archive.extractall(work)
        release = Path(work) / f"brainbrowser-private-{REVISION[:7]}"
        sums = release / "SHA256SUMS"
        actual = sorted(
            f"{digest(path.read_bytes())}  {path.relative_to(release).as_posix()}"
            for path in Path(work).rglob("*") if path.is_file() and path != sums
        )
        if actual != sorted(sums.read_text("ascii").splitlines()):
            raise SystemExit("SHA256SUMS must match every extracted file")

        packages = json.loads((release / "inventory.json").read_bytes())["packages"]
        if sorted(pkg["name"] for pkg in packages) != ["@brainbrowser/geometry", "@brainbrowser/viewer"]:
            raise SystemExit("Expected both private packages")
        for pkg in packages:
            project = Path(work) / pkg["name"].split("/")[-1]
            project.mkdir()
            (project / "package.json").write_text('{"private":true}', encoding="ascii")
            shutil.copyfile(Path(__file__).with_name("consumer.mjs"), project / "consumer.mjs")
            shutil.copyfile(root / "test/nifti1-fixture.js", project / "nifti1-fixture.cjs")
            subprocess.run([npm, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
                            "--no-save", "--no-package-lock", "--cache", project / "cache", release / pkg["path"]],
                           cwd=project, check=True)
            subprocess.run(["node", "consumer.mjs", pkg["name"], pkg["version"]], cwd=project, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path, help="pinned checkout after npm run test:candidate")
    parser.add_argument("output", type=Path, nargs="?", help="optional new ZIP file")
    parser.add_argument("--check-consumers", action="store_true", help="verify checksums and install each package offline")
    args = parser.parse_args()
    content = reproduce(args.checkout)
    if args.check_consumers:
        check_consumers(content, args.checkout)
    if args.output:
        with args.output.open("xb") as handle:
            handle.write(content)
    print(f"Verified private ZIP {ARCHIVE} at {REVISION}")
