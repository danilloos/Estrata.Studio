import { expect, test } from "@playwright/test";
import { consultarBanco, entrarNoCelular, fotoPequena, semearCampo } from "../lib/semente";

test("Com duas descargas de lotes diferentes na mesma aplicação, o detalhe de cada lote mostra as toneladas dele e que há outro lote", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 2, gestor: true });
  const gestor = await entrarNoCelular(browser, campo.gestor!, campo, "/lotes", { largura: 1024 });

  const [quantidadeAplicacao] = await consultarBanco(`select quantidade_t from aplicacao_cbuq where id = '${campo.ids.aplicacao}'`);
  const toneladas: number[] = [];
  for (const [lote, peso] of [
    [campo.ids.lote_a, campo.ids.peso_da_carga_1],
    [campo.ids.lote_b, campo.ids.peso_da_carga_2],
  ]) {
    await gestor.page.goto(`/lotes/${lote}`);
    const linha = gestor.page.getByTestId("lote-detalhe-aplicacao-toneladas");
    await expect(linha, `Esperava a aplicação no detalhe do lote ${lote}.`).toBeVisible({ timeout: 60_000 });
    const texto = (await linha.innerText()).replace(/\s+/g, " ");
    const mostrado = Number(/([\d.,]+) t neste lote/.exec(texto)?.[1]?.replace(/\./g, "").replace(",", "."));
    expect(mostrado, `Esperava ${peso} t neste lote, e a tela disse: "${texto}"`).toBe(Number(peso));
    expect(texto, "Esperava a indicação de que a aplicação tem mais um lote.").toContain("a aplicação tem mais 1 lote");
    toneladas.push(mostrado);
  }
  expect(
    toneladas[0] + toneladas[1],
    `A soma das toneladas dos dois lotes (${toneladas.join(" + ")}) devia bater com a quantidade da aplicação (${quantidadeAplicacao} t).`,
  ).toBe(Number(quantidadeAplicacao));
});

test("Anexar uma foto pequena na aplicação mostra 'Foto(s) anexada(s).' uma vez só", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, `/aplicacoes/${campo.ids.aplicacao}`);

  await expect(cel.page.getByTestId("fotos-campo-panel"), "Esperava o quadro de fotos de campo na aplicação.").toBeVisible();
  await cel.page.getByTestId("fotos-campo-panel").locator("input[type=file]").setInputFiles(await fotoPequena(cel.page));
  await expect(cel.page.getByText("Foto(s) anexada(s).").first(), "Esperava a mensagem de foto anexada.").toBeVisible();

  const vezes = await cel.page.evaluate(() => (document.body.innerText.match(/Foto\(s\) anexada\(s\)\./g) ?? []).length);
  expect(vezes, `Esperava a mensagem "Foto(s) anexada(s)." uma vez na tela, e apareceu ${vezes} vezes.`).toBe(1);
  const gravadas = await consultarBanco(`select count(*) from anexo where entidade_id = '${campo.ids.aplicacao}'`);
  expect(Number(gravadas[0]), "Esperava a foto gravada no banco.").toBe(1);
});
