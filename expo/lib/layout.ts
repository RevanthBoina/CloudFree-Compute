/**
 * Bottom space a screen's scroll content needs to clear whatever sits under it. The composer and the sidebar are
 * overlays that respect the safe area themselves, so on native screens callers combine this with their inset
 * (`Math.max(insets.bottom, 32)`). On web there is no safe-area inset to reserve, so the clearance itself is the
 * breathing room: a constant, never the zero that left the last row flush with the bottom edge.
 */
export function useComposerClearance(): number {
  return 32;
}
