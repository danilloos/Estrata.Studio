import { expect, test, type Page } from "@playwright/test";
import { unico } from "../lib/ambiente";
import { planilhaXlsx } from "../lib/xlsx_minimo";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";
import { abrirUsuario, convidarEAtivar, entrarNaObra } from "../lib/usuarios";

// Contratos: o gestor cria um contrato com dois serviços e um aditivo, importa uma planilha de preços com data-base nova e vê os dois
// preços de cada serviço no histórico. A pessoa ligada à empresa vê só o contrato da empresa dela. O operador não tem o item no menu,
// é recusado pelo endereço direto e não vê o campo de valor ao lançar produção (o gestor vê). Dados fictícios.

const EMPRESA = "Empreiteira Exemplo"; // já criada pela semente de campo
const OUTRA_EMPRESA = "Empreiteira Outra";
const DATA_BASE_1 = "2026-01-01";
const DATA_BASE_2 = "2026-07-01";
const ARQUIVO = "precos-julho.xlsx";
const SEM_ACESSO = "Seu papel nesta obra não dá acesso a contratos.";

// Título das colunas da primeira linha: o sistema ignora acento e caixa (ver lib/contratos/planilha.ts).
const CABECALHO = ["codigo", "descricao", "unidade", "quantidade", "preco", "aditivo"];
const planilha = () =>
  planilhaXlsx("Servicos", [
    CABECALHO,
    ["S-01", "Fresagem do revestimento", "m2", 10, 11, null],
    ["S-02", "Capa de CBUQ", "t", 20, 3, null],
  ]);

const abrir = async (page: Page, rota: string) => {
  await irPara(page, rota);
  await paginaInterativa(page);
};
const abrirPainel = async (page: Page, botao: string) => {
  await clicarAte(
    () => page.getByRole("button", { name: botao }).click({ timeout: 5_000 }),
    () => expect(page.getByRole("dialog"), `Esperava o painel abrir pelo botão "${botao}".`).toBeVisible({ timeout: 5_000 }),
  );
};

/** Cria o contrato pelo painel "+ Novo contrato" e espera a tela do contrato novo. */
async function criarContrato(page: Page, numero: string, empresa: string): Promise<void> {
  await abrir(page, "/contratos");
  await abrirPainel(page, "+ Novo contrato");
  const painel = page.getByRole("dialog");
  await painel.locator("#contrato-numero").fill(numero);
  await painel.locator("#contrato-empresa").selectOption({ label: empresa });
  await painel.locator("#contrato-ini").fill(DATA_BASE_1);
  await painel.locator("#contrato-fim").fill("2027-12-31");
  await painel.locator("#contrato-data-base").fill(DATA_BASE_1);
  await painel.locator("#contrato-objeto").fill("Conservação do trecho fictício BR-999/BA");
  await painel.getByRole("button", { name: "Criar contrato" }).click();
  await expect(page, `Esperava abrir o contrato ${numero} depois de criar.`).toHaveURL(/\/contratos\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: `Contrato ${numero}` })).toBeVisible({ timeout: 30_000 });
}

/** Cadastra um serviço (com o primeiro preço) pelo painel "+ Novo serviço". */
async function novoServico(
  page: Page,
  s: { codigo: string; aditivo?: string; descricao: string; unidade: string; quantidade: string; preco: string },
): Promise<void> {
  await abrirPainel(page, "+ Novo serviço");
  const painel = page.getByRole("dialog");
  await painel.locator("#servico-codigo").fill(s.codigo);
  if (s.aditivo) await painel.locator("#servico-aditivo").fill(s.aditivo);
  await painel.locator("#servico-descricao").fill(s.descricao);
  await painel.locator("#servico-unidade").selectOption(s.unidade);
  await painel.locator("#servico-quantidade").fill(s.quantidade);
  await painel.locator("#servico-data-base").fill(DATA_BASE_1);
  await painel.locator("#servico-preco").fill(s.preco);
  await painel.getByRole("button", { name: "Cadastrar serviço" }).click();
  await expect(page.getByRole("dialog"), `Esperava o painel fechar depois de cadastrar o serviço ${s.codigo}.`).toHaveCount(0, { timeout: 30_000 });
}

