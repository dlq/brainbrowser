// SPDX-License-Identifier: AGPL-3.0-or-later
// Recreate known previous archives from local Git history. Only pinned
// revisions are executed. No branch checkout, registry or published package.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const references = [
  ["a06348b7ee3b5ed5a4733d52389d0fa8536b15d7", "ac224a35e9e0212dbeb251bb14964906517ec871506e578de01731cbca8f2eec"],
  ["93161a4dc76f9db8828a672b9d49a45d59a89887", "559c2d732188f9e10cfea87dc7a97938ca2af9500dc41e2f1f2b37080bcfa10e"],
  ["cc6dc7df1632b6c08fea0a7f28daf0c510aa3fbd", "7388d76347e28a44a4198f59c90160cb66bf3c2cd0f493be70baf15fee8bccf3"],
  ["f650a6bce910eb5b942f346e5165e286b479dc07", "bc727f98ec17abca25987621b50d59943a8a7808f11d4c3bceb7da02c265ed79"],
  ["5a6e9391409740e2c394a43341c0e010a499c86a", "acf74bbd609bb5acc0a6ce6be953d7dfd52bd83357715db03e5c2c0dad04e7da"],
  ["de94bf9e5efd58e29da4cf7db36f2536e5a9c96c", "ee63d1f99bd93a8984385d3fe537c4825512a77856cd2d9db0451233846bae7a"],
  ["1226b74397a4fc84459a8996b2b11002e0ad063c", "7cfbae0dcd316bfffa4a54204c7669c3ceac3ad00d331d1699458fe3b5910bb3"],
  ["bf16f1b5b5ad79597aa200d6b70195a6d39333cd", "0760180827aa626ff5f040b53ffd8a0cb89dcaa7cb2bdbc6ed0fc07a9a2a8b4a"],
  ["a4a76bbcacb825df0190ae99ca3c59d462dbc121", "6bbe86f5abfbf99343c00806b9f0b096cfb659afb1f8816f4c364b520831eab9"],
  ["1bea8f0121ea61efb1b7b0de7c57a3405efed289", "f240af23741f4aa1f462ee484f9529a7d4a7680556371cf7219fd34812836eec"],
  ["38948707e02b7de2c5061568a1059d90e8b573ca", "9c314e449967d43a6412d4018094d4fd66c497e42d901a6887417f149b75cc33"],
  ["e2d7ed5604fdc682ee7d913e20b3e8554c4262a9", "2b4dc8a74f5009e221bc62177103553c439b40f708d52e647b6acc570b333a04"],
  ["5d043deb6edf6f24d62fe5b8d000632e29a0e001", "2e64efe06384174cd68fcb98cb4d72daaf3455a3b09d7fd0db2c307e0d5ad630"],
  ["d51f52c00bf89e126efc9b4c1459ff112dc9ca35", "50890707a0f16520348c2d47d8fa70e87e517f1bc9f015df5db34c12a76b0c67"],
  ["7c5a2a83c5057aae6dfe9c3c50e1559f9344d317", "f6e078d9fa9497d32c7631ab3b037a09ed89f3ad6ad04dc9f4baf2ea861866c8"],
  ["efdc97095f6d6159aa3551d940d818400ed37a14", "058da67e2f122833c2578aadd1970e07dfbb4ffa19a0a43e1146959d72ec339d"],
  ["c9bf3a0010a3a1509b3c78c6f48669787a767c12", "f08ff527d1e723084c30c8822f843ebf07be3bb4e75473388d5069f2c3339c45"],
  ["7e235e22844a4da24bdd731a3a286f5182a0d566", "5f893198f34f7744c51c85a31945e1a9844699dda7837db9aaafe0cb2b09b001"],
  ["5d077d128565ae05c7ff9fec9f20529006050c06", "3eacec5673ff29a32468966a38ebb5dbed77275131abb22ff26bd193bc42a93e"],
  ["8bfdd66361d518f3964feab4995733a4d7abe44b", "99f1265257df94bb1ca4aec741613b7ca187cedfbd4a124b3e0f37526d7408d1"],
  ["515f4f719401973f0322bbd52ff34293fa243b79", "b90c8c47f295e9737a9437e24068c9d0bd4f44039757506764c1aa07c591b2ce"],
  ["e4da338834085f854e486d24ce4c47b3b32501f0", "4f8120a5f584882cf7a811c0d2324e4b422f8d519d931bd19b493db590086d14"],
  ["0f7a5f86b5d86c22a2051817b7cb5b35f3ee4a8e", "cd46801a330d3b3b5223f418c2289e0e42cf0a58b9c54f2b8151fa7cf10c94a8"],
  ["6abd388b75ffeb258d683f08f1d13f8f1eb8ae49", "ec38b3a7a56d8fff3ab233913608db8857bb69a2cdb1bb6ba1da4a7292dd3f33"],
  ["e1ac465551719f2844c0fbf3f09f320405e64c32", "7c6e7ec50ce6d5e125b632926233157e4e892f949113c9c4a022b50bcdba60ef"],
  ["5261e53db57c9b12c5cfc0a243ab760b34cffb5d", "93b5ef3bd72c0f914d5f2252d1c5f9daa689c5d0a004e2402d64b6083a55e5a5"],
  ["a587948de87e51562782edf320b7520c59a48056", "469f70c79ad13fed8201fc0fef561bb55d51f85a9e7cf0d630b9d5cbaed68952"],
  ["df9ea0d2e7a991d3eec9d6a4dde2bed1c88839a4", "4b1e54a14ecc177c418ecc04dbfcffc22cc389f3a12aceedda965f72faf6a692"],
  ["461a3f98c100bfc7572b12c7f5625fcc27e601a0", "c6a0c83b11d15df0b9a3b56e1b60af9fc914af3b8f7f5022734e9088a37436b6"],
  ["b8489ab5b5489fa3164e29612325c49226e1ef68", "25b3c5da41f145ad44c172c1c468e20f92e6dcb5813b58c05b8fbc8ca91bf264"],
  ["209c4a23a058e64db418ad282372d1d7bd49742c", "91d2ebff83dfcf83940bec84d1c5e151ef95a04c036b544128db6cf93e4a0d4b"],
  ["3d650315b8bccd8bd3035e05942564b1e368867b", "915c6658711b0a0d4adf09199b057b5131b5d1709ab26954783f332034e194c2"],
  ["11a70b2c005ebb9e019950cacf81eddea2351b7b", "400bf3d2e6955c5d606921dda332b08b1b921f703d96f86a9eeb4346caa8c339"],
  ["a3e563a513b9c25f0171b7b401709dc44cc2daee", "c84ee54e2a782fb95954b617a399eda5b1f3115127f9285c8a6e47d906f4893f"],
  ["c8a60953eb0c81d85a543e519e8558906778d61d", "c79b1f51e0b354b9f0f7f735f2cb69059630651defb4fe2571ddc293085bbf2d"],
  ["7b02c3b6d4fa727818a26e9236eb9269eb69973a", "34dbe7c4f777f2edbeeb56be1eb6c01f75f39e3f9d76cd4a545d5df680a8bf50"],
  ["dc6eb0fe2ed009c4a17534e603761cdb9463e045", "8999dd76a6d84bfbde47ddec6f292a2b2b5dca704d2df8444c5d92209a7134c4"],
  ["d9767acb23a9597835080fe5203182da3e090282", "82dfcfb034808b6927b548feac2b72aecd83a43e10007f4e9199d762a54cb4ae"],
  ["9e987c6daa21e32b1636dd3106b5e49ff0759964", "916cf6414a4ca6198f454cecb17d7490b128f63b7a4d0f88256188f61f75f566"],
  ["f52ad1ad189e4eaa63e89425e71fc2f64c85d392", "6721e278ea32c0dfb3b82b986fc905a89908fc115c8be40717e8a967dc0c8330"],
  ["839aaef9195f51a0432fa005c3f24447447aa3f0", "e8e690db864b5eb4d15afe1a29efe6495acae5c8a59c16637c347273708a93cc"],
  ["f15f3dae12e27cec69a68b6d932402ece7722a49", "576d29785289573b2a484380af6c2db8b210d60c58e480482c824e9e6b85b589"],
  ["157594f7e3918b2bbe798e032199633135707c99", "cb5cbee87c38f2393ad91e784e90d3d8855e9383db39ca25c0200c2cf8d4a256"],
  ["cfc2675ca505911d6c11906528e6b5c86dbc540b", "8a98937bc0d8736669f5d131723adcee5556c38692ff12b9adb35a0f8b0b6e81"],
  ["18d7e49f19d6e9b8a1c773ad69956cc8dab67ee5", "98d7a40633914edebfddc2f75419ee2318cb34d74521dfa89bf9f9f362622be0"],
  ["3888a226a79d40d6482b5cde644ae32f7650822b", "27fb4485e0c803dd152d1a9218eab0946001116aa46bbcb3a2c0051f99550312"]
];
const root = resolve(import.meta.dirname, "..");
const engines = process.argv.slice(2);
if (!engines.length) engines.push("chromium");
for (const engine of engines) assert.ok(["chromium", "firefox", "webkit"].includes(engine));

