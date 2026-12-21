import { useEffect, useRef } from "react";

/**
 * Keyboard focus where a button is replaced by what it opens: `opened` gets it while `open`, and
 * `closed`, the button, gets it back.
 */
export function useSwapFocus(open) {
  const opened = useRef(null);
  const closed = useRef(null);
  const before = useRef(open);

  useEffect(() => {
    if (before.current === open) return;
    before.current = open;
    (open ? opened : closed).current?.focus();
  }, [open]);

  return { opened, closed };
}
