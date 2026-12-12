import { defineConfig } from "vite";

export default defineConfig({
  build: {
    // `npm run build` -> dist/ demo page; `vite build --mode lib` -> embeddable widget bundle.
    lib: process.env.LIB
      ? { entry: "src/ebird-county-dashboard.ts", formats: ["es"], fileName: "ebird-county-dashboard" }
      : undefined,
  },
});
