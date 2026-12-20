// SPDX-License-Identifier: AGPL-3.0-or-later
// The demo and its source live on the same page.
// The offline guide only lists examples that run without the public MRI assets.
const examples = [
  {
    id: "viewer", title: "Open a NIfTI", category: "Volumes", preview: "t1",
    page: "examples/index.html",
    description: "Pick a voxel on the T1 MRI. Follow it across all three slices or open your own file.",
    offline: "Explore linked slices of a synthetic scan or open your own file."
  },
  {
    id: "playback", title: "4D playback", category: "Volumes", preview: "bold",
    page: "examples/playback.html",
    description: "Follow one voxel across eight resting-state fMRI frames. Pick a point on the plot to see that frame.",
    offline: "Play a synthetic time series and check the value at each frame."
  },
  {
    id: "cutaway", title: "3D cutaway", category: "Anatomy", preview: "cutaway",
    page: "examples/index.html#cutaway",
    description: "Rotate the volume and move its cut planes with the crosshair. Requires WebGL2."
  },
  {
    id: "surface", title: "Linked cortical surfaces", category: "Anatomy", preview: "surface",
    page: "surface-link.html#viewer",
    description: "Rotate the left cortex, then pick a vertex to navigate to its T1 slice."
  },
  {
    id: "findings", title: "Save a finding", category: "Review",
    page: "examples/findings.html", offline: true,
    description: "Save a measurement, move away, then restore the voxel and frame from JSON."
  },
  {
    id: "qc", title: "Compare registered scans", category: "Review",
    page: "examples/review.html", offline: true,
    description: "Check alignment with a checkerboard, flicker and segmentation boundaries on synthetic QC data."
  },
  {
    id: "lightbox", title: "Slice lightbox", category: "Volumes",
    page: "viewer.html#viewer",
    description: "Browse nine slices, adjust contrast and change the colour map."
  },
  {
    id: "coordinates", title: "Voxel and world coordinates", category: "Anatomy",
    page: "nifti-affine.html#viewer",
    description: "Switch between radiological and neurological views. Track the same point in RAS millimetres."
  },
  {
    id: "displacement", title: "Displacement fields", category: "Review",
    page: "deformation.html#viewer",
    description: "Apply a known shift in millimetres and inspect the mapped position on the same MRI."
  },
  {
    id: "pair", title: "Two viewers on one page", category: "Volumes",
    page: "embedding.html#viewer",
    description: "Close and reopen a second viewer without disturbing the first selection."
  }
];

export const thumbnails = examples.map(({ id }) => id + ".jpg");

export function gallery(publishing) {
  const entries = examples.filter(item => publishing || item.offline);
  const categories = [...new Set(entries.map(item => item.category))];
  const items = entries.map(({ id, title, category, page, description, offline, preview }) => {
    const image = publishing ? `<img src="examples/gallery/${id}.jpg" alt="" loading="lazy">` : "";
    const button = publishing && preview ?
      `<button type="button" data-preview="${preview}" aria-label="Preview ${title}" hidden>Preview</button>` : "";
    const summary = !publishing && typeof offline === "string" ? offline : description;
    return `<li data-category="${category}">
      <h3 id="example-${id}"><a href="${page}">${image}${title}</a></h3>
      <p>${summary}</p>
      <div>${button}<a href="${page.split("#")[0]}#example-code" aria-label="Source code for ${title}">Source code</a></div>
    </li>`;
  });
  return `<section class="gallery" aria-labelledby="example-gallery">
    <div class="filters" hidden>
      <input id="gallery-query" type="search" aria-label="Filter examples" placeholder="Filter examples…" aria-controls="gallery-list">
      <select aria-label="Example category" aria-controls="gallery-list">
        <option value="">All categories</option>
        ${categories.map(name => `<option>${name}</option>`).join("")}
      </select>
      <button type="button">Clear filters</button>
    </div>
    <div class="gallery-summary">
      <span role="status"></span>
      <a href="integrations.html#start-a-new-project">Build your own viewer</a>
    </div>
    <ul id="gallery-list" role="list">${items.join("\n")}</ul>
  </section>`;
}
