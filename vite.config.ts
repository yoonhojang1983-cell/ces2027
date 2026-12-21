import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { devRelay } from "./scripts/dev-relay.mjs";

export default defineConfig(({ command }) => ({
  base: "/ces2027/",
  root: "app",
  publicDir: "../public",
  build: { outDir: "../dist", emptyOutDir: true, sourcemap: false },
  plugins: [
    react(),
    tailwindcss(),
    // The mock relay exists only on the local dev server; it never ships in a build.
    command === "serve" ? (devRelay() as Plugin) : null,
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["icons/*.png", "map/base.json"],
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,webp,json,woff2}"],
        globIgnores: ["**/og.png"], // the link preview card is for messengers, not the app
        // Web fonts (Pretendard from jsDelivr, Sora from Google Fonts) are kept after the first
        // load, so the app keeps its type offline. Until then the system font is used.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === "https://cdn.jsdelivr.net" || url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com",
            handler: "CacheFirst",
            options: { cacheName: "fonts", expiration: { maxEntries: 160, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] } },
          },
          // Company photos and video stills from other sites: kept once seen, so the list still has
          // its pictures in the halls where the network is poor.
          {
            // Not Google's own images (sign-in avatars, maps): only third-party pictures such as company photos.
            urlPattern: ({ request, url, sameOrigin }) => !sameOrigin && request.destination === "image" && url.protocol === "https:" && !/(^|\.)(google|googleusercontent|gstatic|ggpht)\.com$/.test(url.hostname),
            // CacheFirst: a hall Wi-Fi error page never replaces a photo that already loaded once.
            handler: "CacheFirst",
            options: { cacheName: "company-photos", expiration: { maxEntries: 110, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "/ces2027/index.html",
        // The privacy policy is a separate static page (linked from the Google sign-in screen).
        navigateFallbackDenylist: [/privacy\.html$/],
      },
      manifest: {
        id: "/ces2027/",
        name: "CES 2027 어시스턴트",
        short_name: "CES 2027",
        description: "CES 2027 참관단 현장 도우미",
        lang: "ko",
        start_url: "/ces2027/?app=1",
        scope: "/ces2027/",
        // Installed on a phone or tablet it opens full screen (no status or navigation bar);
        // where fullscreen is not offered it falls back to a normal app window.
        display: "fullscreen",
        display_override: ["fullscreen", "standalone"],
        orientation: "any",
        background_color: "#061A36",
        theme_color: "#0A1E3C",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        share_target: {
          action: "/ces2027/?share=1",
          method: "GET",
          params: { title: "title", text: "text", url: "url" },
        },
      },
    }),
  ],
  test: { root: ".", include: ["tests/**/*.test.ts"], environment: "node" },
}));
