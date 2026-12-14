// After a deploy, a tab opened on the old build still asks for that build's files when it opens a
// page that loads on demand (a brother's page, the portal). Those files are gone, so the page
// would stay blank. Vite reports the failed load as `vite:preloadError`; reloading once gets the
// new build. A tab that just reloaded for this doesn't reload again for a minute, so a broken
// deploy can't make it loop.
const RELOADED_AT = "ent-reloaded-for-new-build";
const QUIET_MS = 60_000;

export function reloadAfterDeploy(win = window, now = Date.now) {
  win.addEventListener("vite:preloadError", () => {
    try {
      if (now() - Number(win.sessionStorage.getItem(RELOADED_AT)) < QUIET_MS) return;
      win.sessionStorage.setItem(RELOADED_AT, String(now()));
    } catch {
      // Without storage the tab can't tell it already reloaded, so it leaves the page as it is.
      return;
    }
    win.location.reload();
  });
}
