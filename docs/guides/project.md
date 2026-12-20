# Contribute to BrainBrowser

This site follows the [development fork](https://github.com/dlq/brainbrowser).
Its working branch is `dev`. Start with the [roadmap](../../PLANS.md)
or try the [first contribution exercise](../../CONTRIBUTING.md#your-first-contribution)
to see how a test catches a time-series regression.

## Report a problem

Use the [synthetic scan](../../examples/consumer/index.html#synthetic)
to describe what you did, what you expected and what happened. Include
the version, platform and browser. Follow [Ask for help](troubleshooting.md#ask-for-help)
for preview issues. Keep scans, screenshots, identifiers and saved
findings out of reports.

For a suspected vulnerability or data disclosure, follow the
[private reporting instructions](../../SECURITY.md). Keep details out
of public issues and discussions.

## Set up the fork

Follow [Set up a checkout](../../CONTRIBUTING.md#set-up-a-checkout)
with Git, Node 24 and npm 11. The first check, `npm run report --silent`,
measures a generated scan without a browser. Expect **321** at frame
zero and **3321** at frame three.

After setup, use `npm run dev` to work on the viewer or `npm run docs:serve`
to preview the offline documentation. Follow the [Pages test instructions](../design/pages.md#build-and-verify)
to exercise the public MRI examples.

## Find the source and tests

| Change | Start here |
| --- | --- |
| Coordinates, decoding or measurements | [Geometry and sampling](../design/architecture.md#ownership-and-dependencies) |
| Viewer, classic scripts or plugins | [Source map](../../CONTRIBUTING.md#work-in-the-right-layer) and [module boundaries](../design/architecture.md#module-boundaries) |
| Examples, guides or API documentation | [Site build and verification](../design/pages.md#build-and-verify) and [consumer tests](../../test/README.md#library-consumers) |

Use the [test map](../../test/README.md#find-the-right-test) to pick a
focused regression test. For imaging changes, calculate the expected
value independently and use a small fixture that exposes axis swaps.

## Send a change

Branch from `dev`, keep the change focused and update its guide.
Follow the [review checklist](../../CONTRIBUTING.md#send-a-change-for-review)
to open a pull request against **dlq/brainbrowser** on **dev**.
Include evidence and identify checks you could not run. The fork tracks
[upstream contributions](../../PLANS.md#upstream-contributions) separately.
