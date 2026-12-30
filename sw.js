// HOJA closing tool — pass-through service worker.
// Exists only so Chrome treats the site as an installable web app.
// It intercepts nothing: every request goes straight to the network,
// so the pages always load the latest deployed version.
self.addEventListener('fetch', function () {});
// Redeploy trigger 2026-12-30.
