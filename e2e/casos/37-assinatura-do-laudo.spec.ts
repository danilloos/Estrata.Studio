import { expect, test, type Page } from "@playwright/test";
import { assinarFicha, consultarBanco, entrarNoCelular, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Assinatura do laudo (0259): a ficha diz o que falta para ser assinada e quem resolve, o administrador liga o laboratório e marca o
// responsável, só ele assina, corrigir anula, e o PDF e a validação só saem depois da assinatura. Dados fictícios.

const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};
const campoDaFicha = async (ficha: string, sql: string) => (await consultarBanco(`select ${sql} from ficha_en_saio where id = '${ficha}'`))[0];

test("O laudo só sai e só é validado depois de assinado pelo laboratorista responsável", async ({ browser }) => {
  test.setTimeout(480_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, laboratorio: true });
  const { obra, dosagem_a: traco } = campo.ids;
  const [laboratorio] = await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, 'Laboratório Exemplo', 'Cidade Exemplo', 'BA' from obra where id = '${obra}' returning id`);
  await consultarBanco(`update projeto_membership set laboratorio_id = '${laboratorio}' where user_id = (select id from app_user where email = '${campo.laboratorio!.email}')`);

  // O laboratório faz o ensaio até Em ensaio.
  const l = (await entrar(browser, campo.laboratorio!.email)).page;
  await l.setViewportSize({ width: 1280, height: 900 });
  await irPara(l, "/fichas/nova");
  await paginaInterativa(l);
  await clicarAte(
    () => l.getByTestId("nova-ficha-obra").selectOption(obra).then(() => undefined),
    () => expect(l.getByTestId("nova-ficha-fe").locator('option[value="FE34"]')).toHaveCount(1, { timeout: 5_000 }),
  );
  await l.getByTestId("nova-ficha-fe").selectOption("FE34");
  await l.getByTestId("nova-ficha-traco").selectOption(traco);
  await l.getByTestId("nova-ficha-abrir").click();
  await expect(l).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 60_000 });
  const ficha = l.url().match(/[0-9a-f-]{36}/)![0];
  // A amostra obrigatória é o caso 34.
  await consultarBanco(`begin; set local session_replication_role = replica; update ficha_en_saio set exige_amostra = false where id = '${ficha}'; commit`);
  const abrir = async (page: Page) => {
    await irPara(page, `/fichas/${ficha}`);
    await paginaInterativa(page);
  };
  await abrir(l);
  for (const det of ["det1", "det2", "det3"]) {
    for (const [linha, valor] of [["A", "1500"], ["B", "7500"], ["C", "8390"]]) {
      await l.getByTestId(`grade-table-replicates-input-${det}-${linha}`).fill(valor);
    }
  }
  await l.locator("#grade-cell-temperatura_agua").fill("25");
  await l.locator("#grade-cell-densidade_agua_T").fill("0.9971");
  await l.getByTestId("grade-action-salvar").click();
  await expect.poll(() => campoDaFicha(ficha, "round((resultado_calc->>'gmm')::numeric, 3)"), { message: "Esperava o ensaio gravado.", timeout: 45_000 }).toBe("2.459");
  for (const destino of ["em_coleta", "em_ensaio"]) {
    await abrir(l);
    await l.getByTestId(`grade-action-submit-${destino}`).click();
    await expect.poll(() => campoDaFicha(ficha, "status"), { message: `Esperava a ficha em ${destino}.`, timeout: 45_000 }).toBe(destino);
  }
  const pdf = (page: Page) => page.request.get(`/api/fichas/${ficha}/export?format=pdf`).then((r) => r.status());

  // Sem laboratório ligado: o laboratório vê quem resolve; o gestor vê o atalho; ninguém valida nem baixa o PDF.
  await abrir(l);
  const falta = l.getByTestId("ficha-assinatura-falta");
  await expect(falta).toContainText("Falta ligar um laboratório a esta obra.");
  await expect(falta).toContainText(`Quem resolve:`);
  await expect(falta).toContainText(campo.gestor!.nome);
  await expect(l.getByTestId("grade-action-export-pdf")).toHaveCount(0);
  expect(await pdf(l), "O PDF sem assinatura não devia sair pelo endereço.").toBe(403);
  await cabeNaTela(l, "Ficha sem laboratório");
  const g = (await entrarNoCelular(browser, campo.gestor!, campo, "/fichas", { largura: 1280 })).page;
  await abrir(g);
  await expect(g.getByTestId("ficha-assinatura-falta").getByRole("link", { name: "Abrir os laboratórios" })).toBeVisible();
  await expect(g.getByTestId("grade-action-validado")).toHaveCount(0);
  await expect(g.getByTestId("grade-action-reprovado")).toHaveCount(0);

  // O administrador vê a pendência no painel, liga a obra e marca o responsável.
  const a = campo.admin.page;
  await irPara(a, "/admin");
  const pendencia = a.locator('[data-pendencia="obra_sem_laboratorio"]');
  await expect(pendencia).toContainText("sem laboratório ligado");
  await expect(pendencia.getByRole("link", { name: "Resolver" })).toHaveAttribute("href", "/laboratorios");
  await irPara(a, `/laboratorios/${laboratorio}`);
  await paginaInterativa(a);
  await expect(a.getByTestId("responsavel-falta")).toBeVisible();
  await a.getByTestId(`obra-lab-toggle-${obra}`).click();
  await expect.poll(async () => (await consultarBanco(`select count(*) from obra_laboratorio where obra_id = '${obra}' and ativa`))[0], { timeout: 30_000 }).toBe("1");
  await irPara(a, "/admin");
  await expect(a.locator('[data-pendencia="laboratorio_sem_responsavel"]').getByRole("link", { name: "Marcar em Laboratório Exemplo" })).toHaveAttribute("href", `/laboratorios/${laboratorio}`);
  await cabeNaTela(a, "Painel do administrador");
  await irPara(a, `/laboratorios/${laboratorio}`);
  await paginaInterativa(a);
  await a.getByLabel("Pessoa").selectOption({ label: campo.laboratorio!.nome });
  await a.getByRole("button", { name: "Marcar responsável" }).click();
  await expect(a.getByRole("button", { name: `Desmarcar ${campo.laboratorio!.nome}` })).toBeVisible({ timeout: 30_000 });
  await expect(a.getByTestId("responsavel-falta")).toHaveCount(0);
  await cabeNaTela(a, "Cadastro do laboratório");
  await irPara(a, "/admin");
  await expect(a.locator('[data-pendencia="laboratorio_sem_responsavel"], [data-pendencia="obra_sem_laboratorio"]')).toHaveCount(0);

  // O gestor vê quem assina, sem botão; o responsável assina e o PDF sai.
  await abrir(g);
  await expect(g.getByTestId("ficha-assinatura")).toContainText(`Quem assina: ${campo.laboratorio!.nome}`);
  await expect(g.getByTestId("ficha-assinar")).toHaveCount(0);
  await assinarFicha(l, ficha);
  await expect(l.getByTestId("ficha-assinatura-quem")).toContainText(`${campo.laboratorio!.nome}, Laboratorista responsável, Laboratório Exemplo`);
  await expect(l.getByTestId("grade-action-export-pdf")).toBeVisible();
  expect(await pdf(l)).toBe(200);
  await cabeNaTela(l, "Ficha assinada");

  // Corrigir anula: o PDF volta a ficar preso até assinar de novo.
  await abrir(l);
  await l.locator("#grade-cell-temperatura_agua").fill("24");
  await l.getByTestId("grade-action-salvar").click();
  await expect(l.getByTestId("ficha-assinatura-anulada")).toBeVisible({ timeout: 45_000 });
  expect(await pdf(l)).toBe(403);
  await assinarFicha(l, ficha);

  // Assinada, o gestor valida, e o histórico guarda as duas assinaturas e a anulação.
  await abrir(g);
  await clicarAte(
    () => g.getByTestId("grade-action-validado").click(),
    () => expect(g.getByTestId("grade-action-justificativa-validado")).toBeVisible({ timeout: 5_000 }),
  );
  await g.getByTestId("grade-action-justificativa-validado").fill("Três determinações conferidas.");
  await g.getByTestId("grade-action-submit-validado").click();
  await expect.poll(() => campoDaFicha(ficha, "status"), { message: "Esperava a ficha validada.", timeout: 45_000 }).toBe("validado");
  await abrir(g);
  await expect(g.getByText("Laudo assinado", { exact: true })).toHaveCount(2);
  await expect(g.getByText("Assinatura anulada por correção da ficha")).toHaveCount(1);
  expect(await pdf(g)).toBe(200);
  await cabeNaTela(g, "Ficha validada");
});
