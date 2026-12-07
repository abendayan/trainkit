import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import expl from "./api/expl.js";
import sync from "./api/sync.js";
import authSession from "./api/auth-session.js";
import health from "./api/health.js";
import coaching from "./api/coaching-state.js";
import delivery from "./api/coaching-delivery.js";
import push from "./api/coaching-push.js";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // Only the publishable key enters browser code. Server secrets stay in Node.
  if (env.CLERK_SECRET_KEY) process.env.CLERK_SECRET_KEY = env.CLERK_SECRET_KEY;
  if (env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  return {
  define: {
    "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || ""),
  },
  plugins: [
    react(),
    {
      name: "trainkit-local-plan-proxy",
      configureServer(server) {
        server.middlewares.use("/api/coaching-state", (req, res) => { void coaching(req, res); });
        server.middlewares.use("/api/coaching-delivery", (req, res) => { void delivery(req, res); });
        server.middlewares.use("/api/coaching-push", (req, res) => { void push(req, res); });
        server.middlewares.use("/api/health", (req, res) => {
          void health(req, res);
        });
        server.middlewares.use("/api/auth-session", (req, res) => {
          void authSession(req, res);
        });
        server.middlewares.use("/api/sync", (req, res) => {
          void sync(req, res);
        });
        server.middlewares.use("/api/expl", (req, res) => {
          void expl(req, res);
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use("/api/coaching-state", (req, res) => { void coaching(req, res); });
        server.middlewares.use("/api/coaching-delivery", (req, res) => { void delivery(req, res); });
        server.middlewares.use("/api/coaching-push", (req, res) => { void push(req, res); });
        server.middlewares.use("/api/health", (req, res) => {
          void health(req, res);
        });
        server.middlewares.use("/api/auth-session", (req, res) => {
          void authSession(req, res);
        });
        server.middlewares.use("/api/sync", (req, res) => {
          void sync(req, res);
        });
        server.middlewares.use("/api/expl", (req, res) => {
          void expl(req, res);
        });
      },
    },
    {
      name: "trainkit-offline-shell",
      generateBundle(_, bundle) {
        const assets = Object.keys(bundle)
          .filter((name) => name.startsWith("assets/"))
          .map((name) => `/${name}`);
        // Asset-only brand changes must also invalidate the installed web shell.
        const brandFiles = ["trainkit-flow-favicon-48.png","trainkit-flow-192.png","trainkit-flow-512.png","trainkit-flow-apple-touch-180.png","trainkit-flow-maskable-512.png","manifest.webmanifest","icon.svg","apple-touch-icon.png","icon-192.png","icon-512.png"];
        const hash = createHash("sha256").update(assets.sort().join("|"));
        for (const file of brandFiles) hash.update(readFileSync(new URL("./public/"+file, import.meta.url)));
        const build = hash.digest("hex").slice(0, 12);
        const source = readFileSync(
          new URL("./scripts/sw.template.js", import.meta.url),
          "utf8",
        )
          .replace("__BUILD__", build)
          .replace("__ASSET_MANIFEST__", JSON.stringify(assets));
        this.emitFile({ type: "asset", fileName: "sw.js", source });
      },
    },
  ],
  test: { environment: "node" },
  };
});
