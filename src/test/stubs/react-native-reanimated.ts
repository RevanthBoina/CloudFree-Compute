// Stub for react-native-reanimated in the root vitest environment
// (aliased in vitest.config.ts). Only the import-time and pure-path
// surface expo/lib/motion.ts touches is provided; animations never run.
export const cancelAnimation = (_value: unknown): void => undefined;
export const ReducedMotionConfig = (): null => null;
export const ReduceMotion = { System: "system", Always: "always", Never: "never" } as const;
export const useReducedMotion = (): boolean => false;
export const useSharedValue = (value: number): { value: number } => ({ value });
export const withDelay = (_delay: number, next: unknown): unknown => next;
export const withSpring = (value: unknown): unknown => value;
export const withTiming = (value: unknown): unknown => value;
