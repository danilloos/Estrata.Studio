import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { ARQUIVO_ANA, SENHA, unico } from "./ambiente";
import { linkDoConvite } from "./correio";
import { ativarConta, clicarAte, entrar, irPara, novoContexto, paginaInterativa, type Sessao } from "./sessao";

/** Vai à página, espera ela ficar interativa e abre o painel pelo botão (repete o clique se ele se perder). */
async function abrirPainel(page: Page, caminho: string, botao: string): Promise<void> {
  await irPara(page, caminho);
  await paginaInterativa(page);
  await clicarAte(
    () => page.getByRole("button", { name: botao }).click(),
    () => expect(page.getByRole("dialog"), `Esperava o painel abrir pelo botão "${botao}".`).toBeVisible({ timeout: 12_000 }),
  );
}

export type Cliente = { nome: string; slug: string; adminNome: string; adminEmail: string };

/** Contexto já logado como a administradora da plataforma (sessão guardada no preparo). */
export async function comoAna(browser: Browser): Promise<Sessao> {
  const ctx = await novoContexto(browser, { storageState: ARQUIVO_ANA });
  return { ctx, page: await ctx.newPage() };
}

/** Cria um cliente novo (concessão) pela tela da plataforma, com um administrador que já entra. Devolve o login dele. */
export async function criarClienteComAdmin(browser: Browser, ana: Page, rotulo: string): Promise<Cliente & Sessao & { projeto: string }> {
  const id = unico(rotulo);
  const cliente: Cliente = {
    nome: `Cliente ${id}`,
    slug: `c-${id}`.toLowerCase(),
    adminNome: `Admin ${id}`,
    adminEmail: `admin.${id}@exemplo.com.br`.toLowerCase(),
  };
  await abrirPainel(ana, "/admin/clientes", "+ Nova concessão");
  const painel = ana.getByRole("dialog");
  await painel.getByLabel("Nome", { exact: true }).fill(cliente.nome);
  await painel.getByLabel("Slug", { exact: true }).fill(cliente.slug);
  await painel.getByLabel("Nome do administrador da empresa").fill(cliente.adminNome);
  await painel.getByLabel("E-mail do administrador da empresa").fill(cliente.adminEmail);
  await painel.getByRole("button", { name: "Criar cliente e enviar convite" }).click();
  await expect(ana.getByText(cliente.nome).first(), `Esperava o cliente ${cliente.nome} na lista depois de criar.`).toBeVisible();
  await ativarConta(browser, await linkDoConvite(cliente.adminEmail));
  const sessao = await entrar(browser, cliente.adminEmail);
  const projeto = `Projeto ${id}`;
  await criarProjeto(sessao.page, projeto);
  return { ...cliente, ...sessao, projeto };
}

/** Cria um projeto (concessão rodoviária) do cliente. */
export async function criarProjeto(admin: Page, nome: string): Promise<void> {
  await abrirPainel(admin, "/admin/projetos", "+ Novo projeto");
  const painel = admin.getByRole("dialog");
  await painel.getByLabel("Nome", { exact: true }).fill(nome);
  await painel.getByRole("button", { name: /^Criar/ }).click();
  await expect(admin.getByRole("cell", { name: nome }), `Esperava o projeto ${nome} na lista depois de criar.`).toBeVisible();
}

/** Cria uma obra e entra nela (várias telas só abrem com uma obra ativa). */
export async function criarObraEEntrar(admin: Page, nome: string, codigo: string, contrato?: string): Promise<void> {
  await abrirPainel(admin, "/admin/obras", "+ Nova obra");
  const painel = admin.getByRole("dialog");
  await painel.getByLabel("Nome", { exact: true }).fill(nome);
  await painel.getByLabel("Código", { exact: true }).fill(codigo);
  if (contrato) await painel.getByLabel("Contrato (opcional)").fill(contrato);
  await painel.getByRole("button", { name: "Criar obra" }).click();
  await expect(admin.getByRole("cell", { name: nome }), `Esperava a obra ${nome} na lista depois de criar.`).toBeVisible();
  await entrarNaObra(admin, nome);
}

