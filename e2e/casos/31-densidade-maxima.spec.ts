import { expect, test, type Page } from "@playwright/test";
import { assinarFicha, consultarBanco, entrarNoCelular, prepararAssinatura, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// A densidade máxima medida na FE34 chega sozinha à ficha da mesma mistura, com a origem à vista; trocar pede motivo; e, quando o
// ensaio de origem deixa de valer, a ficha já validada não muda e o gestor é avisado na página inicial. Dados fictícios.

const MOTIVO_TROCA = "Valor do ensaio de referência da usina.";
const atributo = async (ficha: string, chave: string) =>
  (await consultarBanco(`select coalesce(atributos->>'${chave}', 'nulo') from ficha_en_saio where id = '${ficha}'`))[0];
const densidade = async (ficha: string) =>
  (await consultarBanco(`select coalesce(resultado_bruto->>'densidade_maxima_teorica_gmm', 'nulo') from ficha_en_saio where id = '${ficha}'`))[0];
const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** O laboratório abre a ficha pelo formulário dele, já com a mistura escolhida. */
async function abrirFichaDaMistura(lab: Page, obra: string, fe: string, traco: string): Promise<string> {
  await irPara(lab, "/fichas/nova");
  await paginaInterativa(lab);
  await clicarAte(
    () => lab.getByTestId("nova-ficha-obra").selectOption(obra).then(() => undefined),
    () => expect(lab.getByTestId("nova-ficha-fe").locator(`option[value="${fe}"]`)).toHaveCount(1, { timeout: 5_000 }),
  );
  await lab.getByTestId("nova-ficha-fe").selectOption(fe);
  await lab.getByTestId("nova-ficha-traco").selectOption(traco);
  await lab.getByTestId("nova-ficha-abrir").click();
  await expect(lab).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 60_000 });
  return lab.url().match(/[0-9a-f-]{36}/)![0];
}

async function abrirFicha(page: Page, ficha: string) {
  await irPara(page, `/fichas/${ficha}`);
  await paginaInterativa(page);
}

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
  await expect
    .poll(async () => (await consultarBanco(`select status from ficha_en_saio where id = '${ficha}'`))[0], { message: `Esperava a ficha em ${destino}.`, timeout: 45_000 })
    .toBe(destino);
}

