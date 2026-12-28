import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, fotoPequena, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Carga fora da faixa de temperatura (na saída da usina e na chegada à pista), descarga sem internet, cancelamento de não
// conformidade com segunda pessoa e empreiteira habilitada numa obra. Dados fictícios.

/** Não conformidades da obra, na ordem em que nasceram: "id|título". */
const ncsDaObra = (obra: string) => consultarBanco(`select id::text || '|' || titulo from tarefa where obra_id = '${obra}' order by criado_em`);

async function semRolagemLateral(page: Page, tela: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} não devia rolar para o lado no celular.`).toBe(true);
}

/** Preenche temperatura, termômetro e as duas fotos da descarga. */
async function medirNaChegada(page: Page, temperatura: string) {
  await page.locator("#descarga-temp").fill(temperatura);
  await page.locator("#descarga-termometro").selectOption({ index: 1 });
  await page.getByTestId("descarga-foto-termometro").setInputFiles(await fotoPequena(page, "termometro.jpg"));
  await page.getByTestId("camera-caminhao-sistema").setInputFiles(await fotoPequena(page, "descarga.jpg"));
  await expect(page.getByTestId("descarga-gps")).toContainText("Localização: ±");
}

test("Saída com temperatura fora da faixa fica retida, abre a não conformidade e recebe o destino", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, fiscal: true });
  const { ctx, page } = await entrarNoCelular(browser, campo.fiscal!, campo, "/saidas", { largura: 390 });
  await ctx.setGeolocation({ latitude: -12.96, longitude: -38.49, accuracy: 8 }); // no pátio da usina
  await irPara(page, `/saidas?usina=${campo.ids.usina}&lote=${campo.ids.lote_a}`);
  await paginaInterativa(page);
  await page.locator("#saida-placa").fill("EXE1A23");
  await expect(page.getByText("Empreiteira Exemplo · 20 t")).toBeVisible();
  await page.locator("#saida-obra").selectOption({ label: campo.obra });
  await page.locator("#saida-rodovia").selectOption("BR-999");
  await page.locator("#saida-km").fill("410,05");
  await page.locator("#saida-sentido").selectOption("norte");
  await page.locator("#saida-faixa").selectOption("faixa_1");
  await page.locator("#saida-peso").fill("10");
  await page.locator("#saida-ticket").fill("TK-FRIA-01");
  await page.locator("#saida-temp").fill("110");
  await page.locator("#saida-termometro").selectOption(campo.ids.termometro);
  await page.getByTestId("saida-foto").setInputFiles(await fotoPequena(page, "termometro.jpg"));
  await page.getByTestId("camera-caminhao-sistema").setInputFiles(await fotoPequena(page, "caminhao.jpg"));
  await page.getByRole("button", { name: "Registrar saída e emitir ticket" }).click();

  const ticket = page.getByTestId("ticket-tela-cheia");
  await expect(ticket, "Esperava o ticket da saída.").toBeVisible({ timeout: 45_000 });
  await expect(ticket.getByRole("button", { name: "Compartilhar" }), "Carga retida não vai para o motorista.").toHaveCount(0);
  const saida = new URL(page.url()).searchParams.get("ticket")!;
  expect((await consultarBanco(`select status from saida_carga where id = '${saida}'`))[0]).toBe("retida");
  expect(await ncsDaObra(campo.ids.obra), "Esperava uma não conformidade da carga retida.").toHaveLength(1);

  await clicarAte(
    () => ticket.getByRole("button", { name: "Informar destino: retorno à usina" }).click(),
    () => expect(ticket.getByLabel("Observação *")).toBeVisible({ timeout: 5_000 }),
  );
  await ticket.getByLabel("Foto *").setInputFiles(await fotoPequena(page, "destino.jpg"));
  await ticket.getByLabel("Observação *").fill("Carga voltou ao silo da usina.");
  await ticket.getByRole("button", { name: "Confirmar" }).click();
  await expect
    .poll(async () => (await consultarBanco(`select retencao_destino from saida_carga where id = '${saida}'`))[0], { message: "Esperava o destino gravado.", timeout: 45_000 })
    .toBe("retorno_usina");
  await semRolagemLateral(page, "O ticket");
});

test("Chegada com temperatura fora da faixa: recusada na pista, retorno informado e cancelamento da não conformidade por duas pessoas", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 2, previas: 1, gestor: true });
  const { page } = await entrarNoCelular(browser, campo.apontador, campo, "/descarga", { largura: 390 });
  await page.locator("#descarga-codigo").fill(campo.ids.codigo_2);
  await page.getByRole("button", { name: "Conferir carga" }).click();
  await expect(page.getByRole("region", { name: "Carga conferida" })).toBeVisible();
  await page.getByRole("button", { name: /^Somar à aplicação aberta/ }).click();
  await medirNaChegada(page, "100");
  await expect(page.getByTestId("descarga-aviso-temperatura")).toBeVisible();
  await page.getByRole("button", { name: "Registrar descarga" }).click();
  await expect(page.getByTestId("descarga-resultado")).toBeVisible({ timeout: 45_000 });
  const [descarga, status] = (await consultarBanco(`select id::text || '|' || status from descarga_carga where obra_id = '${campo.ids.obra}' order by criado_em desc limit 1`))[0].split("|");
  expect(status).toBe("recusada_pista");
  const ncs = await ncsDaObra(campo.ids.obra);
  expect(ncs, "Esperava uma não conformidade da carga recusada.").toHaveLength(1);
  expect(ncs[0]).toContain("recusada na pista");

  // O apontador informa o retorno à usina, com foto e observação.
  await irPara(page, "/descarga");
  await paginaInterativa(page);
  await expect(page.getByText("falta informar o retorno à usina")).toBeVisible();
  await page.locator(`#foto-retorno-${descarga}`).setInputFiles(await fotoPequena(page, "retorno.jpg"));
  await page.locator(`#obs-${descarga}`).fill("Caminhão voltou à usina com a carga.");
  await page.getByRole("button", { name: "Informar retorno à usina" }).click();
  await expect(page.getByText("retorno à usina informado")).toBeVisible({ timeout: 45_000 });
  await semRolagemLateral(page, "A descarga");

  // O gestor pede o cancelamento; quem pede não confirma. O administrador confere e confirma.
  const nc = ncs[0].split("|")[0];
  const etapa = async () => (await consultarBanco(`select etapa_nc from tarefa where id = '${nc}'`))[0];
  const gestor = (await entrarNoCelular(browser, campo.gestor!, campo, `/nc?nc=${nc}`, { largura: 1280 })).page;
  await clicarAte(
    () => gestor.getByTestId("nc-btn-pedir-cancelamento").click(),
    () => expect(gestor.getByTestId("nc-form-cancelamento")).toBeVisible({ timeout: 5_000 }),
  );
  await gestor.getByTestId("nc-input-categoria").selectOption({ index: 1 });
  await gestor.getByTestId("nc-input-cancel-motivo").fill("Leitura feita com o termômetro fora da massa.");
  await gestor.getByTestId("nc-input-cancel-evidencia").fill("Foto da segunda leitura no diário de obra.");
  await gestor.getByTestId("nc-btn-enviar-pedido").click();
  await expect(gestor.getByTestId("nc-pedido-outra-pessoa")).toBeVisible({ timeout: 45_000 });
  await expect(gestor.getByTestId("nc-btn-confirmar-cancelamento"), "Quem pede não confirma o próprio pedido.").toHaveCount(0);
  expect(await etapa(), "A não conformidade só é cancelada depois da segunda pessoa.").not.toBe("cancelada");

  const adm = campo.admin.page;
  await irPara(adm, `/nc?nc=${nc}`);
  await paginaInterativa(adm);
  await expect(adm.getByTestId("nc-pedido-resumo")).toContainText("Leitura feita com o termômetro fora da massa.");
  await adm.getByTestId("nc-btn-confirmar-cancelamento").click();
  await expect.poll(etapa, { message: "Esperava a não conformidade cancelada.", timeout: 45_000 }).toBe("cancelada");

  // O topo do quadro conta a cancelada do mês e leva à lista; a tela de qualidade traz a categoria.
  await irPara(gestor, "/nc");
  const canceladas = gestor.getByRole("link", { name: "1 cancelada neste mês" });
  await expect(canceladas).toBeVisible();
  await canceladas.click();
  await expect(gestor.getByTestId(`nc-card-${nc}`)).toBeVisible({ timeout: 45_000 });
  await irPara(gestor, "/qualidade");
  await expect(gestor.locator('[data-label="Canceladas no mês"]')).toContainText("1 cancelada para");
  await expect(gestor.getByTestId("nc-indicadores-categorias")).toBeVisible();
  await expect(gestor.getByTestId("nc-indicadores-categorias")).not.toContainText("Nenhuma cancelada");
});

