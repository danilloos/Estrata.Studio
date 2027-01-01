import { expect, test, type Page } from "@playwright/test";
import { planilhaXlsx } from "../lib/xlsx_minimo";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";
import { convidarEAtivar, entrarNaObra } from "../lib/usuarios";

// Monitoração do pavimento: o administrador cadastra o limite de IRI (4,00); o gestor cria a campanha e importa a planilha padrão com três
// segmentos (3,00; 3,80; 4,50), que saem como Atende, Em risco e Não atende; o mesmo arquivo de novo é recusado; a carga é cancelada com
// motivo e o resumo esvazia. Operador escreve na concessão mas não cadastra limite; o leitor só olha. Dados fictícios: BR-999/BA.

const LIMITE_IRI = "4,00";
const ARQUIVO = "leituras-exemplo.xlsx";
const MOTIVO = "planilha enviada por engano";
const JA_CARREGADO = "Este arquivo já foi carregado nesta campanha.";

// Cabeçalho da aba Leituras da planilha-modelo (public/modelos): "Rótulo (código)"; o sistema lê o código entre parênteses.
const CABECALHO = [
  "Rodovia (rodovia)", "UF (uf)", "Pista (pista)", "Sentido (sentido)", "Faixa (faixa)", "Km inicial (km_ini)", "Km final (km_fim)",
  "Latitude (lat)", "Longitude (lon)", "Parâmetro (parametro)", "Valor (valor)", "Data da medição (medido_em)", "Observação (observacao)",
];
// Três segmentos de 200 m no km escrito (referência SNV): 120,0 a 120,6.
const SEGMENTOS: [number, number, number][] = [
  [120, 120.2, 3],
  [120.2, 120.4, 3.8],
  [120.4, 120.6, 4.5],
];
const planilha = () =>
  planilhaXlsx("Leituras", [
    CABECALHO,
    ...SEGMENTOS.map(([ini, fim, valor]) => ["BR-999", "BA", "principal", "crescente", "1", ini, fim, null, null, "IRI", valor, "10/03/2026", null]),
  ]);

const abrir = async (page: Page, rota: string) => {
  await irPara(page, rota);
  await paginaInterativa(page);
};
const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
};
const abrirPainel = async (page: Page, botao: string) => {
  await clicarAte(
    () => page.getByRole("button", { name: botao }).click({ timeout: 5_000 }),
    () => expect(page.getByRole("dialog"), `Esperava o painel abrir pelo botão "${botao}".`).toBeVisible({ timeout: 5_000 }),
  );
};
const enviar = async (page: Page) => {
  await page.locator("input[type=file]").setInputFiles({
    name: ARQUIVO,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: planilha(),
  });
  await expect(page.getByRole("heading", { name: "Conferência do arquivo" }), "Esperava a prévia da planilha.").toBeVisible({ timeout: 60_000 });
};

