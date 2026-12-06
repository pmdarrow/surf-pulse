import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

// The charts and the map are fetched when first needed. After a new release those files
// have new names and the old ones are gone, so a page left open from before cannot fetch
// them. Reloading picks up the new release. It happens at most once a minute, so a
// release that is truly broken cannot reload in a loop.
const RELOADED_AT = "surf-pulse:reloaded-for-release";
window.addEventListener("vite:preloadError", (event) => {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT)) || 0;
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    // Without storage there is no way to tell a second try from a first, so don't reload.
    return;
  }
  event.preventDefault();
  window.location.reload();
});

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>
  );
});
