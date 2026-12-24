import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

const DEV_HOST = "127.0.0.1";
const DEV_PORT = 3004;

export default defineConfig({
  main: {},
  renderer: {
    root: "src/app",
    plugins: [react()],
    build: { rollupOptions: { input: "src/app/index.html" } },
    server: {
      host: DEV_HOST,
      port: DEV_PORT,
      // The hot-reload address below names the port, so it can't move.
      strictPort: true,
      // The page's own origin is app://okaeri in dev too, so Vite's client
      // can't tell from it where the dev server is.
      hmr: { host: DEV_HOST, clientPort: DEV_PORT },
    },
  },
});
