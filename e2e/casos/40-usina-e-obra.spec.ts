import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Usina e obra (0263): só traço aprovado abre lote; o lote mostra produzida, aplicada e devolvida em separado; obra parada recusa
// lançamento novo e aceita, com marca, o que o aparelho registrou antes da parada. Dados fictícios.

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
/** O mesmo pedido que a fila do navegador faz quando o sinal volta. */
const enviarAplicacao = (page: Page, registradoEm?: string) =>
  page.evaluate(async (momento) => {
    const entidadeId = crypto.randomUUID();
    const r = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: crypto.randomUUID(), kind: "aplicacao_create", trechoId: crypto.randomUUID(), entidadeId, registradoEm: momento,
        entries: {
          rodovia: "BR-999", km_inicial: "411", km_final: "412", sentido: "norte", pista: "principal", faixa: "faixa_1", latitude: "-12", longitude: "-38",
          data_aplicacao: new Date().toISOString().slice(0, 10), motivo_aplicacao: "manutencao_corretiva", espessura_mm: "50", area_m2: "10", quantidade_t: "2",
        },
      }),
    });
    return { status: r.status, corpo: (await r.json()) as { ok: boolean; error?: string }, entidadeId };
  }, registradoEm);

test("Traço sem aprovação não abre lote, e a obra parada só recebe o que foi lançado antes da parada", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 3, previas: 1 });
  const { obra, usina, lote_a: lote, dosagem_b: semAprovacao } = campo.ids;
  const a = campo.admin.page;
  await consultarBanco(`update projeto_dosagem set status = 'rascunho' where id = '${semAprovacao}'`);

  // Produzida = cargas 1 e 3 (10 + 9 t); aplicada = só a carga 1, a única descarregada.
  await abrir(a, `/lotes/${lote}`);
  await expect(a.getByTestId("lote-field-quantidade")).toContainText("19");
  await expect(a.getByTestId("lote-field-aplicada")).toContainText("10");
  await expect(a.getByTestId("lote-field-devolvida")).toContainText("0");
  await cabeNaTela(a, "Detalhe do lote");
  await abrir(a, "/lotes");
  await expect(a.getByText("Produzida (t)").first()).toBeVisible();
  await expect(a.getByText("Aplicada (t)").first()).toBeVisible();
  await cabeNaTela(a, "Lista de lotes");

  await abrir(a, `/usinas/${usina}`);
  const traco = a.getByLabel("Traço");
  await expect(traco.locator("option", { hasText: "DOS-EXEMPLO-A" })).toHaveCount(1);
  await expect(traco.locator("option", { hasText: "DOS-EXEMPLO-B" }), "Traço sem aprovação não devia aparecer para abrir lote.").toHaveCount(0);

  // A obra para depois de um lançamento que ainda está no aparelho.
  const antes = new Date().toISOString();
  await consultarBanco(`update obra set status = 'pausado' where id = '${obra}'`);
  await abrir(a, "/home");
  await expect(a.getByTestId("aviso-obra-parada")).toContainText("A obra está pausada e não aceita lançamento novo.");
  await cabeNaTela(a, "Página inicial de obra pausada");

  await abrir(a, `/usinas/${usina}`);
  await clicarAte(
    async () => {
      await a.getByLabel("Traço").selectOption({ value: campo.ids.dosagem_a });
      await a.getByTestId("usina-lotes").getByRole("button", { name: /abrir lote/i }).click();
    },
    () => expect(a.getByText(/Nenhuma obra ativa usa esta usina/)).toBeVisible({ timeout: 10_000 }),
  );

  const recusado = await enviarAplicacao(a);
  expect(recusado.status).toBe(400);
  expect(recusado.corpo.error).toContain("pausada ou encerrada");

  const aceito = await enviarAplicacao(a, antes);
  expect(aceito, "O lançamento feito antes da parada devia ser aceito.").toMatchObject({ status: 200, corpo: { ok: true } });
  await abrir(a, `/aplicacoes/${aceito.entidadeId}`);
  await expect(a.getByTestId("recebido-depois-da-parada")).toContainText("Recebido depois da parada da obra.");
  await cabeNaTela(a, "Aplicação com marca de atraso");

  await consultarBanco(`update obra set status = 'ativo' where id = '${obra}'`);
  await abrir(a, "/home");
  await expect(a.getByTestId("aviso-obra-parada")).toHaveCount(0);
  expect((await enviarAplicacao(a)).status).toBe(200);
});