/** Visão geral; o apontador entra em Descarga e o fiscal da usina em Saídas de carga. */
const ENTRADA = /\/(home|descarga|saidas)/;

export async function entrarNaObra(page: Page, nome: string): Promise<void> {
  const botao = page.getByRole("button", { name: `Entrar na obra ${nome}` });
  let listasVazias = 0;
  let primeira = true;
  await expect(async () => {
    // A entrada de uma tentativa anterior pode ter terminado depois do prazo dela: não clica de novo numa página que já entrou.
    if (ENTRADA.test(page.url())) return;
    // Lista sem o cartão da obra (medido nas falhas do GitHub: a tela mostrava "Sua conta não tem obras vinculadas ainda"
    // com a obra recém-criada): repetir o clique na mesma página nunca ajuda, então recarrega a lista antes de clicar.
    if (primeira || (await botao.count()) === 0) {
      if (!primeira) listasVazias++;
      primeira = false;
      await irPara(page, "/obras");
      await paginaInterativa(page);
    }
    await botao.click();
    // Clique que dispara uma ação no servidor: clicar de novo cedo demais cancela a navegação em andamento. Só repete se
    // nada acontecer em 30 s (clique perdido de verdade).
    await expect(page, `Esperava entrar na obra ${nome} e chegar na tela de entrada.`).toHaveURL(ENTRADA, { timeout: 30_000 });
  }).toPass({ timeout: 100_000, intervals: [500, 1000, 2000] });
  // Fica visível no relatório que a lista veio vazia e foi recarregada (não esconde um possível defeito do aplicativo).
  if (listasVazias > 0) {
    try {
      test.info().annotations.push({ type: "lista-de-obras-recarregada", description: `${listasVazias}x sem o cartão da obra ${nome}` });
    } catch {
      /* fora de um caso */
    }
  }
}

/** Administrador do cliente convida alguém pela tela, a pessoa ativa a conta pelo link do correio e entra. */
export async function convidarEAtivar(
  browser: Browser,
  admin: Page,
  opcoes: { rotulo: string; papel?: string; entrar?: boolean },
): Promise<{ nome: string; email: string; sessao?: Sessao }> {
  const id = unico(opcoes.rotulo);
  const nome = `Pessoa ${id}`;
  const email = `${opcoes.rotulo}.${id}@exemplo.com.br`.toLowerCase();
  await convidar(admin, nome, email, opcoes.papel);
  await ativarConta(browser, await linkDoConvite(email));
  const sessao = opcoes.entrar ? await entrar(browser, email) : undefined;
  return { nome, email, sessao };
}

/** Só convida (deixa o convite pendente). */
export async function convidar(admin: Page, nome: string, email: string, papel?: string): Promise<void> {
  await abrirPainel(admin, "/admin/usuarios", "+ Convidar usuário");
  const painel = admin.getByRole("dialog");
  await painel.getByLabel("Nome", { exact: true }).fill(nome);
  await painel.getByLabel("E-mail", { exact: true }).fill(email);
  if (papel) await painel.locator("select").nth(1).selectOption({ label: papel });
  await painel.getByRole("button", { name: "Enviar convite" }).click();
  await expect(admin.getByRole("cell", { name: email }), `Esperava ${email} na lista de usuários depois do convite.`).toBeVisible();
}

/** Abre a ficha do usuário (lista de usuários, linha do e-mail). */
export async function abrirUsuario(admin: Page, email: string): Promise<void> {
  await irPara(admin, "/admin/usuarios");
  await paginaInterativa(admin);
  await clicarAte(
    () => admin.locator("tr", { hasText: email }).click(),
    () => expect(admin, `Esperava abrir a ficha de ${email}.`).toHaveURL(/\/admin\/usuarios\/[0-9a-f-]{36}/, { timeout: 30_000 }),
    100_000,
  );
  await paginaInterativa(admin);
}

