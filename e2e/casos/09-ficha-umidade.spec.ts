import { expect, test } from "@playwright/test";
import { abrirFichaUmidade, dataEmBrasilia, preencherLinha, salvarRascunho } from "../lib/ficha";
import { assinarFicha, consultarBanco, entrarNoCelular, prepararAssinatura, semearCampo } from "../lib/semente";
import { irPara, paginaInterativa } from "../lib/sessao";

/** Cliente novo com obra, contrato, trecho e etapa; a laboratorista (papel Operador) abre a ficha de umidade pelo assistente. */
async function comFichaAberta(browser: Parameters<typeof semearCampo>[0]) {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, operador: true });
  const lab = await entrarNoCelular(browser, campo.operador!, campo, "/home", { largura: 1280 });
  const fichaId = await abrirFichaUmidade(lab.page, campo.ids.obra);
  return { campo, page: lab.page, fichaId };
}

test("O assistente abre a ficha de umidade com Obra, contrato e data de coleta (hoje) preenchidos", async ({ browser }) => {
  const { campo, page } = await comFichaAberta(browser);
  await expect(page.locator("#grade-cell-obra"), "Esperava o campo Obra preenchido com a obra escolhida no assistente.").toHaveValue(campo.obra);
  await expect(page.locator("#grade-cell-contrato"), "Esperava o contrato da obra copiado para a ficha.").toHaveValue(campo.contrato);
  await expect(page.locator("#grade-cell-data_coleta"), "Esperava a data de coleta de hoje.").toHaveValue(dataEmBrasilia(0));
});

test("Data de coleta de amanhã é recusada ao salvar e a ficha continua com a data de hoje", async ({ browser }) => {
  const { page } = await comFichaAberta(browser);
  await expect(async () => {
    await page.locator("#grade-cell-data_coleta").fill(dataEmBrasilia(1));
    await expect(page.getByText("A data da coleta não pode ser depois de hoje.").first(), "Esperava o aviso ao lado do campo.").toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 45_000 });
  await salvarRascunho(page);
  await expect(
    page.getByText("Erro ao salvar: Campo inválido: Data da coleta — A data da coleta não pode ser depois de hoje."),
    "Esperava a recusa de salvar com a data de amanhã.",
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("#grade-cell-data_coleta"), "Depois da recusa a ficha devia manter a data de hoje.").toHaveValue(dataEmBrasilia(0));
});

test("Data de coleta de mais de 60 dias avisa e grava", async ({ browser }) => {
  const { page, fichaId } = await comFichaAberta(browser);
  const antiga = dataEmBrasilia(-90);
  await expect(async () => {
    await page.locator("#grade-cell-data_coleta").fill(antiga);
    await expect(page.getByText("Coleta com mais de 60 dias. Confira a data antes de salvar.").first(), "Esperava o aviso de coleta antiga.").toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 45_000 });
  await salvarRascunho(page);
  // "Salvo às" pode ser de um salvamento automático anterior: a prova de que gravou é a data no banco.
  await expect
    .poll(async () => (await consultarBanco(`select atributos->>'data_coleta' from ficha_en_saio where id = '${fichaId}'`))[0], {
      message: "Esperava a data de coleta antiga gravada na ficha (o aviso não impede salvar).",
      timeout: 45_000,
    })
    .toBe(antiga);
  await page.reload();
  await expect(page.locator("#grade-cell-data_coleta"), "Esperava a data antiga gravada.").toHaveValue(antiga);
});

test("Ficha de umidade de agregado sem limite configurado mostra 'Limite não configurado'", async ({ browser }) => {
  const { page, fichaId } = await comFichaAberta(browser);
  await page.locator("#grade-cell-tipo_material").selectOption("agregado_graudo");
  await preencherLinha(page, ["20", "120", "100"]);
  await salvarRascunho(page);
  // Espera a linha chegar ao banco e confere a tela recarregada (o recálculo ao vivo e o salvamento automático disputam a tela).
  await expect
    .poll(async () => (await consultarBanco(`select resultado_bruto->'determinacoes'->0->>'massa_seca_g' from ficha_en_saio where id = '${fichaId}'`))[0], {
      message: "Esperava a linha de umidade gravada na ficha.",
    })
    .toBe("100");
  await page.reload();
  await expect(page.getByText("25", { exact: true }).first(), "Esperava a umidade calculada (25 %).").toBeVisible();
  await expect(page.getByText("Limite não configurado").first(), "Esperava 'Limite não configurado' no status da linha.").toBeVisible();
  await expect(page.getByText("dentro do limite"), "Sem limite configurado não pode aparecer 'dentro do limite'.").toHaveCount(0);
});

