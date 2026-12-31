import { useEffect } from "react";

/**
 * Escape closes the drawer on a keyboard; a browser has no hardware Back to intercept. The listener runs
 * in the capture phase on purpose: a focused text field (React Native Web's input stops Escape from
 * bubbling) must not be able to swallow the key before the drawer hears it. While inline search is
 * active the sidebar passes its exit-search handler here, so the first Escape leaves search and only
 * the second one reaches this listener as a close.
 */
export function useSidebarDismiss(isOpen: boolean, close: () => void): void {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, close]);
}