test("Descarga registrada sem internet fica no celular e sobe quando o sinal volta", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const { ctx, page } = await entrarNoCelular(browser, campo.apontador, campo, "/descarga", { largura: 390 });
  const total = async () => Number((await consultarBanco(`select count(*) from descarga_carga where obra_id = '${campo.ids.obra}'`))[0]);
  expect(await total()).toBe(1);

  await ctx.setOffline(true);
  await page.locator("#descarga-codigo").fill(campo.ids.codigo_2);
  await page.getByRole("button", { name: "Conferir carga" }).click();
  await expect(page.getByText("Sem internet: a carga")).toBeVisible();
  await page.locator("#descarga-rodovia").selectOption("BR-999");
  await page.locator("#descarga-km").fill("410,05");
  await page.locator("#descarga-faixa").selectOption("faixa_1");
  await page.getByRole("button", { name: /^Somar à aplicação aberta/ }).click();
  await medirNaChegada(page, "160");
  await page.getByRole("button", { name: "Registrar descarga" }).click();
  await expect(page.getByTestId("descarga-resultado")).toContainText("Descarga guardada no celular");
  await semRolagemLateral(page, "A descarga sem internet");
  expect(await total(), "Sem internet nada chega ao servidor.").toBe(1);

  await ctx.setOffline(false);
  await expect.poll(total, { message: "Esperava a descarga no servidor depois de voltar o sinal.", timeout: 90_000 }).toBe(2);
  const [linha] = await consultarBanco(`select status || '|' || aplicacao_id::text from descarga_carga where obra_id = '${campo.ids.obra}' order by criado_em desc limit 1`);
  expect(linha).toBe(`registrada|${campo.ids.aplicacao}`);
});

