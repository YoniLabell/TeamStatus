import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nativeScryptAlias } from "./build/native-scrypt.ts";

export default defineConfig({
  plugins: [react(), cloudflare()],
  resolve: { alias: nativeScryptAlias },
});