/** Marca ou desmarca "Administrador deste cliente" e salva. Devolve a mensagem que a tela mostrou ("Salvo." ou a recusa). */
export async function definirAdministrador(admin: Page, ligado: boolean): Promise<string> {
  const caixa = admin.getByLabel("Administrador deste cliente");
  if (ligado) await caixa.check();
  else await caixa.uncheck();
  await admin.getByRole("button", { name: "Salvar", exact: true }).click();
  const resultado = admin.getByText("Salvo.").or(admin.locator("form p.text-status-block-text").first());
  await expect(resultado.first()).toBeVisible();
  return (await resultado.first().innerText()).trim();
}

/** Faz uma pessoa já ativa virar administradora do cliente (quem age já é administrador, ou é a plataforma assumindo). */
export async function promover(admin: Page, email: string): Promise<void> {
  await abrirUsuario(admin, email);
  const msg = await definirAdministrador(admin, true);
  expect(msg, `Esperava promover ${email} a administrador ("Salvo."), e a tela disse: ${msg}`).toBe("Salvo.");
}

/** A frase única de recusa do último administrador que entra; `final` é o ato ("bloquear o acesso", etc.). */
export function fraseUltimoAdmin(final: string): RegExp {
  return new RegExp(
    `Este é o último administrador que consegue entrar neste cliente\\. Promova outra pessoa a administrador, ou libere/reenvie o convite de quem já é, antes de ${final}\\. Nada foi alterado\\.`,
  );
}

/** Abre o diálogo de bloqueio na ficha do usuário (já aberta), digita o motivo e confirma. Não espera o resultado. */
export async function bloquearComMotivo(admin: Page, motivo: string): Promise<void> {
  const dialogo = admin.getByRole("dialog");
  await clicarAte(
    () => admin.getByRole("button", { name: "Bloquear acesso" }).click(),
    () => expect(dialogo, 'Esperava o diálogo "Bloquear o acesso?".').toBeVisible({ timeout: 12_000 }),
  );
  await dialogo.locator("textarea").fill(motivo);
  await dialogo.getByRole("button", { name: "Bloquear acesso" }).click();
}

/** Cancela a própria conta pelo perfil (entra na obra antes, porque o perfil só abre com obra ativa). Não espera o resultado. */
export async function cancelarMinhaConta(page: Page, obra: string): Promise<void> {
  await entrarNaObra(page, obra);
  await irPara(page, "/perfil");
  await paginaInterativa(page);
  await page.getByLabel("Senha atual").last().fill(SENHA);
  const dialogo = page.getByRole("dialog");
  await clicarAte(
    () => page.getByRole("button", { name: "Cancelar conta", exact: true }).click(),
    () => expect(dialogo, "Esperava o diálogo de cancelar a conta.").toBeVisible({ timeout: 12_000 }),
  );
  await dialogo.locator("textarea").fill("CANCELAR");
  await dialogo.getByRole("button", { name: "Cancelar minha conta" }).click();
}

/** A plataforma assume o cliente (pede motivo) e passa a operar nele. */
export async function assumirCliente(ana: Page, nomeCliente: string): Promise<void> {
  await irPara(ana, "/admin/usuarios");
  await paginaInterativa(ana);
  await clicarAte(
    () => ana.getByRole("button", { name: /^Cliente: / }).click(),
    () => expect(ana.getByRole("menuitem", { name: nomeCliente }), "Esperava o menu de clientes abrir.").toBeVisible({ timeout: 12_000 }),
  );
  await ana.getByRole("menuitem", { name: nomeCliente }).click();
  const dialogo = ana.getByRole("dialog");
  await dialogo.getByLabel("Detalhe", { exact: false }).fill("roteiro automático de tela");
  await dialogo.getByRole("button", { name: "Assumir cliente" }).click();
  await expect(ana.getByText(`Você está operando no cliente ${nomeCliente}`).first(), `Esperava operar como ${nomeCliente}.`).toBeVisible();
}

export { SENHA };
export type { BrowserContext };
