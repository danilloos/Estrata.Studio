import { defineConfig } from "vitest/config";
import path from "node:path";

// Mesmo mapa do Metro e do tsconfig: `@/lib/*` → ../app/lib/*; `zod` só de movel/node_modules.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/lib\//, replacement: path.resolve(__dirname, "../app/lib") + "/" },
      { find: /^zod$/, replacement: path.resolve(__dirname, "node_modules/zod") },
    ],
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
