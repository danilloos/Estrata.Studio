import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { SENHA } from "./ambiente";

const OPCOES = { ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" } as const;

export type Sessao = { ctx: BrowserContext; page: Page };

/** Contexto novo (cookies separados) com as mesmas opções do roteiro. */
export async function novoContexto(browser: Browser, extra: Parameters<Browser["newContext"]>[0] = {}): Promise<BrowserContext> {
  return browser.newContext({ ...OPCOES, ...extra });
}

/** Abre o link de convite, define a senha, aceita os termos e deixa a conta ativa. */
export async function ativarConta(browser: Browser, link: string, senha = SENHA): Promise<void> {
  const ctx = await novoContexto(browser);
  try {
    const page = await ctx.newPage();
    await page.goto(link);
    await page.locator("#nova-senha").fill(senha);
    await page.locator("#nova-senha-confirmacao").fill(senha);
    await page.locator("input[type=checkbox]").nth(0).check();
    await page.locator("input[type=checkbox]").nth(1).check();
    await page.getByRole("button", { name: "Ativar conta" }).click();
    await expect(page, "Esperava sair da tela de convite depois de ativar a conta.").not.toHaveURL(/\/convite/);
  } finally {
    await ctx.close();
  }
}

/** Entra pela tela de login. */
export async function entrar(browser: Browser, email: string, senha = SENHA): Promise<Sessao> {
  const ctx = await novoContexto(browser);
  const page = await ctx.newPage();
  await entrarNaPagina(page, email, senha);
  return { ctx, page };
}

export async function entrarNaPagina(page: Page, email: string, senha = SENHA): Promise<void> {
  await page.goto("/login");
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page, `Esperava sair do login depois de entrar como ${email}.`).not.toHaveURL(/\/login/);
}
