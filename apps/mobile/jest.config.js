/** Slice 5: component tests (RNTL v14) for critical invariants.
 * Logic tests stay on vitest (*.test.ts); only *.component.test.tsx
 * runs here, so the two runners never double-run a file. */
module.exports = {
  preset: "jest-expo",
  testMatch: ["<rootDir>/src/**/*.component.test.tsx"],
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  // Workspace packages ship TS source (main: src/index.ts).
  // pnpm layout (.pnpm/<pkg>@<ver>/node_modules/<pkg>) defeats the
  // preset pattern, so match the package name anywhere in the path.
  transformIgnorePatterns: [
    "/node_modules/(?!.*((jest-)?react-native|@react-native|expo|@expo|react-navigation|@react-navigation|@study-platform|@testing-library|test-renderer|standard-navigation|@noble|@shopify))",
  ],
};
