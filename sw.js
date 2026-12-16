
const SW_VERSION = "mitrachat-v2-icon-20261216";

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    self.clients.claim()
  );
});

self.addEventListener("fetch", event => {
  // Network requests use the browser's normal handling.
});
