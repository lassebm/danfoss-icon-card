import { defineConfig } from "vitest/config";

// One self-contained ES module (Lit bundled in): the file the Marketplace installs as a
// dashboard resource.
export default defineConfig({
  build: {
    lib: {
      entry: "src/danfoss-icon-card.ts",
      formats: ["es"],
      fileName: () => "danfoss-icon-card.js",
    },
    target: "es2022",
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
