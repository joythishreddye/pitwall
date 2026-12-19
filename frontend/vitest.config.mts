import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for plain functions under lib/, and for the look's own code in look/ (the e2e specs in e2e/ and the
// shots in look/ run on Playwright, not here).
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["lib/**/*.test.ts", "look/**/*.test.ts"],
    environment: "node",
  },
});
