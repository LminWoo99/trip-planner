import { useEffect, useRef } from "react";

// One history entry guards all open overlays (sheets, viewers): phone back closes the top one
// instead of leaving the app. Overlays closed by a button drop the guard again.
const open: { close: () => void }[] = [];
let guarded = false;
let ignorePop = false;

function sync() {
  if (open.length > 0 && !guarded) {
    history.pushState({ overlay: true }, "");
    guarded = true;
  } else if (open.length === 0 && guarded) {
    guarded = false;
    ignorePop = true;
    history.back();
  }
}

window.addEventListener("popstate", () => {
  if (ignorePop) { ignorePop = false; return; }
  if (!guarded) return;
  guarded = false;
  open[open.length - 1]?.close();
  // the closed overlay unmounts first; others still open get a new guard
  setTimeout(sync, 0);
});

/** Closes this overlay on phone back while it is the topmost one. */
export function useBackClose(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const entry = { close: () => ref.current() };
    open.push(entry);
    sync();
    return () => {
      open.splice(open.indexOf(entry), 1);
      // deferred: a sheet replaced by another in the same render keeps the guard
      setTimeout(sync, 0);
    };
  }, []);
}