test("Monitoração do pavimento: limite, campanha, carga com três situações, repetição recusada e cancelamento com motivo", async ({ browser }) => {
  test.setTimeout(600_000);
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, gestor: true, operador: true });
  const a = campo.admin.page;
  await a.setViewportSize({ width: 1280, height: 900 });

  // Referência de km da concessão (0267): SNV 120 a 130 = PER 20 a 30, traçado inventado. É ela que converte o km escrito na planilha.
  await consultarBanco(`insert into km_referencia (tenant_id, projeto_id, rodovia, uf, versao_snv, trecho_snv, km_snv_ini, km_snv_fim, km_per_ini, km_per_fim, geom, fonte)
    select tenant_id, projeto_id, 'BR-999', 'BA', '2026', 'BR-999-EX1', 120, 130, 20, 30,
           st_setsrid(st_makeline(st_makepoint(-41.5, -12.0), st_makepoint(-41.5, -12.09)), 4326), 'eixo inventado do roteiro'
      from obra where id = '${campo.ids.obra}'`);

  // Administrador: sem limite a tela diz isso; cadastra o limite de IRI e ele aparece na lista.
  await abrir(a, "/pavimento/limites");
  await expect(a.getByText("Nenhum limite cadastrado")).toBeVisible({ timeout: 30_000 });
  await abrirPainel(a, "+ Novo limite");
  await cabeNaTela(a, "Limites com o painel aberto");
  const painel = a.getByRole("dialog");
  await painel.locator("#lim-valor-novo").fill(LIMITE_IRI);
  await painel.locator("#lim-ini-novo").fill("2026-01-01");
  await painel.locator("#lim-fonte-novo").fill("Contrato fictício, anexo 1");
  await painel.getByRole("button", { name: "Salvar limite" }).click();
  await expect(a.getByTestId("pavimento-limites"), "Esperava o limite de IRI na lista.").toContainText(`Máximo ${LIMITE_IRI}`, { timeout: 30_000 });
  await expect(a.getByTestId("pavimento-limites")).toContainText("Contratual");
  await expect(a.getByRole("button", { name: "Editar" }).first(), "O administrador devia poder editar o limite.").toBeVisible();

  // Gestor: vê o limite, não o edita; cria a campanha.
  const gestor = await entrar(browser, campo.gestor!.email);
  const g = gestor.page;
  await g.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(g, campo.obra);
  await abrir(g, "/pavimento/limites");
  await expect(g.getByTestId("pavimento-limites")).toContainText(`Máximo ${LIMITE_IRI}`, { timeout: 30_000 });
  await expect(g.getByText("Só o administrador do cliente cadastra e edita limites.")).toBeVisible();
  await expect(g.getByRole("button", { name: "+ Novo limite" })).toHaveCount(0);
  await expect(g.getByRole("button", { name: "Editar" })).toHaveCount(0);

  await abrir(g, "/pavimento");
  await expect(g.getByText("Nenhuma campanha ainda")).toBeVisible({ timeout: 30_000 });
  await abrirPainel(g, "+ Nova campanha");
  const nome = `Campanha ${campo.contrato}`;
  await g.getByRole("dialog").locator("#campanha-nome").fill(nome);
  await g.getByRole("dialog").locator("#campanha-executora").fill("Empreiteira Exemplo");
  await g.getByRole("dialog").getByRole("button", { name: "Criar campanha" }).click();
  const tabelaCampanhas = g.getByTestId("pavimento-campanhas");
  await expect(tabelaCampanhas, "Esperava a campanha na lista.").toContainText(nome, { timeout: 30_000 });
  await expect(tabelaCampanhas).toContainText("Empreiteira Exemplo");
  await expect(tabelaCampanhas).toContainText("Sem leituras ainda");
  await clicarAte(
    () => tabelaCampanhas.getByRole("link", { name: nome }).click({ timeout: 5_000 }),
    () => expect(g, "Esperava abrir a campanha.").toHaveURL(/\/pavimento\/[0-9a-f-]{36}$/, { timeout: 10_000 }),
  );
  const campanha = g.url().split("/").pop()!;
  await expect(g.getByText("Nenhuma leitura nesta campanha")).toBeVisible({ timeout: 30_000 });

  // Importação: a prévia mostra o que foi entendido, nada foi gravado; depois de gravar, o resumo traz os três trechos de 200 m.
  await abrir(g, `/pavimento/${campanha}/importar`);
  await enviar(g);
  await expect(g.getByText("3 segmentos no arquivo")).toBeVisible();
  await expect(g.getByText("3 segmentos usaram o km escrito na planilha")).toBeVisible();
  await expect(g.getByText("IRI: 3")).toBeVisible();
  await expect(g.getByText("Problemas encontrados")).toHaveCount(0);
  await cabeNaTela(g, "Importação com a prévia");
  await g.getByRole("button", { name: "Gravar", exact: true }).click();
  await expect(g.getByRole("heading", { name: "Carga gravada" }), "Esperava a carga gravada.").toBeVisible({ timeout: 60_000 });

  await abrir(g, "/pavimento");
  await expect(g.getByTestId("pavimento-campanhas")).toContainText("IRI: 0,20 km", { timeout: 30_000 });
  await cabeNaTela(g, "Lista de campanhas");

  await abrir(g, `/pavimento/${campanha}`);
  const linhaResumo = g.getByTestId("pavimento-resumo").getByRole("row").nth(1);
  await expect(linhaResumo).toContainText("Irregularidade longitudinal (IRI)", { timeout: 30_000 });
  await expect(linhaResumo).toContainText("BR-999/BA");
  const celulas = linhaResumo.getByRole("cell");
  // Lidos, atende, em risco, não atende, sem leitura, sem limite (km de faixa).
  for (const [i, km] of ["0,60", "0,20", "0,20", "0,20", "0,00", "0,00"].entries()) {
    await expect(celulas.nth(5 + i), `Coluna ${5 + i} do resumo.`).toHaveText(km);
  }
  await clicarAte(
    () => linhaResumo.getByRole("link", { name: /^Ver segmentos/ }).click({ timeout: 5_000 }),
    () => expect(g, "Esperava abrir os segmentos do trecho.").toHaveURL(/parametro=IRI/, { timeout: 10_000 }),
  );
  const segmentos = g.getByTestId("pavimento-segmentos");
  await expect(g.getByText("3 segmentos neste trecho")).toBeVisible({ timeout: 30_000 });
  const linha = (km: string) => segmentos.getByRole("row").filter({ hasText: km });
  // Km escrito em SNV, convertido para PER (SNV 120 = PER 20); o limite aparece com a fonte.
  await expect(linha("120,000 a 120,200")).toContainText("20,000 a 20,200 PER");
  await expect(linha("120,000 a 120,200")).toContainText("Atende");
  await expect(linha("120,200 a 120,400")).toContainText("Em risco");
  await expect(linha("120,400 a 120,600")).toContainText("Não atende");
  await expect(linha("120,400 a 120,600")).toContainText("4,50");
  await expect(linha("120,400 a 120,600")).toContainText(LIMITE_IRI);
  await expect(linha("120,400 a 120,600")).toContainText("Contrato fictício, anexo 1");
  await expect(linha("120,400 a 120,600")).toContainText("km escrito na planilha");
  await cabeNaTela(g, "Detalhe da campanha com os segmentos");
  await expect(g.getByTestId("pavimento-cargas")).toContainText(ARQUIVO);
  await expect(g.getByTestId("pavimento-cargas")).toContainText("Em vigor");

  // O mesmo arquivo de novo: a conferência passa, a gravação é recusada com a frase do banco e nada muda.
  await abrir(g, `/pavimento/${campanha}/importar`);
  await enviar(g);
  await g.getByRole("button", { name: "Gravar", exact: true }).click();
  await expect(g.getByRole("alert").filter({ hasText: JA_CARREGADO }), "Esperava a recusa do arquivo repetido.").toBeVisible({ timeout: 60_000 });
  await expect(g.getByRole("heading", { name: "Carga gravada" })).toHaveCount(0);

  // Operador: escreve na concessão (campanha, importar, cancelar), mas não cadastra limite.
  const operador = await entrar(browser, campo.operador!.email);
  const o = operador.page;
  await entrarNaObra(o, campo.obra);
  await abrir(o, "/pavimento");
  await expect(o.getByRole("button", { name: "+ Nova campanha" }), "O operador devia poder criar campanha.").toBeVisible({ timeout: 30_000 });
  await abrir(o, `/pavimento/${campanha}`);
  await expect(o.getByRole("link", { name: "Importar leituras" })).toBeVisible({ timeout: 30_000 });
  await expect(o.getByRole("button", { name: `Cancelar carga ${ARQUIVO}` })).toBeVisible();
  await abrir(o, "/pavimento/limites");
  await expect(o.getByTestId("pavimento-limites")).toContainText(`Máximo ${LIMITE_IRI}`, { timeout: 30_000 });
  await expect(o.getByRole("button", { name: "+ Novo limite" })).toHaveCount(0);
  await expect(o.getByRole("button", { name: "Editar" })).toHaveCount(0);
  await operador.ctx.close();

  // Leitor: lê lista, resumo, segmentos e cargas; não vê nenhum botão de escrita, e a importação só mostra o aviso.
  const visualizador = await convidarEAtivar(browser, a, { rotulo: "leit", papel: "Visualizador" });
  const leitor = await entrar(browser, visualizador.email);
  const l = leitor.page;
  await entrarNaObra(l, campo.obra);
  await abrir(l, "/pavimento");
  await expect(l.getByTestId("pavimento-campanhas")).toContainText(nome, { timeout: 30_000 });
  await expect(l.getByTestId("pavimento-campanhas")).toContainText("IRI: 0,20 km");
  await expect(l.getByRole("button", { name: "+ Nova campanha" })).toHaveCount(0);
  await abrir(l, `/pavimento/${campanha}`);
  await expect(l.getByTestId("pavimento-resumo")).toContainText("BR-999/BA", { timeout: 30_000 });
  await expect(l.getByTestId("pavimento-cargas")).toContainText(ARQUIVO);
  await expect(l.getByRole("link", { name: "Importar leituras" })).toHaveCount(0);
  await expect(l.getByRole("button", { name: /^Cancelar carga/ })).toHaveCount(0);
  await abrir(l, `/pavimento/${campanha}/importar`);
  await expect(l.getByText("Seu papel nesta obra é só de consulta.")).toBeVisible({ timeout: 30_000 });
  await expect(l.locator("input[type=file]")).toHaveCount(0);
  await abrir(l, "/pavimento/limites");
  await expect(l.getByTestId("pavimento-limites")).toContainText(`Máximo ${LIMITE_IRI}`, { timeout: 30_000 });
  await expect(l.getByRole("button", { name: "+ Novo limite" })).toHaveCount(0);
  await expect(l.getByRole("button", { name: "Editar" })).toHaveCount(0);
  await leitor.ctx.close();

  // Cancelar a carga com motivo: ela fica guardada, sai dos resumos e a tabela esvazia.
  await abrir(g, `/pavimento/${campanha}`);
  const dialogo = g.getByRole("dialog");
  await clicarAte(
    () => g.getByRole("button", { name: `Cancelar carga ${ARQUIVO}` }).click({ timeout: 5_000 }),
    () => expect(dialogo, "Esperava o diálogo de cancelar a carga.").toBeVisible({ timeout: 5_000 }),
  );
  await dialogo.getByRole("textbox").fill(MOTIVO);
  await dialogo.getByRole("button", { name: /^Cancelar carga$/ }).click();
  await expect(g.getByTestId("pavimento-cargas"), "Esperava a carga marcada como cancelada, com o motivo.").toContainText(`Motivo: ${MOTIVO}`, { timeout: 30_000 });
  await expect(g.getByTestId("pavimento-cargas")).toContainText("Cancelada");
  await expect(g.getByRole("button", { name: `Cancelar carga ${ARQUIVO}` })).toHaveCount(0);
  await expect(g.getByText("Nenhuma leitura nesta campanha"), "O resumo devia esvaziar.").toBeVisible();
  await expect(g.getByTestId("pavimento-resumo")).toHaveCount(0);
  await abrir(g, "/pavimento");
  await expect(g.getByTestId("pavimento-campanhas")).toContainText("Sem leituras ainda", { timeout: 30_000 });
  await cabeNaTela(g, "Campanha com a carga cancelada");

  // O arquivo cancelado pode voltar: a trava do arquivo repetido vale só para carga em vigor.
  await abrir(g, `/pavimento/${campanha}/importar`);
  await enviar(g);
  await g.getByRole("button", { name: "Gravar", exact: true }).click();
  await expect(g.getByRole("heading", { name: "Carga gravada" }), "Depois de cancelada, a mesma planilha devia entrar de novo.").toBeVisible({ timeout: 60_000 });
  await gestor.ctx.close();
});