test("A densidade máxima validada chega à ficha da mesma mistura; a troca pede motivo; a validada não muda e o gestor é avisado", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, laboratorio: true });
  const lab = (await entrar(browser, campo.laboratorio!.email)).page;
  await lab.setViewportSize({ width: 1280, height: 900 });

  // Antes do ensaio: a ficha que usa o valor avisa que ainda não há densidade máxima validada.
  const usa = await abrirFichaDaMistura(lab, campo.ids.obra, "FE22", campo.ids.dosagem_a);
  const outra = await abrirFichaDaMistura(lab, campo.ids.obra, "FE22", campo.ids.dosagem_b);
  await abrirFicha(lab, usa);
  const caixa = lab.getByRole("region", { name: "Densidade máxima da mistura" });
  await expect(caixa).toContainText("ainda não tem ensaio de densidade máxima");
  await expect(lab.getByTestId("traco-seletor").getByRole("combobox")).toHaveValue(campo.ids.dosagem_a);

  // O laboratório mede (três determinações: 1.500 / (1.500 + 7.500 − 8.390) = 2,459) e o gestor valida.
  const rice = await abrirFichaDaMistura(lab, campo.ids.obra, "FE34", campo.ids.dosagem_a);
  // Este caso é o da densidade: a ficha entra como as anteriores à 0254, sem amostra obrigatória (a amostra é o caso 34).
  await consultarBanco(`begin; set local session_replication_role = replica; update ficha_en_saio set exige_amostra = false where id = '${rice}'; commit`);
  await abrirFicha(lab, rice);
  for (const det of ["det1", "det2", "det3"]) {
    for (const [linha, valor] of [["A", "1500"], ["B", "7500"], ["C", "8390"]]) {
      await lab.getByTestId(`grade-table-replicates-input-${det}-${linha}`).fill(valor);
    }
  }
  await lab.locator("#grade-cell-temperatura_agua").fill("25");
  await lab.locator("#grade-cell-densidade_agua_T").fill("0.9971");
  await lab.getByTestId("grade-action-salvar").click();
  await expect
    .poll(async () => (await consultarBanco(`select round((resultado_calc->>'gmm')::numeric, 3) from ficha_en_saio where id = '${rice}'`))[0], {
      message: "Esperava a densidade máxima calculada e gravada.",
      timeout: 45_000,
    })
    .toBe("2.459");
  await mudarStatus(lab, rice, "em_coleta");
  await mudarStatus(lab, rice, "em_ensaio");
  await prepararAssinatura(campo);
  await assinarFicha(lab, rice);
  const gestor = (await entrarNoCelular(browser, campo.gestor!, campo, "/fichas", { largura: 1280 })).page;
  await mudarStatus(gestor, rice, "validado", "Três determinações conferidas com o caderno.");

  // O valor chega sozinho à ficha aberta da mesma mistura, e só a ela.
  await expect.poll(() => densidade(usa), { message: "Esperava o valor na ficha da mesma mistura.", timeout: 45_000 }).toBe("2.459");
  expect(await atributo(usa, "gmm_ref_origem_id")).toBe(rice);
  expect(await densidade(outra), "Ficha de outra mistura não recebe o valor.").toBe("nulo");
  const [codigo] = await consultarBanco(`select codigo_exibicao from ficha_en_saio where id = '${rice}'`);
  await abrirFicha(lab, usa);
  await expect(caixa).toContainText("2,459");
  await expect(caixa).toContainText(codigo);

  // Trocar por valor digitado sem motivo é recusado; com motivo, grava.
  await clicarAte(
    () => caixa.getByRole("button", { name: "Trocar" }).click(),
    () => expect(caixa.getByLabel("De onde vem o valor")).toBeVisible({ timeout: 5_000 }),
  );
  await caixa.getByLabel("De onde vem o valor").selectOption("manual");
  // No celular, a barra de ações fixa não pode encobrir a mensagem de erro.
  await lab.setViewportSize({ width: 390, height: 844 });
  await caixa.getByRole("button", { name: "Usar" }).click();
  await expect(caixa.getByRole("alert")).toBeVisible();
  await expect
    .poll(
      () =>
        caixa.getByRole("alert").evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
      { message: "A mensagem de erro não devia ficar atrás da barra de ações." },
    )
    .toBe(true);
  await lab.setViewportSize({ width: 1280, height: 900 });
  await caixa.getByLabel(/Motivo da troca/).fill(MOTIVO_TROCA);
  await caixa.getByRole("button", { name: "Usar" }).click();
  await expect(caixa).toContainText(MOTIVO_TROCA);
  await expect.poll(() => atributo(usa, "gmm_ref_motivo"), { message: "Esperava o motivo gravado.", timeout: 45_000 }).toBe(MOTIVO_TROCA);

  // Voltar ao ensaio da mesma mistura não pede motivo.
  await caixa.getByRole("button", { name: "Trocar" }).click();
  await caixa.getByLabel("De onde vem o valor").selectOption("");
  await caixa.getByRole("button", { name: "Usar" }).click();
  await expect.poll(() => atributo(usa, "gmm_ref_origem_id"), { message: "Esperava a origem de volta.", timeout: 45_000 }).toBe(rice);
  // Nome comprido de equipamento não pode alargar a ficha.
  await consultarBanco(`insert into equipamento (tenant_id, descricao) select tenant_id, 'Prensa de ensaio fictícia com descrição bem comprida para o celular' from obra where id = '${campo.ids.obra}'`);
  await lab.setViewportSize({ width: 390, height: 844 });
  await abrirFicha(lab, usa);
  await expect(caixa).toBeVisible();
  await expect(lab.getByTestId("ficha-equipamento-escolher")).toContainText("Prensa de ensaio fictícia");
  expect(await semRolagemLateral(lab), "A ficha não devia rolar para o lado no celular.").toBe(true);

  // Ficha que usou o valor já validada (posta direto no banco da pilha): o ensaio de origem é reprovado depois.
  await irPara(gestor, "/home");
  await expect(gestor.getByText(/densidade máxima cujo ensaio de origem mudou/)).toHaveCount(0);
  await consultarBanco(`begin; set local session_replication_role = replica; update ficha_en_saio set status = 'validado', validado_em = now() where id = '${usa}'; commit`);
  await mudarStatus(gestor, rice, "reprovado", "Balança fora de calibração no dia do ensaio.");
  expect(await densidade(usa), "Ficha validada não muda.").toBe("2.459");
  await irPara(gestor, "/home");
  const aviso = gestor.getByRole("status").filter({ hasText: "densidade máxima cujo ensaio de origem mudou" });
  await expect(aviso).toBeVisible();
  await expect(aviso.locator(`a[href="/fichas/${usa}"]`)).toBeVisible();
  await gestor.setViewportSize({ width: 390, height: 844 });
  expect(await semRolagemLateral(gestor), "A página inicial não devia rolar para o lado no celular.").toBe(true);
  await abrirFicha(gestor, usa);
  await expect(gestor.getByRole("region", { name: "Densidade máxima da mistura" })).toContainText("Esta ficha não muda sozinha");
});
