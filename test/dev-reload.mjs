// SPDX-License-Identifier: AGPL-3.0-or-later
// The first event also catches edits made while this page was loading.
const version = new URL(import.meta.url).search.slice(1);
const events = new EventSource("/dev-events");
events.onmessage = event => {
  if (event.data !== version) location.reload();
};
