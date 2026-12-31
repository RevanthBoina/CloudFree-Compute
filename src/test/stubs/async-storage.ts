// Stub for @react-native-async-storage/async-storage in the root
// vitest environment (aliased in vitest.config.ts): an in-memory no-op
// with the async shape callers expect.
const AsyncStorage = {
  getItem: async (_key: string): Promise<string | null> => null,
  setItem: async (_key: string, _value: string): Promise<void> => undefined,
  removeItem: async (_key: string): Promise<void> => undefined,
};

export default AsyncStorage;
