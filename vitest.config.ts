import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    // Native/expo modules cannot load in the root jsdom environment (the
    // real react-native is Flow-typed source; expo-router pulls in
    // expo-modules-core). Root suites that import expo/lib modules which
    // touch them run against the small stubs in src/test/stubs instead.
    // Exact-match regexes keep e.g. react-native-gesture-handler from
    // being swallowed by the react-native alias.
    alias: [
      { find: /^expo-router$/, replacement: path.resolve(__dirname, "./src/test/stubs/expo-router.ts") },
      { find: /^react-native$/, replacement: path.resolve(__dirname, "./src/test/stubs/react-native.ts") },
      {
        find: /^react-native-gesture-handler$/,
        replacement: path.resolve(__dirname, "./src/test/stubs/react-native-gesture-handler.ts"),
      },
      {
        find: /^react-native-reanimated$/,
        replacement: path.resolve(__dirname, "./src/test/stubs/react-native-reanimated.ts"),
      },
      {
        find: /^react-native-worklets$/,
        replacement: path.resolve(__dirname, "./src/test/stubs/react-native-worklets.ts"),
      },
      {
        find: /^@react-native-async-storage\/async-storage$/,
        replacement: path.resolve(__dirname, "./src/test/stubs/async-storage.ts"),
      },
      // expo/ modules resolve their own React copy from expo/node_modules;
      // sharing the root copy keeps a single hook dispatcher in tests.
      { find: /^react$/, replacement: path.resolve(__dirname, "./node_modules/react") },
      { find: /^react-dom$/, replacement: path.resolve(__dirname, "./node_modules/react-dom") },
      { find: "@", replacement: path.resolve(__dirname, "./src") },
    ],
  },
});
