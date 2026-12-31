// Stub for react-native in the root vitest environment (aliased in
// vitest.config.ts): the real entry point is Flow-typed source that
// vite/rolldown cannot parse outside Metro. Only the surface that
// expo/lib/motion.ts touches at import or call time is provided.

export const Platform = { OS: "ios" };

export const AccessibilityInfo = {
  isReduceMotionEnabled: async (): Promise<boolean> => false,
  addEventListener: (_event: string, _listener: (value: boolean) => void) => ({
    remove: (): void => undefined,
  }),
};

export const Settings = {
  get: (_key: string): unknown => undefined,
  set: (_key: string, _value: unknown): void => undefined,
};
