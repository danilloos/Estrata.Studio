import { defineConfig } from "@playwright/test";
import { BASE } from "./lib/ambiente";

// Roteiro de tela: cada caso cria os próprios usuários e clientes (nomes únicos por execução), então pode rodar em
// paralelo sem um atrapalhar o outro. O que é compartilhado (a conta da administradora da plataforma) vem do preparo.
export default defineConfig({
  testDir: "./casos",
  globalSetup: "./preparar.ts",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: true,
  // No GitHub, um navegador por vez: com 2 workers o Chromium caía no meio de casos sem relação entre si ("Target page,
  // context or browser has been closed"), e os mesmos casos passam em sequência no servidor local.
  workers: process.env.GITHUB_ACTIONS ? 1 : process.env.CI ? 2 : 4,
  // Uma repetição só no CI (2 núcleos, servidor lento): cada caso cria cliente e dados novos, então repetir é seguro.
  // Quem passou só na repetição aparece como "flaky" no resumo; é para olhar, não para ignorar.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  outputDir: "resultado/capturas",
  use: {
    baseURL: BASE,
    // Sem prazo por ação, um clique que nunca fica possível (botão desabilitado depois de um envio lento) trava até o fim do caso
    // e os repetidores (`clicarAte`, `toPass`) nem chegam a tentar de novo.
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    ignoreHTTPSErrors: true,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "off",
  },
  // `--disable-dev-shm-usage`: em contêiner o /dev/shm costuma ser pequeno (64 MB no padrão do Docker); usa /tmp no lugar.
  // Precaução comum, não foi o que derrubou o navegador nas medições (ali foi prender o próprio navegador a 2 núcleos).
  // `channel: "chromium"`: navegador completo sem janela. O reduzido (headless shell), padrão do Playwright, encerrava a si mesmo
  // (SIGTRAP, sempre no mesmo endereço, com 8 GB de memória livres) em 3 de 48 execuções no GitHub.
  projects: [{ name: "chromium", use: { browserName: "chromium", channel: "chromium", launchOptions: { args: ["--disable-dev-shm-usage"] } } }],
});
