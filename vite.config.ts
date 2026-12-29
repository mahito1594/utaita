import solid from "@solidjs/vite-plugin";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Loaded without the VITE_ prefix on purpose: the instance URL is used
  // only here, by the dev server's proxy, and stays out of the client bundle.
  // Destructured: satisfies both noPropertyAccessFromIndexSignature (no dot
  // access on an index signature) and Biome's useLiteralKeys (no bracket).
  const env = loadEnv(mode, process.cwd(), "");
  const { DEV_INSTANCE_URL: target } = env;
  const entry = target ? { target, changeOrigin: true } : undefined;
  return {
    plugins: [solid()],
    build: {
      license: { fileName: "THIRD_PARTY_LICENSES.md" },
    },
    ...(entry
      ? {
          server: {
            proxy: {
              "/api": entry,
              // RegExp on purpose: a plain "/oauth" key prefix-matches the
              // SPA's own /oauth-callback route and would forward the OAuth
              // return leg to the instance.
              "^/oauth(/|$)": entry,
              "/nodeinfo": entry,
              // Stylesheets and logo of the instance's own authorize page.
              "/static-fe": entry,
              "/favicon.png": entry,
            },
          },
        }
      : {}),
  };
});
