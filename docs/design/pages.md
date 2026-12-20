# Publishing BrainBrowser Docs

The [fork site](https://dlq.ca/brainbrowser/) and the offline guide share
the same Markdown, examples and reference generators. The site belongs to
the development fork. ACES can take over publication once the corresponding
source and build have been accepted upstream.

## Build and verify

Use the [project toolchain](../../CONTRIBUTING.md). After `npm run setup`,
run `npm run browsers -- chromium` once and `npm run test:pages`. The test
mounts a fresh `build/pages/` at a nested path in Chromium. To build without
a browser, run `npm run docs:pages`. Only generated files belong in that
directory. Each build replaces it.

- Edit the [guides](../guides/overview.md) and the navigation in the
  [site builder](../../scripts/build-docs.mjs). Guide links resolve locally.
  Other source links point at the GitHub Actions commit. The sidebar
  separates using the viewer, embedding it, working with images, reference
  material and project information. Use task names that work as search terms.
  Keep old section URLs working with an empty `<a id="previous-heading"></a>`
  on its own line before the replacement section.
- Update [typed descriptions](../../scripts/api-guide.mjs) with changes
  to exports. The [generator](../../scripts/api-reference.mjs) reads the
  emitted TypeScript declarations and package manifests. Tests compare the
  result with exports and types for each import path.
- The [classic reference](../../scripts/classic-api.mjs) reads the original
  documentation comments, function signatures and supplemental entries for
  public methods, loaders and plugins without executing the library.
  Update the supplemental entries with new untagged APIs.
- The public examples use JavaScript installed from the packed viewer,
  its licence and [CC0 MRI excerpts](../../examples/scans/README.md).
  Allow only `t1.nii.gz`, `bold.nii.gz`, its `anatomy.nii.gz` reference and the left-hemisphere
  mesh `cortex.bin` with their verified hashes. The [guide previews](../../scripts/guide-previews.mjs)
  use the packed viewer and fetch just the data for the selected guide.
  Use `<!-- MRI preview -->` on its own line to position an example next
  to the relevant instructions. A guide with no marker gets its configured
  demo after the title unless the builder specifies a different position.
  The offline edition omits these embeds and offers the synthetic examples.
  Keep private archives, other scans and server code out of Pages.
  Files selected by the user stay in the browser.
- Append `#synthetic` to the viewer, playback or findings URL to load the
  generated four-frame NIfTI. Paired QC always uses synthetic images.
  The [offline build](../README.md) uses synthetic data and includes
  both archive downloads and a loopback server.
- [Search](../../scripts/docs/search.mjs) indexes guide sections, common
  tasks and both API references. Add aliases for words a reader is likely
  to type or errors they might paste. Check both editions.
- [Starters](../../scripts/starters.mjs) extract code from the guides.
  Keep examples executable. Run `npm run test:consumer` for installed
  guide snippets and the plain HTML project, then run
  `npm run test:frameworks` for TypeScript, React and Vue with
  the integration dependencies installed. Only the source generator
  goes on Pages. Users supply their own viewer archive.

## Maintain both languages

The public site and offline build open in Canadian English. Choose **Français**
to read the corresponding page in Canadian French and **English** to return.
The URL selects the language. Shared section IDs keep bookmarks working, and
no language preference is stored on the device. A language change loads a new
page. Save your work before leaving a local scan.

After setup, run `node scripts/docs.mjs status` to find changed sections.
Use the [shared glossary](localization.md#shared-glossary) for controls,
measurements and API descriptions.

1. Edit the English guide and its [French template](../fr-CA) together.
   Templates use the page key, such as `index.md.in` for the overview.
   The [format guides](../formats/) and the [viewer](../../src/viewer/README.md)
   and [geometry](../../src/geometry/README.md) package READMEs also have templates.
   Keep the heading levels, order, explicit anchors, links and preview markers
   aligned. Write `<!-- code -->` on a line by itself for each fenced block.
   The builder inserts the tested English source verbatim.
2. Keep the [French catalogues](../../scripts/docs/fr-CA) in sync. Use `ui.json`
   for labels and accessible names and `messages.json` for JavaScript messages.
   Keep spaces around expressions in template literals. The [script checker](../../scripts/docs/script-messages.mjs)
   follows common DOM assignments, attributes and local helpers. When you add
   a new way to display messages, add a [test](../../test/docs-script-messages.test.mjs)
   that shows how to find the text. Keep control values independent of labels.
3. For generated references, match the English text between tags with
   whitespace collapsed. Translate descriptions in `api.json` and
   `classic-api.json`. Keep identifiers and code unchanged. Include search terms such
   as `réticule` in the [search index](../../scripts/docs/search.mjs) as needed.
4. [Review each changed section](localization.md#update-a-translation) and
   accept its baseline only after checking both versions. Resolve failures
   from `node scripts/docs.mjs check` before publication.
5. Run `npm run test:pages` and `npm run test:consumer`. These check language
   links, bookmarks, copied code, example state and search across editions.
   Review both renderings on a small screen with larger text.
   Record [human sign-off](localization.md#review-before-a-major-release)
   separately before a major release.

## Refresh the example gallery

Keep the [gallery entries](../../scripts/gallery.mjs) and
[thumbnail scenes](../../test/gallery-thumbnails.mjs) together. Link each
title to its running example and its source link to the example’s `#example-code` panel.
Only list examples that work without MRI downloads in the offline edition.

After changing a demo, build Pages, then run `node test/gallery-thumbnails.mjs`
with the Chromium installation above. To refresh just one image, pass its
entry ID, for example `node test/gallery-thumbnails.mjs cutaway`. The script
captures the local build with its bundled [example data](../../examples/scans/README.md).
It never opens a user file. Review the JPEGs in `scripts/docs/gallery/` and
run `npm run test:pages` again. The checked-in stills keep normal builds
independent of browser versions and avoid starting a viewer for every tile.

## Enable publication in a repository

The [workflow](../../.github/workflows/pages.yml) tests pull requests without
publishing. Deployment requires both an opt-in and a push or manual run on
the repository's default branch. Only the deployment job receives Pages
and identity-token write permissions.

1. Confirm the repository's default branch contains the library, guides,
   build tools and workflow together. For an ACES rehearsal, run
   `GITHUB_REPOSITORY=aces/brainbrowser npm run test:pages` locally.
   This does not contact ACES or change its settings.
2. In **Settings → Pages**, select **GitHub Actions**. Restrict the
   `github-pages` environment to the publishing branch. Follow GitHub's
   [custom workflow instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
3. Set the repository Actions variable `BRAINBROWSER_PAGES` to `true`.
   Run **Documentation on GitHub Pages** on the default branch. No Pages
   branch, personal access token or checked-in `CNAME` is required.
4. Use the URL reported by the deployment. It may inherit a custom domain.
   For ACES, the expected project URL without a custom domain is
   `https://aces.github.io/brainbrowser/`. Check with
   `GITHUB_REPOSITORY=aces/brainbrowser node test/pages.mjs https://aces.github.io/brainbrowser/`,
   substituting the actual URL with its trailing slash.
5. After verification, update the repository homepage and links in the
   README, documentation index, changelog and classic guide. Update the
   builder's local repository fallback and guide URL mapping too. The
   generated site already uses relative links, the current repository
   and the deployed revision. Preserve links to historical fork commits.
   Remove the variable to pause new publications. To roll back, revert
   the offending change on the default branch and verify the new run.

## Retire the McGill website in stages

The [old site](https://brainbrowser.cbrain.mcgill.ca/) advertises 2.5.2.
The historical [Express app](https://github.com/aces/brainbrowser/blob/38cb0fbe6e5ec6c8aef56b8e04a259ca169991bc/app.js#L47-L76)
used Handlebars templates, static assets and server routes. The app was
[removed in 2014](https://github.com/aces/brainbrowser/commit/12f331ae2d9337f1daaa1085d9fd6144d7512b77).
An [old README](https://github.com/aces/brainbrowser/blob/17cb09c46694aa909ded72860f1ec963e5fcf63c/README.md#L13-L18)
mentions a separate website repository. The library checkout cannot
identify the exact revision running on McGill's server. Its historical
[Grunt configuration](https://github.com/aces/brainbrowser/blob/671e08bf3581ed72bcf68114ee867dde4fe713c4/Gruntfile.js#L197-L238)
ran Docular to generate only the API pages under `docs/docular/`.

Ask the McGill maintainers to inventory requests before changing routes.
Once ACES approves a canonical site, redirect the homepage and old documentation
paths individually to the new guides and `classic-api.html` sections
`#brainbrowser`, `#volume-viewer` and `#surface-viewer`. Check deep links
and preserve version-specific documentation where needed.

Keep the dynamic widget available. Both CBRAIN's
[SurfaceFile template](https://github.com/aces/cbrain-plugins-neuro/blob/e35d97565eba970a13d2c9153c6015316464007d/userfiles/surface_file/views/javascripts/_brainbrowser_surface.js.erb#L28)
and [CIVET template](https://github.com/aces/cbrain-plugins-mni/blob/3d1e8b4ed8083917536bccfc2242751adebe77db/userfiles/civet_output/views/_surface_viewer.html.erb#L133)
reference it. Static hosting cannot run that server route. Check versioned
widget scripts, workers, assets, links to old downloads and demos including
MACACC. Migrate and test each consumer before retiring its endpoint.
A site-wide redirect would send HTML to clients expecting scripts.
