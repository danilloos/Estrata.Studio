import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Prazo de guarda das cargas (0256): sem prazo o administrador é avisado; ele define, espera 7 dias, e a rotina apaga a localização
// e o motorista da carga vencida. As datas são recuadas no banco descartável. Dados fictícios.

/** Nenhuma tela rola para o lado, do celular ao computador. Termina em 1280. */
const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};

test("Prazo de guarda: aviso, definição, espera e apagamento da carga vencida", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const obra = campo.ids.obra;
  const page = campo.admin.page;
  const [descarga] = await consultarBanco(`select id from descarga_carga where obra_id = '${obra}'`);
  const [vencida] = await consultarBanco(`select saida_id from descarga_carga where id = '${descarga}'`);
  const comDados = () =>
    consultarBanco(`select s.id from saida_carga s join saida_carga_motorista m on m.saida_id = s.id where s.obra_id = '${obra}' and s.gps_lat is not null`);
  expect(await comDados(), "A semente devia dar localização e motorista às duas cargas.").toHaveLength(2);

  await irPara(page, "/admin");
  await expect(page.getByTestId("aviso-guarda-carga")).toContainText("Nada é anonimizado");
  await cabeNaTela(page, "Administração");
  await page.getByRole("link", { name: "Definir prazo" }).click();
  await expect(page).toHaveURL(/\/admin\/privacidade/);
  await paginaInterativa(page);
  const secao = page.getByTestId("guarda-carga");
  await expect(secao).toContainText("Nenhum prazo definido");

  const prazo = page.getByLabel(/Prazo em anos/);
  await clicarAte(
    () => secao.getByRole("button", { name: "Definir prazo" }).click(),
    () => expect(prazo).toBeVisible({ timeout: 5_000 }),
  );
  await prazo.fill("61");
  await page.getByRole("button", { name: "Salvar prazo" }).click();
  await expect(page.getByText("Informe um número inteiro de 1 a 60 anos.")).toBeVisible();
  await cabeNaTela(page, "Definir prazo");
  await prazo.fill("1");
  await page.getByRole("button", { name: "Salvar prazo" }).click();
  await expect(secao).toContainText("Prazo de 1 ano", { timeout: 45_000 });
  await expect(secao).toContainText("Começa a valer em");

  // Uma das cargas passa a ter 2 anos. Na espera de 7 dias, a rotina não toca nela.
  await consultarBanco(
    `set session_replication_role = replica; update saida_carga set data_hora = now() - interval '2 years' where id = '${vencida}'; update descarga_carga set data_hora = now() - interval '2 years' where id = '${descarga}'`,
  );
  const rodar = () =>
    consultarBanco("update limpeza_controle set ultima_em = 'epoch' where nome = 'guarda_carga'; select anonimizar_cargas_vencidas()");
  await rodar();
  expect(await comDados()).toHaveLength(2);
  await irPara(page, "/admin/privacidade");
  await expect(secao).toContainText("1 saída de carga já passou do prazo e perde esses dados nessa data");
  await cabeNaTela(page, "Prazo de guarda");

  // Passada a espera, só a vencida perde os dados.
  await consultarBanco(`update tenant set guarda_carga_desde = now() - interval '8 days' where id = (select tenant_id from obra where id = '${obra}')`);
  await rodar();
  const restantes = await comDados();
  expect(restantes).toHaveLength(1);
  expect(restantes[0]).not.toBe(vencida);

  await irPara(page, "/admin/privacidade");
  await expect(secao).toContainText("Em vigor desde");
  await expect(secao).not.toContainText("já passou do prazo");
  await irPara(page, `/saidas?ticket=${vencida}`);
  await expect(page.getByTestId("saida-localizacao")).toContainText(/Apagada em \d{2}\/\d{2}\/\d{4} pelo prazo de guarda/);
  await irPara(page, `/descarga/${descarga}`);
  await expect(page.getByText(/Apagado em \d{2}\/\d{2}\/\d{4} pelo prazo de guarda/)).toBeVisible();
  await irPara(page, "/admin");
  await expect(page.getByTestId("aviso-guarda-carga")).toHaveCount(0);
});
