import { expect, test, type Page } from "@playwright/test";
import { assinarFicha, consultarBanco, entrarNoCelular, prepararAssinatura, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Caminho de ida e volta da ficha entre o laboratório e o gestor, com dados fictícios: devolver para correção (com motivo e sem
// não conformidade), motivo e histórico à vista do laboratório, validação de resultado Não conforme abrindo a não conformidade e o
// ensaio repetido a partir dela, que segura o encerramento até ter resultado.

const MOTIVO = "Conferir a carga do corpo de prova 2 e refazer a leitura.";
const statusDa = async (ficha: string) => (await consultarBanco(`select status from ficha_en_saio where id = '${ficha}'`))[0];
const ncsDa = async (ficha: string) =>
  consultarBanco(`select titulo from tarefa where origem_id = '${ficha}' order by criado_em`);

/** Abre a ficha com a página já interativa (o clique antes da hidratação se perde). */
async function abrirFicha(page: Page, ficha: string) {
  await irPara(page, `/fichas/${ficha}`);
  await paginaInterativa(page);
}

/** Muda o status pela barra da ficha; com motivo, abre o formulário, escreve e confirma. */
async function mudarStatus(page: Page, ficha: string, destino: string, motivo?: string) {
  await abrirFicha(page, ficha);
  if (motivo) {
    await clicarAte(
      () => page.getByTestId(`grade-action-${destino}`).click(),
      () => expect(page.getByTestId(`grade-action-justificativa-${destino}`)).toBeVisible({ timeout: 5_000 }),
    );
    await page.getByTestId(`grade-action-justificativa-${destino}`).fill(motivo);
  }
  await page.getByTestId(`grade-action-submit-${destino}`).click();
  await expect.poll(() => statusDa(ficha), { message: `Esperava a ficha em ${destino}.`, timeout: 45_000 }).toBe(destino);
}

test("Ficha devolvida volta ao laboratório com o motivo; validada com resultado Não conforme abre a não conformidade, que repete o ensaio", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, laboratorio: true });

  // A administradora cadastra a moldagem com um cilindro de 28 dias.
  const adm = campo.admin.page;
  await adm.setViewportSize({ width: 1280, height: 800 });
  await irPara(adm, "/fichas?categoria=concreto");
  await paginaInterativa(adm);
  const painel = adm.getByRole("dialog");
  await clicarAte(
    () => adm.getByRole("button", { name: "+ Nova moldagem" }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.getByTestId("moldagem-peca").fill("Laje do bloco B");
  await painel.getByTestId("moldagem-fck").fill("30");
  await painel.getByTestId("moldagem-idade").fill("28");
  await painel.getByTestId("moldagem-salvar").click();
  await expect(adm).toHaveURL(/\/concreto\/[0-9a-f-]{36}/);
  const moldagem = adm.url().match(/[0-9a-f-]{36}/)![0];

  // O laboratório abre a ficha pelo cilindro e lança uma ruptura abaixo do fck.
  const lab = (await entrar(browser, campo.laboratorio!.email)).page;
  await lab.setViewportSize({ width: 1280, height: 900 });
  await irPara(lab, `/concreto/${moldagem}`);
  await paginaInterativa(lab);
  await clicarAte(
    () => lab.getByRole("button", { name: "Abrir ficha nova de rompimento" }).first().click(),
    () => expect(lab).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 12_000 }),
  );
  const ficha = lab.url().match(/[0-9a-f-]{36}/)![0];
  await paginaInterativa(lab);
  await lab.locator("#grade-cell-data_ruptura").fill(new Date().toISOString().slice(0, 10));
  for (const cp of ["cp1", "cp2"]) {
    for (const [linha, valor] of [["carga_kgf", "12000"], ["diametro_cm", "10"], ["altura_cm", "20"]]) {
      await lab.getByTestId(`grade-table-replicates-input-${cp}-${linha}`).fill(valor);
    }
  }
  await lab.getByTestId("grade-action-salvar").click();
  await expect
    .poll(async () => (await consultarBanco(`select resultado_calc->>'fck_atendido' from ficha_en_saio where id = '${ficha}'`))[0], {
      message: "Esperava a ruptura gravada e abaixo do fck.",
      timeout: 45_000,
    })
    .toBe("0");
  await expect(lab.getByTestId("curva-resistencia")).toContainText("abaixo do esperado");
  await mudarStatus(lab, ficha, "em_coleta");
  await mudarStatus(lab, ficha, "em_ensaio");
  await abrirFicha(lab, ficha);
  await expect(lab.getByRole("button", { name: "Devolver para correção" }), "O laboratório não devolve ficha.").toHaveCount(0);

  // O gestor devolve com o motivo: volta a rascunho, sem não conformidade.
  const gestor = (await entrarNoCelular(browser, campo.gestor!, campo, "/fichas", { largura: 1280 })).page;
  await abrirFicha(gestor, ficha);
  await expect(gestor.getByTestId("grade-action-rascunho")).toHaveText("Devolver para correção");
  await mudarStatus(gestor, ficha, "rascunho", MOTIVO);
  expect(await ncsDa(ficha), "Devolver para correção não abre não conformidade.").toEqual([]);

  // O laboratório vê o motivo ao abrir a ficha e no histórico.
  await abrirFicha(lab, ficha);
  await expect(lab.getByTestId("grade-ficha-motivo")).toContainText(MOTIVO);
  await expect(lab.getByTestId("ficha-historico-decisoes")).toContainText(MOTIVO);
  await lab.setViewportSize({ width: 390, height: 844 });
  await expect(lab.getByTestId("grade-ficha-motivo")).toBeVisible();
  expect(await lab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "A ficha não devia rolar para o lado no celular.").toBe(true);
  await lab.setViewportSize({ width: 1280, height: 900 });
  await mudarStatus(lab, ficha, "em_coleta");
  await mudarStatus(lab, ficha, "em_ensaio");

  await prepararAssinatura(campo);
  await assinarFicha(lab, ficha);

  // O gestor valida o resultado Não conforme: a não conformidade nasce sozinha.
  await mudarStatus(gestor, ficha, "validado", "Resultado conferido com a prensa e com o caderno.");
  await expect.poll(() => ncsDa(ficha), { message: "Esperava uma não conformidade aberta pela validação.", timeout: 45_000 }).toHaveLength(1);
  expect((await ncsDa(ficha))[0]).toContain("validada com resultado Não conforme");
  await irPara(gestor, "/nc");
  await expect(gestor.getByText("validada com resultado Não conforme").first()).toBeVisible();

  // Pela não conformidade, o gestor abre a ficha que repete o ensaio: uma só, sem medidas e ligada à antiga.
  const [nc] = await consultarBanco(`select id from tarefa where origem_id = '${ficha}'`);
  await irPara(gestor, `/nc?nc=${nc}`);
  await paginaInterativa(gestor);
  const repeticoes = gestor.getByTestId("nc-repeticoes");
  await clicarAte(
    () => repeticoes.getByRole("button", { name: "Repetir ensaio" }).click(),
    () => expect(repeticoes.getByRole("link")).toHaveCount(1, { timeout: 20_000 }),
  );
  await expect(repeticoes.getByRole("button", { name: "Repetir ensaio" }), "Com uma repetição viva, o painel não oferece outra.").toHaveCount(0);
  const nova = (await repeticoes.getByRole("link").getAttribute("href"))!.match(/[0-9a-f-]{36}/)![0];
  expect(await consultarBanco(`select repete_ficha_id::text || ' ' || resultado_bruto::text from ficha_en_saio where id = '${nova}'`)).toEqual([`${ficha} {}`]);

  // O laboratório abre a ficha nova e sabe qual ela repete.
  await abrirFicha(lab, nova);
  await expect(lab.getByTestId("ficha-repeticao").locator(`a[href="/fichas/${ficha}"]`)).toBeVisible();
  await lab.setViewportSize({ width: 390, height: 844 });
  await expect(lab.getByTestId("ficha-repeticao")).toBeVisible();
  expect(await lab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "A ficha repetida não devia rolar para o lado no celular.").toBe(true);

  // Na última etapa (posta direto no banco da pilha), a NC espera o resultado da ficha nova para encerrar.
  await consultarBanco(`set session_replication_role = replica; update tarefa set etapa_nc = 'verificacao_eficacia' where id = '${nc}'`);
  await irPara(gestor, `/nc?nc=${nc}`);
  await expect(gestor.getByTestId("nc-encerrar-repeticao")).toContainText("ainda não tem resultado");
  await expect(gestor.getByTestId("nc-btn-avancar")).toBeDisabled();
});