test("O administrador cadastra a empreiteira e o gestor a habilita na obra", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true });
  const adm = campo.admin.page;
  await irPara(adm, "/empreiteiras?novo=1");
  await paginaInterativa(adm);
  await adm.getByTestId("empreiteira-input-nome").fill("Empreiteira Nova");
  await adm.getByTestId("empreiteira-btn-salvar").click();
  const buscar = async () => (await consultarBanco(`select id::text from empreiteira where tenant_id = '${campo.ids.tenant}' and nome = 'Empreiteira Nova'`))[0];
  await expect.poll(buscar, { message: "Esperava a empreiteira cadastrada.", timeout: 45_000 }).toBeTruthy();
  const empreiteira = await buscar();

  const { page } = await entrarNoCelular(browser, campo.gestor!, campo, `/empreiteiras/${empreiteira}`, { largura: 390 });
  await expect(page.getByText("Nenhuma obra habilitada para esta empreiteira.")).toBeVisible();
  await page.locator("#hab-obra").selectOption({ label: campo.obra });
  await page.locator("#hab-ini").fill(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Habilitar em obra" }).click();
  await expect(page.getByTestId("obras-habilitadas").getByText("sem fim")).toBeVisible({ timeout: 45_000 });
  await semRolagemLateral(page, "A empreiteira");
  expect(await consultarBanco(`select obra_id::text from obra_empreiteira where empreiteira_id = '${empreiteira}'`)).toEqual([campo.ids.obra]);
});
