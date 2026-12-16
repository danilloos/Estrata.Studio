import { defineConfig } from "@playwright/test";
import { BASE } from "./lib/ambiente";

// Roteiro de tela: cada caso cria os próprios usuários e clientes (nomes únicos por execução), então pode rodar em
// paralelo sem um atrapalhar o outro. O que é compartilhado (a conta da administradora da plataforma) vem do preparo.
export default defineConfig({
  testDir: "./casos",
  globalSetup: "./preparar.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 3 : 4,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  outputDir: "resultado/capturas",
  use: {
    baseURL: BASE,
    ignoreHTTPSErrors: true,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "off",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
