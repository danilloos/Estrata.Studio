import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Densidades e fresado (0265): a fresagem entra em peso, volume solto ou volume cortado e o saldo sai em toneladas; a densidade da
// literatura vale até a obra confirmar a dela; fresagem e pilha são canceladas com motivo. Dados fictícios.

const abrir = async (page: Page, rota: string) => {
  await irPara(page, rota);
  await paginaInterativa(page);
};
const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};
const cancelar = async (page: Page, id: string, motivo: string) => {
  const dialogo = page.getByRole("dialog");
  await clicarAte(
    () => page.getByTestId(`cancelar-${id}`).click({ timeout: 5_000 }),
    () => expect(dialogo).toBeVisible({ timeout: 5_000 }),
  );
  await dialogo.getByRole("textbox").fill(motivo);
  await dialogo.getByRole("button", { name: /^Cancelar (fresagem|pilha)$/ }).click();
  await expect(page.getByTestId("aviso-cancelado")).toContainText(motivo, { timeout: 30_000 });
};

test("Fresado em toneladas: balança e volume, densidade da obra no lugar da literatura, cancelamento com motivo", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 1, previas: 1 });
  const { obra, usina } = campo.ids;
  const a = campo.admin.page;
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  await consultarBanco(`insert into equipamento (tenant_id, descricao) select tenant_id, 'Fresadora fictícia' from obra where id = '${obra}'`);
  const [pilha] = await consultarBanco(`insert into estoque_pilha (tenant_id, obra_id, nome) select tenant_id, id, 'Pilha Exemplo' from obra where id = '${obra}' returning id`);

  const lancar = async (medida: string, quantidade: string): Promise<string> => {
    await abrir(a, "/fresagem?novo=1");
    await expect(a.getByTestId("fresagem-form")).toBeVisible({ timeout: 30_000 });
    await a.getByTestId("fresagem-rodovia").fill("BR-999");
    await a.getByTestId("fresagem-km_inicial").fill("410");
    await a.getByTestId("fresagem-km_final").fill("411");
    await a.getByTestId("fresagem-latitude").fill("-12");
    await a.getByTestId("fresagem-longitude").fill("-38");
    await a.getByTestId("fresagem-input-empreiteira").selectOption({ label: "Empreiteira Exemplo" });
    await a.getByTestId("fresagem-input-equipamento").selectOption({ index: 1 });
    await a.getByTestId("fresagem-destino-usina").click();
    await a.getByTestId("fresagem-input-usina").selectOption(usina);
    await a.getByTestId("fresagem-input-data").fill(hoje);
    await a.getByTestId("fresagem-input-hora").fill("08:00");
    await a.getByTestId("fresagem-input-largura").fill("2");
    await a.getByTestId("fresagem-quantidade").getByText(medida, { exact: true }).click();
    await a.getByTestId("fresagem-input-quantidade").fill(quantidade);
    await a.getByTestId("fresagem-input-placa").fill("EXE1A23");
    await a.getByTestId("fresagem-btn-salvar").click();
    await expect(a.getByTestId("fresagem-detalhe")).toBeVisible({ timeout: 60_000 });
    return (await a.getByTestId("fresagem-detalhe").getAttribute("data-fresagem-id"))!;
  };
  const saldo = a.getByTestId("usina-saldo-rap-card");

  // 18,4 t da balança + 10 m³ cortados × 2,4 t/m³ da literatura = 42,4 t, ainda estimado.
  await lancar("Peso da balança", "18.4");
  await expect(a.getByTestId("fresagem-detalhe")).toContainText("18,4 t");
  const cortado = await lancar("Volume cortado", "10");
  await expect(a.getByTestId("fresagem-detalhe")).toContainText("24,0 t");
  await cabeNaTela(a, "Detalhe da fresagem");
  await abrir(a, `/usinas/${usina}`);
  await expect(saldo).toContainText("42,4 t");
  await expect(a.getByTestId("usina-saldo-rap-estimado")).toBeVisible();
  await cabeNaTela(a, "Usina com saldo estimado");

  // A obra confirma 2,5 t/m³ na camada: o que já estava lançado acompanha e deixa de ser estimado.
  await abrir(a, "/densidades");
  await expect(a.getByTestId("densidade-RECICLADO-RAP-natural")).toContainText("Literatura");
  await cabeNaTela(a, "Densidades");
  await abrir(a, "/densidades?novo=1");
  await a.getByTestId("densidade-form").getByText("Natural", { exact: true }).click();
  await a.locator("#densidade-valor").fill("2,5");
  await a.locator("#densidade-data").fill(hoje);
  await a.locator("#densidade-metodo").fill("corpo de prova da camada");
  await cabeNaTela(a, "Confirmar densidade");
  await a.getByTestId("densidade-salvar").click();
  await expect(a.getByTestId("densidade-RECICLADO-RAP-natural")).toContainText("Medida na obra", { timeout: 30_000 });
  await abrir(a, `/usinas/${usina}`);
  await expect(saldo).toContainText("43,4 t");
  await expect(a.getByTestId("usina-saldo-rap-estimado")).toHaveCount(0);

  // Cancelada com motivo: sai do saldo, continua na lista e não abre edição.
  await abrir(a, `/fresagem/${cortado}`);
  await cancelar(a, cortado, "lançada em dobro");
  await expect(a.getByTestId("fresagem-btn-editar")).toHaveCount(0);
  await cabeNaTela(a, "Fresagem cancelada");
  await abrir(a, "/fresagem");
  await expect(a.getByTestId("fresagem-listagem")).toContainText("Cancelada");
  await cabeNaTela(a, "Lista de fresagens");
  await abrir(a, `/usinas/${usina}`);
  await expect(saldo).toContainText("18,4 t");

  // O levantamento grava a densidade medida na pilha, e a massa sai dela.
  await abrir(a, `/rap/${pilha}`);
  const volume = a.getByTestId("levantamento-volume");
  await clicarAte(
    () => a.getByRole("button", { name: "+ Novo levantamento" }).click({ timeout: 5_000 }),
    () => expect(volume).toBeVisible({ timeout: 5_000 }),
  );
  await a.getByTestId("levantamento-data").fill(hoje);
  await volume.fill("100");
  await a.getByTestId("levantamento-densidade").fill("1.7");
  await a.getByTestId("levantamento-forma").selectOption({ index: 1 });
  await a.getByTestId("levantamento-contaminacao").selectOption({ value: "limpo" });
  await a.getByTestId("novo-levantamento-salvar").click();
  await expect(a.getByTestId("pilha-metrica-massa")).toContainText("170", { timeout: 30_000 });
  await cabeNaTela(a, "Detalhe da pilha");

  await cancelar(a, pilha, "cadastrada na obra errada");
  await cabeNaTela(a, "Pilha cancelada");
  await abrir(a, "/rap");
  await expect(a.getByTestId(`pilha-card-${pilha}`)).toHaveCount(0);
});
