// Stub for react-native-worklets in the root vitest environment
// (aliased in vitest.config.ts): scheduleOnRN just calls through.
export const scheduleOnRN = (fn: (...args: unknown[]) => void, ...args: unknown[]): void => {
  fn(...args);
};
