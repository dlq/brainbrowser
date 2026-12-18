# Seeking across a public diffusion series

[Run the opt-in check](check-ranges.mjs) from the repository root after
setup and Playwright browser installation. Specify one or more engines.
The default is Chromium. The test downloads 63,083,964 bytes once per
invocation, uses transient memory for the full image on the Node host
and writes no scan files.

```sh
npm run build:viewer --prefix test
node test/registration/check-ranges.mjs --download chromium firefox webkit
```

The [pinned acquisition](https://github.com/dfsp-spirit/sub-01/tree/165428dea0eae88536063894af68686bea686c1c/bids/sub-01/dwi)
is [CC0](https://github.com/dfsp-spirit/sub-01/blob/165428dea0eae88536063894af68686bea686c1c/LICENSE).
The host reads the first 512 bytes and the remainder over HTTPS. It requires
two 206 responses with matching strong ETags, exact ranges and pinned
compressed and decoded SHA-256 digests. The original gzip needs sequential
decoding. The public endpoint also rejected the browser's `If-Match`
preflight and did not expose `ETag` or `Content-Range` during testing.

The host creates [independent gzip members](../../docs/formats/progressive.md#seek-across-independent-gzip-members)
for the header and each of 72 frames, and supplies the index and a new
strong ETag together. Two loopback HTTP origins exercise real browser CORS
preflights and conditional range requests. The browser allows one decoded
frame and one staging frame of 1,806,336 bytes each, plus decoder overhead.

- Jump from frame 0 to 71, interrupt frame 35 after a 64-byte prefix, then
  seek backwards to frame 2. Require the interrupted response to close.
  At stored voxel (47, 63, 34), the values and axial pixels must be 108,
  109 and 55 in that order. Check the RAS position against the
  [NiBabel reference](../../docs/guides/benchmark-remote.md).
- Reject a 206 with a mismatched ETag and an HTTP 412. Neither may change
  the displayed frame or publish a stale selection.
- Start an endpoint trace from frame 2. Hold the member for frame 0 after
  64 bytes and seek to frame 71. The interrupted response must close.
  The trace must retry frame 0, use the now resident frame 71, and return
  108 and 109 while the last frame stays visible.
- Require exactly the expected member requests. The output uses −1 for the
  header. `acceptedCompressedBytes` counts the header and five complete
  frame members. Exclude the cancelled and rejected transfers, protocol
  overhead and initial host download when comparing it with `indexedBytes`.

This checks a trusted host deployment. Public HTTPS latency and browser
streaming of the original file have a [separate test](check-https.mjs).