test("O fiscal da usina abre o lote do dia a partir de Usinagem", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, fiscal: true });
  const { page } = await entrarNoCelular(browser, campo.fiscal!, campo, "/lotes", { largura: 390 });
  const abrir = page.getByRole("link", { name: "Abrir lote em Usina Exemplo" });
  await expect(abrir).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "Usinagem não devia rolar para o lado.").toBe(true);
  await abrir.click();
  await expect(page).toHaveURL(new RegExp(`/usinas/${campo.ids.usina}`));
  await expect(page.getByRole("button", { name: /Abrir lote/ }).first(), "O fiscal devia poder abrir o lote na página da usina.").toBeVisible();
  await expect(page.getByTestId("usina-ligantes"), "O fiscal acompanha as contas de ligante da usina.").toBeVisible();
  await expect(page.getByTestId("tanque-form-panel"), "O cadastro de tanques não é do fiscal.").toHaveCount(0);
  await irPara(page, "/home");
  await expect(page.locator('a[href="/nfe"], a[href="/rap"]'), "O início do fiscal não oferece tela que ele não abre.").toHaveCount(0);
  for (const tela of ["/nfe", "/usinas"]) {
    await page.goto(tela);
    await expect(page.locator("[data-aviso-sem-acesso-tela]"), `${tela} pelo endereço devia voltar ao início com o aviso.`).toBeVisible();
    await expect(page).toHaveURL(/\/home/);
  }
});
