// The phone's back button closes the sheet on top first (a memo being written, one record's details)
// and leaves the screen under it as it was. App.tsx asks here before it closes its own overlay.
import { useEffect, useRef } from "react";

const stack: { close: () => void }[] = [];

/** While `active`, the back button calls `close` instead of leaving the screen underneath. */
export function useBackClose(active: boolean, close: () => void) {
  const fn = useRef(close);
  fn.current = close;
  useEffect(() => {
    if (!active) return;
    const entry = { close: () => fn.current() };
    stack.push(entry);
    return () => void stack.splice(stack.indexOf(entry), 1);
  }, [active]);
}

/** Closes the top sheet, if any; true when it did. */
export function closeTop() {
  const top = stack[stack.length - 1];
  top?.close();
  return !!top;
}
