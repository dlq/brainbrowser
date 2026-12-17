// SPDX-License-Identifier: AGPL-3.0-or-later
// Host adapter for jQuery fragments. Install once above the replacement targets.
export function watchPanels(scope, mount) {
  const active = new Map();
  const selector = "[data-brainbrowser]";

  function prune() {
    for (const [panel, owner] of active) {
      if (!scope.contains(panel)) {
        active.delete(panel);
        owner.abort();
      }
    }
  }

  function attach(panel) {
    if (!scope.contains(panel) || active.has(panel)) return;
    const owner = new AbortController();
    active.set(panel, owner);
    try {
      mount(panel, owner.signal);
    } catch (error) {
      active.delete(panel);
      owner.abort();
      throw error;
    }
  }

  function discover({ target }) {
    prune();
    if (!(target instanceof Element)) return;
    if (target.matches(selector)) attach(target);
    target.querySelectorAll(selector).forEach(attach);
  }

  // A failed AJAX response or an empty panel can remove the old content
  // without sending new_content. Check containment after the whole mutation.
  const observer = new MutationObserver(prune);
  observer.observe(scope, { childList: true, subtree: true });
  jQuery(scope).on("new_content.brainbrowser", discover);
  discover({ target: scope });
  return () => {
    jQuery(scope).off("new_content.brainbrowser", discover);
    observer.disconnect();
    for (const owner of active.values()) owner.abort();
    active.clear();
  };
}
