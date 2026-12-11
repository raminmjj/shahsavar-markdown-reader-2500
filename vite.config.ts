import { defineConfig } from "vite";

export default defineConfig({
  build: { assetsInlineLimit: 0 },
  server: {
    host: "127.0.0.1",
    port: 17342,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
