import { expect, test, type Page } from "@playwright/test";
import { assinarFicha, consultarBanco, entrarNoCelular, fotoPequena, prepararAssinatura, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Amostra que viaja da coleta ao laudo (0254): o campo registra e imprime a etiqueta, a obra envia com a guia, o laboratório lê o QR
// e registra a chegada com problema e foto, o gestor é avisado e decide, e a ficha só é validada com a amostra ligada. Dados fictícios.

/** Nenhuma tela rola para o lado, do celular ao computador. Termina em 1280. */
const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};
const statusDa = async (ficha: string) => (await consultarBanco(`select status from ficha_en_saio where id = '${ficha}'`))[0];

test("Da coleta ao laudo: etiqueta, guia, chegada com problema, decisão do gestor e ficha assinada só com a amostra", async ({ browser }) => {
  test.setTimeout(480_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, laboratorio: true });
  const obra = campo.ids.obra;
  const [laboratorio] = await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, 'Laboratório Exemplo', 'Cidade Exemplo', 'BA' from obra where id = '${obra}' returning id`);
  await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, 'Laboratório Vizinho', 'Cidade Exemplo', 'BA' from obra where id = '${obra}'`);

  // O campo registra a amostra no celular e a etiqueta sai com o código.
  const { page: c } = await entrarNoCelular(browser, campo.apontador, campo, "/amostras/nova", { largura: 375 });
  await paginaInterativa(c);
  await clicarAte(
    () => c.getByLabel("Mistura asfáltica").check(),
    () => expect(c.getByLabel("Onde foi colhida")).toBeVisible({ timeout: 5_000 }),
  );
  await c.getByRole("button", { name: "Salvar e gerar etiqueta" }).click();
  await expect(c.getByText("Escolha o laboratório de destino.")).toBeVisible();
  await c.getByLabel("Onde foi colhida").selectOption({ label: "Usina, no caminhão" });
  await c.getByLabel("Caminhão, km ou pilha").fill("Caminhão ABC-0X00");
  await c.getByLabel("Quantidade (kg)").fill("12,5");
  await c.getByLabel("Laboratório de destino").selectOption({ label: "Laboratório Exemplo" });
  await c.getByLabel("Densidade máxima (Rice)").check();
  await c.getByLabel("Teor de ligante, granulometria e Marshall").check();
  await cabeNaTela(c, "Registro da amostra");
  await c.getByRole("button", { name: "Salvar e gerar etiqueta" }).click();
  await expect(c).toHaveURL(/\/etiquetas\/amostra\?amostra=[0-9a-f-]{36}/, { timeout: 45_000 });
  const amostra = c.url().match(/[0-9a-f-]{36}/)![0];
  await expect(c.getByText("AM-000001").first()).toBeVisible();
  await cabeNaTela(c, "Etiqueta");

  // O laboratório é ligado à pessoa e abre a ficha antes de a amostra chegar.
  const [pessoa] = await consultarBanco(`select id from app_user where email = '${campo.laboratorio!.email}'`);
  const a = campo.admin.page;
  await irPara(a, `/admin/usuarios/${pessoa}`);
  await paginaInterativa(a);
  const salvarLab = a.getByRole("button", { name: /^Salvar laboratório em/ });
  await clicarAte(
    async () => void (await a.getByLabel(/^Laboratório em/).selectOption({ label: "Laboratório Exemplo" })),
    () => expect(salvarLab).toBeVisible({ timeout: 5_000 }),
  );
  await salvarLab.click();
  await expect.poll(async () => (await consultarBanco(`select count(*) from projeto_membership where laboratorio_id = '${laboratorio}'`))[0], { timeout: 30_000 }).toBe("1");

  // O gestor envia com a guia.
  const { page: g } = await entrarNoCelular(browser, campo.gestor!, campo, "/amostras", { largura: 1280 });
  await expect(g.getByRole("region", { name: "Esperam envio" })).toContainText("AM-000001");
  await cabeNaTela(g, "Lista de amostras");
  await irPara(g, "/amostras/envios/nova");
  await paginaInterativa(g);
  await clicarAte(
    () => g.getByLabel(/AM-000001/).check(),
    () => expect(g.getByText("1 amostra marcada")).toBeVisible({ timeout: 5_000 }),
  );
  await g.getByRole("button", { name: "Conferir envio" }).click();
  await expect(g.getByText("Informe quem leva as amostras.")).toBeVisible();
  await g.getByLabel("Quem leva as amostras").fill("Fulano de Tal");
  await cabeNaTela(g, "Envio de amostras");
  await g.getByRole("button", { name: "Conferir envio" }).click();
  await g.getByRole("dialog", { name: "Conferir antes de despachar" }).getByRole("button", { name: "Despachar envio" }).click();
  await expect(g.getByRole("heading", { name: "Envio de amostras GA-0001" })).toBeVisible({ timeout: 45_000 });
  await cabeNaTela(g, "Detalhe do envio");
  await g.getByRole("link", { name: "Imprimir guia" }).click();
  await expect(g).toHaveURL(/\/guias\/amostra\?envio=/);
  await expect(g.getByText("AM-000001").first()).toBeVisible();

  // O laboratório lê o QR da etiqueta (leitor do navegador simulado) e registra a chegada com problema: sem foto não grava.
  const { page: l, ctx } = await entrar(browser, campo.laboratorio!.email);
  await ctx.addInitScript(() => {
    const w = window as unknown as { BarcodeDetector: unknown };
    w.BarcodeDetector = class {
      detect = async () => [{ rawValue: localStorage.getItem("e2e-qr") ?? "" }];
    };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          const tela = document.createElement("canvas");
          setInterval(() => tela.getContext("2d")!.fillRect(0, 0, 9, 9), 100);
          return tela.captureStream(10);
        },
      },
    });
  });
  await irPara(l, "/amostras");
  await paginaInterativa(l);
  await expect(l.getByRole("region", { name: "A caminho do laboratório" })).toContainText("AM-000001");
  await l.evaluate(() => localStorage.setItem("e2e-qr", "AM-000099"));
  await l.getByRole("button", { name: "Ler QR" }).click();
  await expect(l.getByText("A amostra AM-000099 não está na sua lista.", { exact: false })).toBeVisible();
  await l.evaluate(() => localStorage.setItem("e2e-qr", "AM-000001"));
  await l.getByRole("button", { name: "Ler QR" }).click();
  const chegada = l.getByRole("dialog", { name: "Chegada da amostra AM-000001" });
  await expect(chegada).toBeVisible({ timeout: 30_000 });
  await chegada.getByLabel("Embalagem aberta").check();
  await chegada.getByRole("button", { name: "Registrar chegada" }).click();
  await expect(chegada.getByRole("alert")).toContainText("Tire a foto da amostra.");
  await cabeNaTela(l, "Chegada da amostra");
  await chegada.getByLabel("Foto da amostra").setInputFiles(await fotoPequena(l, "amostra.jpg"));
  await chegada.getByRole("button", { name: "Registrar chegada" }).click();
  await expect(chegada).toHaveCount(0, { timeout: 45_000 });
  await expect(l.getByText("Espera decisão do gestor").first()).toBeVisible();
  await expect(l.getByRole("button", { name: "Abrir ficha" }), "Sem a decisão do gestor, a ficha não abre pela amostra.").toHaveCount(0);
  const foto = await l.getByRole("link", { name: "Ver foto" }).getAttribute("href");
  expect((await l.request.get(foto!)).status(), "A foto da amostra devia abrir para o laboratório.").toBe(200);
  await cabeNaTela(l, "Amostra com problema");

  // O gestor é avisado na página inicial e manda ensaiar.
  await irPara(g, "/home");
  const aviso = g.getByRole("link", { name: /Ver amostras/ });
  await expect(g.getByText(/1 amostra chegou com problema ao laboratório/)).toBeVisible();
  await expect(aviso).toBeVisible();
  await irPara(g, `/amostras/${amostra}`);
  await paginaInterativa(g);
  const decisao = g.getByRole("dialog", { name: "Decidir sobre AM-000001" });
  await clicarAte(
    () => g.getByRole("button", { name: "Decidir" }).click(),
    () => expect(decisao).toBeVisible({ timeout: 5_000 }),
  );
  await decisao.getByLabel("Ensaiar assim mesmo").check();
  await decisao.getByLabel("Motivo da decisão").fill("A embalagem abriu no transporte, sem perda de material.");
  await decisao.getByRole("button", { name: "Confirmar decisão" }).click();
  await expect(decisao).toHaveCount(0, { timeout: 45_000 });
  await cabeNaTela(g, "Amostra decidida");
  await irPara(g, "/home");
  await expect(g.getByText(/amostra chegou com problema ao laboratório/)).toHaveCount(0);

  // Pela amostra, a ficha já nasce ligada a ela.
  await irPara(l, `/amostras/${amostra}`);
  await paginaInterativa(l);
  await l.getByRole("listitem").filter({ hasText: "Teor de ligante" }).getByRole("button", { name: "Abrir ficha" }).click();
  await expect(l).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 60_000 });
  await expect(l.getByTestId("ficha-amostra").getByRole("link", { name: "AM-000001" })).toBeVisible();

  // A ficha aberta sem amostra não é assinada, e sem assinatura não é validada; ligada à amostra, é.
  await irPara(l, "/fichas/nova");
  await paginaInterativa(l);
  await clicarAte(
    () => l.getByTestId("nova-ficha-obra").selectOption(obra).then(() => undefined),
    () => expect(l.getByTestId("nova-ficha-fe").locator('option[value="FE34"]')).toHaveCount(1, { timeout: 5_000 }),
  );
  await l.getByTestId("nova-ficha-fe").selectOption("FE34");
  await l.getByTestId("nova-ficha-abrir").click();
  await expect(l).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 60_000 });
  const ficha = l.url().match(/[0-9a-f-]{36}/)![0];
  await paginaInterativa(l);
  for (const det of ["det1", "det2", "det3"]) {
    for (const [linha, valor] of [["A", "1500"], ["B", "7500"], ["C", "8390"]]) {
      await l.getByTestId(`grade-table-replicates-input-${det}-${linha}`).fill(valor);
    }
  }
  await l.locator("#grade-cell-temperatura_agua").fill("25");
  await l.locator("#grade-cell-densidade_agua_T").fill("0.9971");
  await l.getByTestId("grade-action-salvar").click();
  await expect
    .poll(async () => (await consultarBanco(`select round((resultado_calc->>'gmm')::numeric, 3) from ficha_en_saio where id = '${ficha}'`))[0], { message: "Esperava o ensaio gravado.", timeout: 45_000 })
    .toBe("2.459");
  for (const destino of ["em_coleta", "em_ensaio"]) {
    await irPara(l, `/fichas/${ficha}`);
    await paginaInterativa(l);
    await l.getByTestId(`grade-action-submit-${destino}`).click();
    await expect.poll(() => statusDa(ficha), { message: `Esperava a ficha em ${destino}.`, timeout: 45_000 }).toBe(destino);
  }
  const validar = async () => {
    await irPara(g, `/fichas/${ficha}`);
    await paginaInterativa(g);
    await clicarAte(
      () => g.getByTestId("grade-action-validado").click(),
      () => expect(g.getByTestId("grade-action-justificativa-validado")).toBeVisible({ timeout: 5_000 }),
    );
    await g.getByTestId("grade-action-justificativa-validado").fill("Três determinações conferidas.");
    await g.getByTestId("grade-action-submit-validado").click();
  };
  await prepararAssinatura(campo, laboratorio);
  await irPara(l, `/fichas/${ficha}`);
  await paginaInterativa(l);
  await clicarAte(
    () => l.getByTestId("ficha-assinar").click(),
    () => expect(l.getByTestId("ficha-assinatura-erro")).toHaveText("Ligue a ficha à amostra ensaiada antes de assinar.", { timeout: 20_000 }),
  );

  await irPara(l, `/fichas/${ficha}`);
  await paginaInterativa(l);
  const caixa = l.getByTestId("ficha-amostra");
  await caixa.getByLabel("Amostra ensaiada").selectOption(amostra);
  await caixa.getByRole("button", { name: "Salvar amostra" }).click();
  await expect(caixa.getByRole("link", { name: "AM-000001" })).toBeVisible({ timeout: 45_000 });
  await cabeNaTela(l, "Ficha com amostra");
  await assinarFicha(l, ficha);
  await validar();
  await expect.poll(() => statusDa(ficha), { message: "Esperava a ficha validada com a amostra ligada.", timeout: 45_000 }).toBe("validado");

  // Com ficha validada, a chegada e a decisão não mudam mais.
  await irPara(l, `/amostras/${amostra}`);
  await expect(l.getByRole("heading", { name: "Amostra AM-000001" })).toBeVisible();
  await expect(l.getByRole("button", { name: "Corrigir chegada" })).toHaveCount(0);
  await irPara(g, `/amostras/${amostra}`);
  await expect(g.getByRole("heading", { name: "Amostra AM-000001" })).toBeVisible();
  await expect(g.getByRole("button", { name: "Mudar decisão" })).toHaveCount(0);
});
