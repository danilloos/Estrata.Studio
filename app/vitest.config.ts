import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
      "@/components": path.resolve(__dirname, "./components"),
      "@/lib": path.resolve(__dirname, "./lib"),
      "@/app": path.resolve(__dirname, "./app"),
      // `server-only` é um pacote Next.js runtime-only que não está em
      // node_modules como dependência física; em vitest vira no-op.
      // Sem isso, imports de queries.ts (e outros server-only) falham
      // a resolução do módulo.
      "server-only": path.resolve(__dirname, "./vitest.empty-module.ts"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
  },
});
