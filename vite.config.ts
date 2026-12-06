import { defineConfig } from "vitest/config";

// One self-contained ES module (Lit bundled in): the file the Marketplace installs as a
// dashboard resource.
//
// `--mode dev` builds the same card under another name (file, element and card type all end in
// "-dev"), so that a work-in-progress build can be loaded next to the installed release: two
// resources cannot both define the same element.
export default defineConfig(({ mode }) => {
  const dev = mode === "dev";
  return {
    define: { __DEV_BUILD__: JSON.stringify(dev) },
    build: {
      lib: {
        entry: "src/danfoss-icon-card.ts",
        formats: ["es"],
        fileName: () => (dev ? "danfoss-icon-card-dev.js" : "danfoss-icon-card.js"),
      },
      target: "es2022",
      // The dev build is put beside the release build, not in its place.
      emptyOutDir: !dev,
    },
    test: {
      include: ["test/**/*.test.ts"],
    },
  };
});
