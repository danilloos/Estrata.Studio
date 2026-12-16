import { chromium, type FullConfig } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { ANA_EMAIL, ARQUIVO_ANA, BASE, SENHA } from "./lib/ambiente";
import { ativarConta, entrarNaPagina, novoContexto } from "./lib/sessao";

/**
 * Preparo único: deixa a administradora da plataforma ativa e guarda a sessão dela.
 * A instalação (empresa e administradora) é criada antes, por `npm run instalacao:criar` (ver scripts/pilha.sh).
 * Com E2E_LINK_ADMIN (o link impresso por esse comando) a conta é ativada aqui; sem ele, a conta já deve existir.
 */
export default async function preparar(_config: FullConfig): Promise<void> {
  mkdirSync(".estado", { recursive: true });
  const browser = await chromium.launch();
  try {
    if (process.env.E2E_LINK_ADMIN) {
      await ativarConta(browser, process.env.E2E_LINK_ADMIN).catch(() => {
        // Link já usado numa execução anterior: a conta existe, segue para o login.
      });
    }
    const ctx = await novoContexto(browser, { baseURL: BASE });
    const page = await ctx.newPage();
    await entrarNaPagina(page, ANA_EMAIL, SENHA);
    await ctx.storageState({ path: ARQUIVO_ANA });
    await ctx.close();
  } finally {
    await browser.close();
  }
}
