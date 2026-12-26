import { expect, test } from "@playwright/test";
import { consultarBanco, fotoPequena, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Testemunho de pavimento no escritório, do código reservado ao furo fechado: reserva, etiqueta em branco (com a concessionária e as
// rodovias para marcar), lista de reservas, cadastro com o código da etiqueta, foto da pista, extração, fechamento e etiqueta
// preenchida. Dados fictícios: BR-999/BA (km 410,000 a 410,100 da malha semeada) e BR-888/BA.

test("Do código reservado ao furo fechado: etiqueta com concessionária e rodovia, foto obrigatória e fechamento", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const projeto = campo.admin.projeto.replace(/'/g, "''");
  await consultarBanco(
    `insert into eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo)
     select p.tenant_id, p.id, e.codigo, e.rodovia, 'BA', 'PS'
       from projeto p, (values ('BR999BA-PS', 'BR-999/BA'), ('BR888BA-PS', 'BR-888/BA')) as e(codigo, rodovia)
      where p.nome = '${projeto}'`,
  );
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 800 });

  // Reserva: abre a folha de impressão do lote.
  await irPara(page, "/sondagens/testemunho/etiquetas");
  await paginaInterativa(page);
  await page.getByTestId("reserva-quantidade").fill("2");
  await page.getByRole("button", { name: "Reservar e imprimir" }).click();
  await expect(page, "Esperava abrir a folha do lote reservado.").toHaveURL(/\/etiquetas\/testemunho\?lote=/);
  const etiquetas = page.getByTestId("etiqueta-testemunho");
  await expect(etiquetas).toHaveCount(2);
  await expect(etiquetas.first()).toContainText("CPA-0001");
  await expect(etiquetas.first().getByTestId("etiqueta-tipo"), "A etiqueta devia dizer que é testemunho de pista.").toHaveText("Testemunho de pista");
  await expect(etiquetas.first().getByTestId("etiqueta-concessionaria"), "A etiqueta devia dizer a concessionária.").toHaveText(campo.admin.nome);
  await expect(etiquetas.first().getByTestId("etiqueta-rodovia-opcao"), "A etiqueta em branco devia trazer as rodovias para marcar.").toHaveText([
    "BR-888/BA",
    "BR-999/BA",
  ]);

  // A lista tem de abrir com códigos reservados (já quebrou na produção com a lista cheia).
  await irPara(page, "/sondagens/testemunho/etiquetas");
  await expect(page.getByTestId("lotes-reserva"), "Esperava a lista de reservas.").toContainText("CPA-0001 a CPA-0002");

  // Cadastro com o código da etiqueta já colada na peça.
  await irPara(page, "/sondagens");
  await paginaInterativa(page);
  const painel = page.getByRole("dialog");
  await clicarAte(
    () => page.getByRole("button", { name: "+ Nova sondagem" }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.locator("#sond-tipo").selectOption({ label: "Testemunho de pavimento" });
  await painel.locator("#sond-codigo").selectOption("CPA-0002");
  await painel.locator("#sond-prof-final").fill("0,12");
  await painel.locator("#sond-rodovia").fill("BR-999/BA");
  await painel.locator("#sond-km").fill("410,050");
  await painel.locator("#sond-pav-pista").selectOption({ index: 1 });
  await painel.locator("#sond-pav-tipo-pista").selectOption({ index: 1 });
  await painel.locator("#sond-pav-faixa").selectOption({ index: 1 });
  await painel.locator("#sond-pav-sentido").selectOption({ index: 1 });
  await painel.getByRole("tab", { name: "Camadas" }).click();
  await painel.getByRole("button", { name: "+ camada" }).click();
  await painel.getByLabel("Camada 1: até (m)").fill("0,12");
  await painel.getByLabel("Camada 1: descrição").fill("Concreto asfáltico");
  await painel.getByLabel("Camada 1: função no pavimento").selectOption({ label: "Revestimento" });
  await painel.getByRole("button", { name: "Salvar sondagem" }).click();
  await expect(painel.getByRole("status"), "Esperava a sondagem salva com o código da etiqueta.").toContainText("CPA-0002");
  await painel.getByRole("link", { name: "Abrir a sondagem" }).click();
  await expect(page).toHaveURL(/\/sondagens\/[0-9a-f-]{36}/);
  const id = page.url().match(/[0-9a-f-]{36}/)![0];
  await paginaInterativa(page);

  // Correção de profundidade: a camada nova é gravada e, no salvar seguinte, a divisa anda sem trocar a letra de nenhuma peça.
  const pecas = () => consultarBanco(
    `select sufixo, prof_de_m, prof_ate_m from sondagem_camada where sondagem_id = '${id}' order by prof_de_m`,
  );
  await clicarAte(
    () => page.getByRole("button", { name: "Editar", exact: true }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.locator("#sond-prof-final").fill("0,30");
  await painel.getByRole("tab", { name: "Camadas" }).click();
  await painel.getByRole("button", { name: "+ camada" }).click();
  await painel.getByLabel("Camada 2: até (m)").fill("0,30");
  await painel.getByLabel("Camada 2: descrição").fill("Brita graduada");
  await painel.getByRole("button", { name: "Salvar alterações" }).click();
  await expect.poll(pecas).toEqual(["A|0.00|0.12", "B|0.12|0.30"]);
  await expect(painel.getByRole("button", { name: "Salvar alterações" })).toBeEnabled();
  await painel.getByLabel("Camada 1: até (m)").fill("0,15");
  await painel.getByLabel("Camada 2: de (m)").fill("0,15");
  await painel.getByRole("button", { name: "Salvar alterações" }).click();
  await expect.poll(pecas).toEqual(["A|0.00|0.15", "B|0.15|0.30"]);
  await page.reload();
  await paginaInterativa(page);

  // Sem a foto da pista não há extração.
  const extrair = page.getByRole("button", { name: "Marcar como extraído" });
  await expect(extrair).toBeDisabled();
  await expect(page.getByText("Anexe a foto da pista para marcar como extraído.")).toBeVisible();
  await page.getByLabel("Foto da pista", { exact: true }).setInputFiles(await fotoPequena(page, "pista.jpg"));
  await page.getByRole("button", { name: "Enviar foto da pista" }).click();
  await expect(page.getByRole("link", { name: "pista.jpg" }).first(), "Esperava a foto da pista na lista.").toBeVisible();
  await page.getByLabel("Data e hora da extração").fill("2026-01-15T09:30");
  await extrair.click();
  await expect(page.getByText("Extraído em 15/01/2026 09:30")).toBeVisible();

  // A foto do fechamento só avisa: não impede registrar.
  await expect(page.getByText("Falta a foto do fechamento do furo.", { exact: false })).toBeVisible();
  await page.getByLabel("Data e hora do fechamento").fill("2026-01-15T09:00");
  await page.getByLabel("Material do fechamento").fill("Massa asfáltica a frio");
  await page.getByRole("button", { name: "Registrar fechamento" }).click();
  await expect(page.getByText("O fechamento não pode ser antes da extração (15/01/2026 09:30).")).toBeVisible();
  await page.getByLabel("Data e hora do fechamento").fill("2026-01-15T10:00");
  await page.getByRole("button", { name: "Registrar fechamento" }).click();
  await expect(page.getByText("Fechado em 15/01/2026 10:00 com Massa asfáltica a frio")).toBeVisible();
  const semRolagemLateral = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await semRolagemLateral(), "A tela não devia rolar para o lado no computador.").toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await semRolagemLateral(), "A tela não devia rolar para o lado no celular.").toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Etiqueta do testemunho cadastrado: sai com a rodovia do registro, sem nada para marcar.
  await irPara(page, `/etiquetas/testemunho?sondagem=${id}`);
  await expect(etiquetas).toHaveCount(1);
  await expect(etiquetas.first().getByTestId("etiqueta-concessionaria")).toHaveText(campo.admin.nome);
  await expect(etiquetas.first().getByTestId("etiqueta-rodovia")).toHaveText("BR-999/BA");
  await expect(etiquetas.first().getByTestId("etiqueta-data")).toHaveText("15/01/2026");
  await expect(etiquetas.first().getByTestId("etiqueta-rodovia-opcao")).toHaveCount(0);

  // Reabrir (0232): o engano da extração se desfaz com motivo; as fotos ficam e o histórico guarda as datas antigas.
  await irPara(page, `/sondagens/${id}`);
  await paginaInterativa(page);
  const reabrir = page.getByRole("dialog");
  await clicarAte(
    () => page.getByRole("button", { name: "Reabrir testemunho", exact: true }).click(),
    () => expect(reabrir).toBeVisible({ timeout: 12_000 }),
  );
  await expect(reabrir.getByRole("button", { name: "Confirmar reabertura" }), "Sem motivo a reabertura não devia seguir.").toBeDisabled();
  await reabrir.getByLabel("Motivo da reabertura").fill("Marcado como extraído por engano");
  await reabrir.getByRole("button", { name: "Confirmar reabertura" }).click();
  // Texto que começa pela frase da tela (o histórico diz "Estava extraído em ..." e não deve contar).
  await expect(page.getByText(/^Extraído em 15\/01\/2026 09:30/), "A extração devia voltar a ficar em branco.").toHaveCount(0);
  await expect(page.getByText(/^Fechado em 15\/01\/2026 10:00/), "O fechamento devia voltar a ficar em branco.").toHaveCount(0);
  await expect(page.getByRole("link", { name: "pista.jpg" }).first(), "A foto da pista devia continuar na lista.").toBeVisible();
  const historico = page.getByRole("region", { name: "Reaberturas deste testemunho" });
  await expect(historico).toContainText("Marcado como extraído por engano");
  await expect(historico).toContainText("15/01/2026 09:30");
  await expect(historico).toContainText("15/01/2026 10:00");
  expect(
    await consultarBanco(
      `select (d.extraido_em is null)::text || '|' || (d.tapado_em is null)::text || '|' || (select count(*) from testemunho_reabertura r where r.sondagem_id = d.sondagem_id)
         from testemunho_dado d where d.sondagem_id = '${id}'`,
    ),
    "No banco a extração e o fechamento deviam estar em branco, com uma reabertura no histórico.",
  ).toEqual(["true|true|1"]);

  // Depois de reaberto dá para extrair de novo (a foto da pista continua valendo).
  await page.getByLabel("Data e hora da extração").fill("2026-01-16T08:00");
  await page.getByRole("button", { name: "Marcar como extraído" }).click();
  await expect(page.getByText("Extraído em 16/01/2026 08:00")).toBeVisible();
});
