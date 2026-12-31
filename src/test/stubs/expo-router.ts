// Stub for expo-router in the root vitest environment (aliased in
// vitest.config.ts): the real package pulls in expo-modules-core, which
// does not load outside a device build. Tests spy on `router` methods
// and drive focus effects through `focusCapture`.

export const router = {
  canGoBack: (): boolean => false,
  back: (): void => undefined,
  replace: (_href: string): void => undefined,
  push: (_href: unknown): void => undefined,
};

export const focusCapture: { effect: null | (() => void | (() => void)) } = { effect: null };

export function useFocusEffect(effect: () => void | (() => void)): void {
  focusCapture.effect = effect;
}
