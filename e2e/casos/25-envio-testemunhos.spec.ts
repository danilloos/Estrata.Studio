import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Envio de testemunhos ao laboratório (0244): o operador monta as caixas, confere e despacha; a guia A4 traz as peças por caixa;
// o operador não desfaz; o gestor retira um testemunho e depois cancela, com motivo. Dados fictícios: BR-999/BA, Laboratório Exemplo.

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Escolhe a única obra; as telas de lista e de montagem pedem obra aberta. */
const entrarNaObra = async (page: Page, obra: string) => {
  await irPara(page, "/obras");
  await paginaInterativa(page);
  await clicarAte(
    () => page.getByLabel(`Entrar na obra ${obra}`).first().click(),
    () => expect(page).not.toHaveURL(/\/obras/, { timeout: 15_000 }),
  );
};

test("Do testemunho extraído à guia: montar caixas, despachar, retirar e cancelar com motivo", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, operador: true, gestor: true });
  const obra = campo.ids.obra;
  await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, 'Laboratório Exemplo', 'Cidade Exemplo', 'BA' from obra where id = '${obra}'`);
  // Três testemunhos extraídos (duas camadas cada; só o terceiro com o furo fechado) e um rascunho.
  for (let n = 1; n <= 4; n++) {
    const [id] = await consultarBanco(
      `insert into sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom, rodovia, km, pav_sentido, pav_faixa)
       select tenant_id, projeto_id, 'x', 'testemunho', 0.2, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326), 'BR-999/BA', 41${n}, 'crescente', 'faixa_1' from obra where id = '${obra}' returning id`,
    );
    await consultarBanco(`insert into sondagem_camada (tenant_id, projeto_id, sondagem_id, prof_de_m, prof_ate_m, descricao)
      select tenant_id, projeto_id, id, d, d + 0.1, 'Camada' from sondagem, (values (0.0), (0.1)) v(d) where id = '${id}'`);
    await consultarBanco(`insert into sondagem_anexo (tenant_id, projeto_id, sondagem_id, tipo, storage_key, nome_arquivo, mime, tamanho_bytes)
      select tenant_id, projeto_id, id, 'foto_pista_testemunho', 'e2e/' || id, 'pista.jpg', 'image/jpeg', 10 from sondagem where id = '${id}'`);
    await consultarBanco(`insert into testemunho_dado (tenant_id, projeto_id, sondagem_id) select tenant_id, projeto_id, id from sondagem where id = '${id}'`);
    if (n < 4) await consultarBanco(`update testemunho_dado set extraido_em = now() - interval '2 days' where sondagem_id = '${id}'`);
    if (n === 3) await consultarBanco(`update testemunho_dado set tapado_em = now() - interval '1 day', tapamento_material = 'Massa a frio' where sondagem_id = '${id}'`);
  }

  const { page } = await entrar(browser, campo.operador!.email);
  await page.setViewportSize({ width: 1280, height: 800 });
  await entrarNaObra(page, campo.obra);
  await irPara(page, "/sondagens");
  await expect(page.getByRole("link", { name: "Envios ao laboratório" })).toBeVisible();
  await irPara(page, "/sondagens/testemunho/envios");
  await expect(page.getByText("Nenhum envio ainda")).toBeVisible();

  await irPara(page, "/sondagens/testemunho/envios/nova");
  await paginaInterativa(page);
  await expect(page.getByRole("checkbox", { name: /CPA-0004/ }), "Testemunho não extraído não devia poder ir.").toBeDisabled();
  await clicarAte(
    () => page.getByRole("checkbox", { name: /CPA-0001/ }).check(),
    () => expect(page.getByLabel("Caixa de CPA-0001")).toBeVisible({ timeout: 12_000 }),
  );
  await page.getByRole("checkbox", { name: /CPA-0002/ }).check();
  await page.getByRole("button", { name: "Abrir caixa 2" }).click();
  await page.getByRole("checkbox", { name: /CPA-0003/ }).check();
  await page.getByRole("button", { name: "Conferir envio" }).click();
  await expect(page.getByText("Escolha o laboratório de destino.")).toBeVisible();
  await page.getByLabel(/Laboratório de destino/).selectOption({ label: "Laboratório Exemplo (Cidade Exemplo/BA)" });
  await page.getByLabel(/Quem leva as peças/).fill("Fulano de Tal");
  expect(await semRolagemLateral(page)).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await semRolagemLateral(page), "Montar envio não devia rolar para o lado no celular.").toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Conferir envio" }).click();
  const resumo = page.getByRole("dialog");
  await expect(resumo).toContainText("3 testemunhos em 2 caixas para Laboratório Exemplo");
  await expect(resumo).toContainText("Os furos de CPA-0001, CPA-0002 ainda não foram fechados");
  await resumo.getByRole("button", { name: "Despachar envio" }).click();
  await expect(page.getByRole("heading", { name: "Envio G-0001" })).toBeVisible();
  await expect(page).toHaveURL(/\/envios\/[0-9a-f-]{36}$/);
  const detalhe = new URL(page.url()).pathname;
  await expect(page.getByRole("region", { name: "Caixa 2" })).toContainText("CPA-0003");
  await expect(page.getByRole("button", { name: "Cancelar envio" }), "O operador não cancela.").toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Retirar/ }), "O operador não retira.").toHaveCount(0);

  await page.getByRole("link", { name: "Imprimir guia" }).click();
  const guia = page.getByTestId("guia-testemunho");
  await expect(guia).toContainText("G-0001");
  await expect(guia).toContainText("3 testemunhos, 6 peças, 2 caixas");
  await expect(guia.getByTestId("qr-code")).toHaveAttribute("data-qr-value", new RegExp(`${detalhe}$`));
  await page.emulateMedia({ media: "print" });
  await expect(guia).toBeVisible();
  await expect(page.getByRole("button", { name: "Imprimir guia" }), "A barra não sai no papel.").toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await semRolagemLateral(page), "A guia não devia rolar para o lado no celular.").toBe(true);

  // Gestor: abre o endereço do QR logo depois de entrar, sem obra escolhida, e retira um testemunho, que volta a ficar disponível.
  const { page: g } = await entrar(browser, campo.gestor!.email);
  await g.setViewportSize({ width: 1280, height: 800 });
  await irPara(g, detalhe);
  await paginaInterativa(g);
  const dialogo = g.getByRole("dialog");
  await clicarAte(
    () => g.getByRole("button", { name: "Retirar CPA-0001 do envio" }).click(),
    () => expect(dialogo).toBeVisible({ timeout: 12_000 }),
  );
  await expect(dialogo.getByRole("button", { name: "Retirar do envio" }), "Sem motivo não retira.").toBeDisabled();
  await dialogo.getByLabel("Motivo da retirada").fill("Peça quebrada no transporte");
  await dialogo.getByRole("button", { name: "Retirar do envio" }).click();
  await expect(g.getByRole("region", { name: "Histórico de retiradas" })).toContainText("Peça quebrada no transporte");
  await expect(g.getByRole("region", { name: "Caixa 1" })).not.toContainText("CPA-0001");
  await g.setViewportSize({ width: 375, height: 812 });
  expect(await semRolagemLateral(g), "O detalhe não devia rolar para o lado no celular.").toBe(true);
  await g.setViewportSize({ width: 1280, height: 800 });
  await entrarNaObra(g, campo.obra);
  await irPara(g, "/sondagens/testemunho/envios/nova");
  await expect(g.getByRole("checkbox", { name: /CPA-0001/ }), "O testemunho retirado devia voltar à lista.").toBeEnabled();
  await expect(g.getByRole("checkbox", { name: /CPA-0002/ })).toHaveCount(0);

  // Cancela: tudo volta, e a guia deixa de imprimir.
  await irPara(g, detalhe);
  await paginaInterativa(g);
  await clicarAte(
    () => g.getByRole("button", { name: "Cancelar envio" }).click(),
    () => expect(dialogo).toBeVisible({ timeout: 12_000 }),
  );
  await dialogo.getByLabel("Motivo do cancelamento").fill("Laboratório errado");
  await dialogo.getByRole("button", { name: "Confirmar cancelamento" }).click();
  await expect(g.getByRole("region", { name: "Cancelamento" })).toContainText("Laboratório errado");
  await expect(g.getByRole("link", { name: "Imprimir guia" })).toHaveCount(0);
  await irPara(g, `/guias/testemunho?envio=${detalhe.split("/").pop()}`);
  await expect(g.getByText("Envio cancelado", { exact: true })).toBeVisible();
  await irPara(g, "/sondagens/testemunho/envios");
  await expect(g.getByTestId("tabela-envios")).toContainText("Cancelado");
});
