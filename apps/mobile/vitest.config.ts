import { configDefaults, defineConfig } from "vitest/config";

/** Logic tests run on vitest; *.component.test.tsx runs on
 * jest-expo + RNTL (slice 5) — never both. */
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "**/*.component.test.tsx"],
  },
});
