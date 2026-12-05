import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri 期望固定的开发端口，且不应监听 src-tauri
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1423,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "chrome105",
    minify: "esbuild",
    sourcemap: false,
  },
});
