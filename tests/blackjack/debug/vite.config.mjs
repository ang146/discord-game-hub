import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Separate loopback-only development entry. Not part of the production client build.
export default defineConfig({
  root: fileURLToPath(new URL("../../..", import.meta.url)),
  publicDir: fileURLToPath(new URL("../../../client/public", import.meta.url)),
  plugins: [react()],
  server: { host: "127.0.0.1", port: 5174, strictPort: true },
});
