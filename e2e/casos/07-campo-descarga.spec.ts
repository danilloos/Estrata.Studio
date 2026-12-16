import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, fotoPequena, semearCampo } from "../lib/semente";

/** Digita o código da carga e confere (o QR é só um atalho para o mesmo campo). */
async function conferirCarga(page: Page, codigo: string): Promise<void> {
  await page.locator("#descarga-codigo").fill(codigo);
  await page.getByRole("button", { name: "Conferir carga" }).click();
  await expect(page.getByRole("region", { name: "Carga conferida" }), `Esperava a carga ${codigo} conferida na tela de descarga.`).toBeVisible();
}

const BOTAO_SOMAR = /^Somar à aplicação aberta/;

test("Sem aplicação aberta do apontador, a tela de descarga oferece abrir uma (trecho, motivo e espessura)", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await conferirCarga(cel.page, campo.ids.codigo_1);

  await expect(cel.page.getByText("Nenhuma aplicação aberta. Abra uma aplicação para esta descarga"), "Esperava o aviso de que não há aplicação aberta.").toBeVisible();
  await expect(cel.page.getByRole("button", { name: BOTAO_SOMAR }), "Não devia haver botão de somar sem aplicação aberta do apontador.").toHaveCount(0);
  await expect(cel.page.getByLabel("Trecho da aplicação *"), "Esperava o campo do trecho da nova aplicação.").toBeVisible();
  await expect(cel.page.getByLabel("Motivo da aplicação *"), "Esperava o campo do motivo da nova aplicação.").toBeVisible();
  await expect(cel.page.getByLabel("Espessura (mm) *"), "Esperava o campo da espessura da nova aplicação.").toBeVisible();
});

test("Com aplicação aberta dele, aparece o botão grande e um toque liga a segunda descarga à mesma aplicação", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await conferirCarga(cel.page, campo.ids.codigo_2);

  const somar = cel.page.getByRole("button", { name: BOTAO_SOMAR });
  await expect(somar, "Esperava o botão grande 'Somar à aplicação aberta'.").toBeVisible();
  await expect(somar).toHaveAttribute("aria-pressed", "false");
  await somar.click(); // UM toque
  await expect(somar, "Depois de um toque o botão devia ficar marcado.").toHaveAttribute("aria-pressed", "true");
  await expect(somar).toContainText("Somando a esta aplicação");

  // Registra a segunda descarga com os dados mínimos (fotos por arquivo; a localização já está fixa no trecho).
  await cel.page.locator("#descarga-temp").fill("160");
  await cel.page.locator("#descarga-termometro").selectOption({ index: 1 });
  await cel.page.getByTestId("descarga-foto-termometro").setInputFiles(await fotoPequena(cel.page, "termometro.jpg"));
  await cel.page.getByTestId("camera-caminhao-sistema").setInputFiles(await fotoPequena(cel.page, "descarga.jpg"));
  await expect(cel.page.getByTestId("descarga-gps")).toContainText("Localização: ±");
  await cel.page.getByRole("button", { name: "Registrar descarga" }).click();
  await expect(cel.page.getByTestId("descarga-resultado"), "Esperava a segunda descarga registrada.").toContainText("Descarga registrada");

  const aplicacoes = await consultarBanco(
    `select aplicacao_id::text || '|' || status from descarga_carga d where d.obra_id = '${campo.ids.obra}' order by d.criado_em`,
  );
  expect(aplicacoes.length, "Esperava duas descargas na obra.").toBe(2);
  expect(aplicacoes[1].split("|")[0], "A segunda descarga devia estar na mesma aplicação da primeira.").toBe(campo.ids.aplicacao);
  const [quantidade] = await consultarBanco(`select quantidade_t from aplicacao_cbuq where id = '${campo.ids.aplicacao}'`);
  expect(Number(quantidade), "A quantidade da aplicação devia ser a soma das duas cargas.").toBe(Number(campo.ids.peso_da_carga_1) + Number(campo.ids.peso_da_carga_2));
});

test("A aplicação aberta por OUTRO apontador não vira botão grande para este apontador", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 1, apontador2: true });
  const cel = await entrarNoCelular(browser, campo.apontador2!, campo, "/descarga");
  await conferirCarga(cel.page, campo.ids.codigo_2);

  await expect(cel.page.getByRole("button", { name: BOTAO_SOMAR }), "A aplicação do outro apontador não devia aparecer como botão grande.").toHaveCount(0);
  await expect(cel.page.getByText("Nenhuma aplicação aberta. Abra uma aplicação para esta descarga")).toBeVisible();
});

test("Em 360 px, a tela de descarga tem o botão grande sem rolagem horizontal e com alvo de pelo menos 56 px", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga", { largura: 360 });
  await conferirCarga(cel.page, campo.ids.codigo_2);

  const somar = cel.page.getByRole("button", { name: BOTAO_SOMAR });
  await expect(somar).toBeVisible();
  const caixa = await somar.boundingBox();
  expect(caixa && caixa.height >= 56, `Esperava o botão grande com pelo menos 56 px de altura, e ele tem ${caixa?.height} px.`).toBe(true);
  expect(caixa && caixa.x >= 0 && caixa.x + caixa.width <= 360, `Esperava o botão dentro da tela de 360 px (x=${caixa?.x}, largura=${caixa?.width}).`).toBe(true);
  const l = await cel.page.evaluate(() => ({ rolavel: document.documentElement.scrollWidth, visivel: document.documentElement.clientWidth }));
  expect(l.rolavel, `Esperava a descarga sem rolagem horizontal em 360 px (página ${l.rolavel}, visível ${l.visivel}).`).toBeLessThanOrEqual(l.visivel);
});
