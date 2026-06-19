import { defineConfig } from "vite";

// Static single-page game; nothing fancy needed.
export default defineConfig({
  base: "./",
  server: { open: true },
});
