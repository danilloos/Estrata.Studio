import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { SENHA } from "./ambiente";

const OPCOES = { ignoreHTTPSErrors: true, locale: "pt-BR", timezoneId: "America/Sao_Paulo" } as const;

export type Sessao = { ctx: BrowserContext; page: Page };

/**
 * O HTML chega antes da parte interativa (hidratação): um clique ou texto digitado antes dela se perde (mesmo sintoma do
 * defeito conhecido "o primeiro clique se perde"; no GitHub, com 2 núcleos, aparece com frequência). Espera a página sossegar.
 */
export async function paginaInterativa(page: Page): Promise<void> {
  // Prazo limitado: página com conexão aberta de propósito nunca "sossega"; nesse caso segue (os repetidores cobrem).
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
}

/** Clica e confere o efeito; se o clique se perdeu (página ainda sem hidratar), clica de novo, até o efeito aparecer. */
export async function clicarAte(clicar: () => Promise<void>, efeito: () => Promise<void>, timeout = 60_000): Promise<void> {
  await expect(async () => {
    await clicar();
    await efeito();
  }).toPass({ timeout, intervals: [500, 1000, 2000] });
}

/** Contexto novo (cookies separados) com as mesmas opções do roteiro. */
export async function novoContexto(browser: Browser, extra: Parameters<Browser["newContext"]>[0] = {}): Promise<BrowserContext> {
  return browser.newContext({ ...OPCOES, ...extra });
}

/** Abre o link de convite, define a senha, aceita os termos e deixa a conta ativa. */
export async function ativarConta(browser: Browser, link: string, senha = SENHA): Promise<void> {
  const ctx = await novoContexto(browser);
  try {
    const page = await ctx.newPage();
    // O convite vale uma vez só: o que se repete é a espera pela página interativa, não o envio.
    await irPara(page, link);
    await paginaInterativa(page);
    await page.locator("#nova-senha").fill(senha);
    await page.locator("#nova-senha-confirmacao").fill(senha);
    await page.locator("input[type=checkbox]").nth(0).check();
    await page.locator("input[type=checkbox]").nth(1).check();
    await clicarAte(
      () => page.getByRole("button", { name: "Ativar conta" }).click(),
      () => expect(page, "Esperava sair da tela de convite depois de ativar a conta.").not.toHaveURL(/\/convite/, { timeout: 30_000 }),
      100_000,
    );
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

/**
 * Abre o endereço; repete se a rede do navegador oscilar (ERR_NETWORK_CHANGED aparece quando a máquina muda de interface
 * de rede no meio da carga, o que acontece em servidor compartilhado e não diz nada sobre o aplicativo).
 */
export async function irPara(page: Page, caminho: string): Promise<void> {
  const fim = Date.now() + 60_000;
  for (let pausa = 500; ; pausa = Math.min(pausa * 2, 2000)) {
    // Página já fechada (navegador caiu ou contexto fechado): repetir não adianta, só gasta 60 s e esconde a causa.
    if (page.isClosed()) throw new Error(`A página já estava fechada ao abrir ${caminho} (o navegador ou o contexto caiu antes).`);
    try {
      await page.goto(caminho);
      return;
    } catch (e) {
      if (Date.now() + pausa >= fim) throw e;
      await new Promise((r) => setTimeout(r, pausa));
    }
  }
}

/**
 * Entra pela tela de login. Se o botão não habilitar ou a entrada não completar (envio perdido, página sem hidratar), recarrega
 * a tela e tenta de novo, em vez de esperar até o fim do prazo do caso.
 */
export async function entrarNaPagina(page: Page, email: string, senha = SENHA): Promise<void> {
  await expect(async () => {
    await page.goto("/login");
    await paginaInterativa(page);
    await page.locator("#login-email").fill(email);
    await page.locator("#login-password").fill(senha);
    const botao = page.getByRole("button", { name: "Entrar" });
    await expect(botao, "Esperava o botão Entrar habilitado.").toBeEnabled({ timeout: 10_000 });
    await botao.click();
    await expect(page, `Esperava sair do login depois de entrar como ${email}.`).not.toHaveURL(/\/login/, { timeout: 25_000 });
  }).toPass({ timeout: 100_000, intervals: [1000, 2000] });
}