function pack(base) {
  const cwd = join(base, "src/viewer");
  const args = ["pack", "--offline", "--silent", "--pack-destination", scratch];
  const name = execFileSync("npm", args, { cwd, encoding: "utf8" }).trim();
  assert.match(name, /^brainbrowser-viewer-[\w.-]+\.tgz$/);
  return join(scratch, name);
}

const scratch = mkdtempSync(join(tmpdir(), "bb-upgrade-"));
function rebuild(revision, expected) {
  const base = join(scratch, revision);
  mkdirSync(base);
  const input = execFileSync("git", ["archive", revision, "LICENSE", "scripts",
    "src/geometry", "src/viewer"], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-"], { cwd: base, input });
  // Reuse local build tools. A different compiler or npm must still
  // reproduce the trusted archive byte-for-byte before either test runs.
  mkdirSync(join(base, "test"));
  symlinkSync(join(root, "test/node_modules"), join(base, "test/node_modules"), "junction");
  const previous = pack(base);
  assert.equal(createHash("sha256").update(readFileSync(previous)).digest("hex"), expected);
  return previous;
}

try {
  const candidate = pack(root);
  for (const [revision, expected] of references) {
    const previous = rebuild(revision, expected);
    assert.notEqual(previous, candidate, "Bump the viewer version when changing a private archive");
    for (const engine of engines) {
      for (const file of ["verify-rollback.mjs", "verify-raster.mjs"]) {
        execFileSync(process.execPath, [join(import.meta.dirname, file), previous, candidate],
          { env: { ...process.env, BROWSER_ENGINE: engine, BB_REQUIRE_TINT: "1" }, stdio: "inherit" });
      }
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
