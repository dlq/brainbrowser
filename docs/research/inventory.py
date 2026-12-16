"""Emit a deterministic inventory of the committed BrainBrowser viewer and examples."""

import argparse
import hashlib
import json
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args])


def fingerprint(stream, oid):
    """Hash the exact Git blob, including link text for symlinks."""
    stream.stdin.write(oid + b"\n")
    stream.stdin.flush()
    actual, kind, size = stream.stdout.readline().split()
    if actual != oid or kind != b"blob":
        raise ValueError("Expected a Git blob")
    remaining = int(size)
    digest = hashlib.sha256()
    while remaining:
        chunk = stream.stdout.read(min(remaining, 1024 * 1024))
        if not chunk:
            raise EOFError("Truncated Git blob")
        digest.update(chunk)
        remaining -= len(chunk)
    if stream.stdout.read(1) != b"\n":
        raise ValueError("Malformed Git batch response")
    return int(size), digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ref", nargs="?", default="HEAD", help="Commit to inspect")
    args = parser.parse_args()
    commit = git("rev-parse", "--verify", "--end-of-options", args.ref + "^{commit}").decode().strip()
    version = json.loads(git("show", commit + ":package.json"))["version"]
    build = "build/brainbrowser-" + version
    paths = ["src", "examples", "scripts", "test/lib", build, "LICENSE",
             "license-header.txt", "Gruntfile.js", "package.json"]
    records = git("ls-tree", "-rz", "--full-tree", commit, "--", *paths)
    files = []
    with subprocess.Popen(["git", "cat-file", "--batch"],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as stream:
        for record in records.rstrip(b"\0").split(b"\0"):
            metadata, path = record.split(b"\t", 1)
            mode, kind, oid = metadata.split()
            if kind != b"blob":
                raise ValueError("Unexpected Git object at " + repr(path))
            size, sha256 = fingerprint(stream, oid)
            files.append({"path": path.decode(), "mode": mode.decode(),
                          "bytes": size, "sha256": sha256})
    if stream.returncode:
        raise RuntimeError("Git cat-file failed")
    print(json.dumps({"commit": commit, "version": version, "files": files}, indent=2))


if __name__ == "__main__":
    main()