test("Massa impossível (acima do teto) é recusada ao salvar", async ({ browser }) => {
  const { page } = await comFichaAberta(browser);
  await page.locator("#grade-cell-tipo_material").selectOption("agregado_graudo");
  await preencherLinha(page, ["200000", "120", "100"]);
  await expect(page.getByRole("alert").filter({ hasText: "Valor impossível para massa" }), "Esperava o alerta de valor impossível ao lado do campo.").toBeVisible();
  await salvarRascunho(page);
  await expect(
    page.getByText(/^Erro ao salvar: Campo inválido: Determinações de umidade .* Valor impossível para massa/),
    "Esperava a recusa de salvar com valor impossível.",
  ).toBeVisible();
});

test("Massa fora do usual alerta e grava", async ({ browser }) => {
  const { page, fichaId } = await comFichaAberta(browser);
  await page.locator("#grade-cell-tipo_material").selectOption("agregado_graudo");
  await preencherLinha(page, ["15000", "120", "100"]);
  await expect(page.getByRole("status").filter({ hasText: "Fora do usual" }), "Esperava o alerta de fora do usual ao lado do campo.").toBeVisible();
  await salvarRascunho(page);
  await expect
    .poll(async () => (await consultarBanco(`select resultado_bruto->'determinacoes'->0->>'massa_capsula_g' from ficha_en_saio where id = '${fichaId}'`))[0], {
      message: "Esperava a massa fora do usual gravada na ficha (o alerta não impede salvar).",
    })
    .toBe("15000");
});

test("Exportar PDF da ficha assinada pelo operador responsável devolve um PDF não vazio", async ({ browser }) => {
  const { campo, page, fichaId } = await comFichaAberta(browser);
  await page.locator("#grade-cell-tipo_material").selectOption("agregado_graudo");
  await page.locator("#grade-cell-executor").fill("Laboratorista Exemplo");
  await preencherLinha(page, ["20", "120", "100"]);
  await salvarRascunho(page);
  await expect(page.getByText(/^Salvo às /)).toBeVisible();

  // O PDF só sai depois da assinatura, que só existe com a ficha Em ensaio.
  await prepararAssinatura(campo);
  for (const destino of ["em_coleta", "em_ensaio"]) {
    await irPara(page, `/fichas/${fichaId}`);
    await paginaInterativa(page);
    await page.getByTestId(`grade-action-submit-${destino}`).click();
    await expect
      .poll(async () => (await consultarBanco(`select status from ficha_en_saio where id = '${fichaId}'`))[0], { message: `Esperava a ficha em ${destino}.`, timeout: 45_000 })
      .toBe(destino);
  }
  await assinarFicha(page, fichaId);

  const link = page.getByRole("link", { name: /^Exportar PDF/ });
  await expect(link, "Esperava o link Exportar PDF na barra da ficha.").toHaveAttribute("href", `/api/fichas/${fichaId}/export?format=pdf`);
  const resposta = await page.request.get((await link.getAttribute("href"))!);
  expect(resposta.status(), "Esperava resposta 200 da exportação.").toBe(200);
  expect(resposta.headers()["content-type"], "Esperava um arquivo PDF.").toContain("application/pdf");
  const corpo = await resposta.body();
  expect(corpo.subarray(0, 5).toString("latin1"), "O arquivo devia começar com %PDF.").toBe("%PDF-");
  expect(corpo.length, `Esperava um PDF não vazio, e veio com ${corpo.length} bytes.`).toBeGreaterThan(1500);
});
