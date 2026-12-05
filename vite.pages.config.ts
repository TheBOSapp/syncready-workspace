// Static build for GitHub Pages: `vite build --config vite.pages.config.ts` → dist-pages/.
// BASE_PATH is set by .github/workflows/pages.yml to "/<repo-name>/".
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("./pages", import.meta.url));
const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root,
  base: process.env.BASE_PATH || "./",
  envDir: projectRoot,
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  publicDir: fileURLToPath(new URL("./public", import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL("./dist-pages", import.meta.url)),
    emptyOutDir: true,
    // redirect.html receives the answer of the Microsoft sign-in (required by MSAL v5).
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./pages/index.html", import.meta.url)),
        redirect: fileURLToPath(new URL("./pages/redirect.html", import.meta.url)),
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: null,
      filename: "sw.js",
      manifest: {
        name: "The BOS — Business Operating System",
        short_name: "The BOS",
        description: "Projekty, zadania, finanse, zespół i procesy firmy w jednym systemie.",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#111827",
        theme_color: "#111827",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,ico,webmanifest}"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallbackDenylist: [/redirect\.html/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === "https://cdnjs.cloudflare.com",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "bos-cdn" },
          },
        ],
      },
    }),
  ],
});
