import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, fotoPequena, semearCampo } from "../lib/semente";

// Fatia 3 de "a aplicação nasce da descarga": a aplicação guarda as faixas por onde passou.
// Duas faixas em paralelo = duas aplicações; passada larga (duas faixas marcadas) = uma aplicação.
// A semente abre a aplicação da 1ª descarga na Faixa 1; a carga 2 é descarregada na Faixa 2 (escolhida na tela).

/** Digita o código da carga e confere (o QR é só um atalho para o mesmo campo). */
async function conferirCarga(page: Page, codigo: string): Promise<void> {
  await page.locator("#descarga-codigo").fill(codigo);
  await page.getByRole("button", { name: "Conferir carga" }).click();
  await expect(page.getByRole("region", { name: "Carga conferida" }), `Esperava a carga ${codigo} conferida na tela de descarga.`).toBeVisible();
}

/** Preenche e registra a descarga (fotos por arquivo; a localização já vem do aparelho de teste). */
async function registrarDescarga(page: Page): Promise<void> {
  await page.locator("#descarga-temp").fill("160");
  await page.locator("#descarga-termometro").selectOption({ index: 1 });
  await page.getByTestId("descarga-foto-termometro").setInputFiles(await fotoPequena(page, "termometro.jpg"));
  await page.getByTestId("camera-caminhao-sistema").setInputFiles(await fotoPequena(page, "descarga.jpg"));
  await expect(page.getByTestId("descarga-gps")).toContainText("Localização: ±");
  await page.getByRole("button", { name: "Registrar descarga" }).click();
  await expect(page.getByTestId("descarga-resultado"), "Esperava a descarga registrada.").toContainText("Descarga registrada");
}

const BOTAO_SOMAR = /^Somar à aplicação aberta/;

test("Duas faixas em paralelo: a descarga da Faixa 2 não soma na aplicação da Faixa 1 e abre outra aplicação", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await conferirCarga(cel.page, campo.ids.codigo_2);

  // A carga vem na Faixa 1: a aplicação aberta (Faixa 1) é candidata. Ao trocar para a Faixa 2, ela deixa de ser.
  await expect(cel.page.getByRole("button", { name: BOTAO_SOMAR }), "Na Faixa 1 devia haver o botão de somar.").toBeVisible();
  await cel.page.locator("#descarga-faixa").selectOption("faixa_2");
  await expect(cel.page.getByRole("button", { name: BOTAO_SOMAR }), "Na Faixa 2 não devia haver aplicação para somar.").toHaveCount(0);
  await expect(cel.page.getByText("Nenhuma aplicação sua aberta na Faixa 2"), "Esperava o aviso de que a Faixa 2 não tem aplicação aberta.").toBeVisible();

  // Aplicação nova: a Faixa 2 vem marcada e travada; a Faixa 1 fica desmarcada (duas faixas em paralelo = duas aplicações).
  const faixas = cel.page.getByTestId("descarga-ap-faixas");
  await expect(faixas.getByRole("checkbox", { name: "Faixa 2" })).toBeChecked();
  await expect(faixas.getByRole("checkbox", { name: "Faixa 1" })).not.toBeChecked();
  await registrarDescarga(cel.page);

  const linhas = await consultarBanco(`select array_to_string(faixas, ',') from aplicacao_cbuq where obra_id = '${campo.ids.obra}' order by criado_em`);
  expect(linhas, "Esperava duas aplicações abertas (uma por faixa).").toEqual(["faixa_1", "faixa_2"]);
  const [mesma] = await consultarBanco(`select count(distinct aplicacao_id)::text from descarga_carga where obra_id = '${campo.ids.obra}'`);
  expect(mesma, "As duas descargas deviam estar em aplicações diferentes.").toBe("2");
});

test("Passada larga: marcar a Faixa 1 e a Faixa 2 numa aplicação nova guarda as duas faixas numa só aplicação", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await conferirCarga(cel.page, campo.ids.codigo_1);

  const faixas = cel.page.getByTestId("descarga-ap-faixas");
  await faixas.getByRole("checkbox", { name: "Faixa 2" }).check();
  // Primeira aplicação da obra: não há aplicação anterior de onde copiar o motivo e a espessura.
  await cel.page.getByLabel("Motivo da aplicação *").selectOption({ index: 1 });
  await cel.page.getByLabel("Espessura (mm) *").fill("50");
  await registrarDescarga(cel.page);

  const linhas = await consultarBanco(`select array_to_string(faixas, ',') from aplicacao_cbuq where obra_id = '${campo.ids.obra}'`);
  expect(linhas, "Esperava uma só aplicação com as duas faixas.").toEqual(["faixa_1,faixa_2"]);
});
