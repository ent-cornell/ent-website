import { useEffect } from "react";

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";

/**
 * Opens the <dialog> in `ref` as a modal when it mounts. When it goes away, however it closes
 * (Cancel, Save, the close button or Escape), focus goes back to what had it before, usually the
 * button that opened it; when that is gone too, as after a delete, to the page's heading. A page
 * that moved focus itself on close keeps that.
 */
export function useModalDialog(ref) {
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      // The page may have chosen where focus goes (Ventures does after a new venture).
      const current = document.activeElement;
      if (current && current !== document.body && current.isConnected) return;
      const target =
        opener instanceof HTMLElement && opener !== document.body && opener.isConnected
          ? opener
          : document.querySelector(".portal-main h1");
      if (!target) return;
      if (!target.matches(FOCUSABLE)) target.tabIndex = -1;
      target.focus();
    };
  }, [ref]);
}