test("Contratos: gestor cadastra e importa preços com data-base nova; pessoa da empresa lê só o contrato dela; operador sem acesso e sem valor na produção", async ({ browser }) => {
  test.setTimeout(600_000);
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, gestor: true, operador: true });
  const a = campo.admin.page;
  await a.setViewportSize({ width: 1280, height: 900 });

  // Segunda empresa do cliente, para o contrato que a pessoa da empresa não pode ver.
  await consultarBanco(`insert into empreiteira (tenant_id, nome) select tenant_id, '${OUTRA_EMPRESA}' from obra where id = '${campo.ids.obra}'`);
  const numeroA = `CTR-${unico("a").toUpperCase()}`;
  const numeroB = `CTR-${unico("b").toUpperCase()}`;

  // Gestor: contrato da empresa com dois serviços e um aditivo (mesmo código, aditivo escrito).
  const gestor = await entrar(browser, campo.gestor!.email);
  const g = gestor.page;
  await g.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(g, campo.obra);
  await abrir(g, "/contratos");
  await expect(g.getByText("Nenhum contrato ainda"), "Esperava a lista de contratos vazia.").toBeVisible({ timeout: 30_000 });
  await criarContrato(g, numeroA, EMPRESA);
  const urlContratoA = g.url();
  await expect(g.getByText("Nenhum serviço neste contrato")).toBeVisible({ timeout: 30_000 });
  await novoServico(g, { codigo: "S-01", descricao: "Fresagem do revestimento", unidade: "m2", quantidade: "10", preco: "10,50" });
  await novoServico(g, { codigo: "S-02", descricao: "Capa de CBUQ", unidade: "t", quantidade: "20", preco: "2,50" });
  await novoServico(g, { codigo: "S-01", aditivo: "Aditivo 1", descricao: "Fresagem do revestimento", unidade: "m2", quantidade: "5", preco: "10,50" });
  const servicos = g.getByTestId("contrato-servicos");
  await expect(servicos.getByRole("row"), "Esperava os dois serviços e o aditivo (3 linhas, mais o título).").toHaveCount(4, { timeout: 30_000 });
  await expect(servicos).toContainText("Aditivo 1");
  // 10 x 10,50 + 20 x 2,50 + 5 x 10,50 = 207,50
  await expect(g.getByTestId("contrato-detalhe")).toContainText("R$ 207,50");

  // Importação: data-base nova. A conferência não grava; depois de gravar, cada serviço tem dois preços no histórico.
  await abrirPainel(g, "Importar planilha");
  const importar = g.getByRole("dialog");
  await importar.locator("#importar-data-base").fill(DATA_BASE_2);
  await importar.locator("input[type=file]").setInputFiles({
    name: ARQUIVO,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: planilha(),
  });
  await expect(importar.getByRole("heading", { name: "Conferência do arquivo" }), "Esperava a conferência da planilha.").toBeVisible({ timeout: 60_000 });
  await expect(importar.getByText("0 serviços novos")).toBeVisible();
  await expect(importar.getByText("2 preços novos")).toBeVisible();
  await expect(importar.getByText("Problemas encontrados")).toHaveCount(0);
  await importar.getByRole("button", { name: "Gravar", exact: true }).click();
  await expect(importar.getByRole("heading", { name: "Importação concluída" }), "Esperava a importação concluída.").toBeVisible({ timeout: 60_000 });
  await expect(importar.getByText("0 serviços cadastrados e 2 preços gravados.")).toBeVisible();
  await importar.getByText("Fechar", { exact: true }).click();

  const historico = (codigo: string) => g.getByRole("list", { name: `Histórico de preços do serviço ${codigo}`, exact: true });
  await expect(historico("S-01"), "S-01 devia ter o preço novo e o antigo no histórico.").toContainText("01/07/2026: R$ 11,00", { timeout: 30_000 });
  await expect(historico("S-01")).toContainText("01/01/2026: R$ 10,50");
  await expect(historico("S-02")).toContainText("01/07/2026: R$ 3,00");
  await expect(historico("S-02")).toContainText("01/01/2026: R$ 2,50");
  // O aditivo não estava na planilha: fica com um preço só (R$ 10,50 x 5 = 52,50). 10 x 11 + 20 x 3 + 52,50 = 222,50.
  await expect(historico("S-01, Aditivo 1")).toContainText("01/01/2026: R$ 10,50");
  await expect(g.getByTestId("contrato-detalhe")).toContainText("R$ 222,50");

  // Contrato da outra empresa: a pessoa ligada à primeira não pode vê-lo.
  await criarContrato(g, numeroB, OUTRA_EMPRESA);
  await novoServico(g, { codigo: "Z-01", descricao: "Serviço de outra empresa", unidade: "vb", quantidade: "1", preco: "99,00" });
  const urlContratoB = g.url();
  await abrir(g, "/contratos");
  const listaGestor = g.getByTestId("contratos-lista");
  await expect(listaGestor, "O gestor devia ver os dois contratos.").toContainText(numeroA, { timeout: 30_000 });
  await expect(listaGestor).toContainText(numeroB);

  // Pessoa da empresa: o administrador liga a pessoa à empresa pela ficha dela; ela lê só o contrato da empresa, sem botões de escrita.
  const pessoa = await convidarEAtivar(browser, a, { rotulo: "emp", papel: "Visualizador" });
  await abrirUsuario(a, pessoa.email);
  await a.locator("#usuario-empresa-select").selectOption({ label: EMPRESA });
  await a.getByRole("button", { name: "Salvar empresa" }).click();
  await expect(a.getByRole("status").filter({ hasText: "Salvo." }), "Esperava a empresa salva na ficha da pessoa.").toBeVisible({ timeout: 30_000 });
  const daEmpresa = await entrar(browser, pessoa.email);
  const e = daEmpresa.page;
  await e.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(e, campo.obra);
  // O grupo do menu pode estar recolhido: o item existe na página mesmo assim.
  await expect(e.locator('a[href="/contratos"]'), "A pessoa da empresa devia ter o item Contratos no menu.").toHaveCount(1, { timeout: 30_000 });
  await abrir(e, "/contratos");
  const listaEmpresa = e.getByTestId("contratos-lista");
  await expect(listaEmpresa, "A pessoa da empresa devia ver o contrato da empresa dela.").toContainText(numeroA, { timeout: 30_000 });
  await expect(listaEmpresa).not.toContainText(numeroB);
  await expect(e.getByRole("button", { name: "+ Novo contrato" })).toHaveCount(0);
  await abrir(e, urlContratoA);
  await expect(e.getByRole("heading", { name: `Contrato ${numeroA}` })).toBeVisible({ timeout: 30_000 });
  await expect(e.getByRole("list", { name: "Histórico de preços do serviço S-01", exact: true })).toContainText("01/07/2026: R$ 11,00");
  for (const botao of ["+ Novo serviço", "Importar planilha", "+ Novo preço", "Editar contrato", "Encerrar contrato"]) {
    await expect(e.getByRole("button", { name: botao }), `A pessoa da empresa não devia ver "${botao}".`).toHaveCount(0);
  }
  await abrir(e, urlContratoB);
  await expect(e.getByRole("heading", { name: "Página não encontrada" }), "O contrato de outra empresa devia dar página não encontrada.").toBeVisible({ timeout: 30_000 });
  await expect(e.getByText(numeroB)).toHaveCount(0);
  await daEmpresa.ctx.close();

  // Valor na produção: o gestor abre um período e vê o campo de valor; o operador lança produção sem ele.
  await abrir(g, "/producao");
  await abrirPainel(g, "+ Novo período");
  await g.getByTestId("novo-periodo-mes").fill("2026-07");
  await g.getByTestId("novo-periodo-submit").click();
  await expect(g, "Esperava abrir o período de medição novo.").toHaveURL(/\/producao\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const urlPeriodo = g.url();
  await paginaInterativa(g);
  await expect(g.getByTestId("periodo-kpis"), "O gestor devia ver o valor total do período.").toContainText("Valor total", { timeout: 30_000 });
  await abrirPainel(g, "+ Nova produção");
  await expect(g.locator("#valor_unitario"), "O gestor devia ver o campo de valor unitário.").toBeVisible();

  // Operador: sem o item Contratos no menu, recusado pelo endereço direto, sem o campo de valor na produção.
  const operador = await entrar(browser, campo.operador!.email);
  const o = operador.page;
  await o.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(o, campo.obra);
  await expect(o.locator('a[href="/producao"]'), "O menu do operador devia estar na tela.").toHaveCount(1, { timeout: 30_000 });
  await expect(o.locator('a[href="/contratos"]'), "O operador não devia ter o item Contratos no menu.").toHaveCount(0);
  await abrir(o, "/contratos");
  await expect(o.getByRole("alert").filter({ hasText: SEM_ACESSO }), "Esperava a recusa do operador pelo endereço direto.").toBeVisible({ timeout: 30_000 });
  await expect(o.getByTestId("contratos-lista")).toHaveCount(0);
  await abrir(o, urlContratoA);
  await expect(o.getByRole("alert").filter({ hasText: SEM_ACESSO }), "Esperava a recusa do operador no contrato pelo endereço direto.").toBeVisible({ timeout: 30_000 });
  await abrir(o, urlPeriodo);
  await expect(o.getByTestId("periodo-kpis")).toBeVisible({ timeout: 30_000 });
  await expect(o.getByTestId("periodo-kpis"), "O operador não devia ver o valor total do período.").not.toContainText("Valor total");
  await abrirPainel(o, "+ Nova produção");
  await expect(o.locator("#quantidade"), "O painel de produção devia abrir para o operador.").toBeVisible();
  await expect(o.locator("#valor_unitario"), "O operador não devia ver o campo de valor unitário.").toHaveCount(0);

  // O operador lança a produção sem valor; o gestor informa o valor na lista. O operador não vê o botão.
  await o.getByTestId("producao-trecho-rodovia").fill("BR-999");
  await o.getByTestId("producao-trecho-km_inicial").fill("1");
  await o.getByTestId("producao-trecho-km_final").fill("2");
  await o.getByTestId("producao-trecho-latitude").fill("-12.5");
  await o.getByTestId("producao-trecho-longitude").fill("-38.5");
  await o.getByTestId("producao-empreiteira_id").selectOption({ index: 1 });
  await o.getByTestId("producao-quantidade").fill("100");
  await o.getByTestId("producao-submit").click();
  await expect(o.getByTestId("producao-form-success"), "Esperava a produção do operador salva.").toBeVisible({ timeout: 30_000 });
  await expect(o.getByText(/Informar valor|Alterar valor/), "O operador não devia ver 'Informar valor' na lista.").toHaveCount(0);
  await operador.ctx.close();

  await abrir(g, urlPeriodo);
  const listaProducao = g.getByTestId("producao-listagem");
  await expect(listaProducao.getByRole("button", { name: "Informar valor" }), "O gestor devia ver 'Informar valor' na linha sem valor.").toBeVisible({ timeout: 30_000 });
  await listaProducao.getByRole("button", { name: "Informar valor" }).click();
  const valorDialogo = g.getByRole("dialog");
  await valorDialogo.getByLabel("Valor unitário (R$)").fill("12,50");
  await valorDialogo.getByRole("button", { name: "Gravar valor" }).click();
  // 100 x 12,50 = 1.250,00
  await expect(listaProducao, "A linha devia mostrar o valor depois de informar.").toContainText("R$ 1.250,00", { timeout: 30_000 });
  await expect(listaProducao.getByRole("button", { name: "Alterar valor" })).toBeVisible();
  await gestor.ctx.close();
});
