import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Concreto moldado, do cadastro da moldagem ao cilindro ligado à ficha de rompimento: moldagem com 2 cilindros, etiquetas -1 e -2,
// ficha nova aberta pelo cilindro já preenchida, desligar o cilindro e a tela sem rolar para o lado no celular. Dados fictícios.

// As moldagens vivem em Fichas de ensaio, categoria Concreto; o endereço antigo `/concreto` redireciona para lá.
const LISTA_MOLDAGENS = "/fichas?categoria=concreto";

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** Preenche e envia o cadastro da moldagem no painel flutuante; devolve o id da moldagem aberta. */
async function cadastrarMoldagem(page: Page, dados: { peca: string; fck: string; nota?: string; idades: string[] }): Promise<string> {
  const painel = page.getByRole("dialog");
  await clicarAte(
    () => page.getByRole("button", { name: "+ Nova moldagem" }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.getByTestId("moldagem-peca").fill(dados.peca);
  await painel.getByTestId("moldagem-fck").fill(dados.fck);
  if (dados.nota) await painel.getByTestId("moldagem-nota").fill(dados.nota);
  for (let i = 1; i < dados.idades.length; i++) await painel.getByTestId("moldagem-add-cilindro").click();
  const campos = painel.getByTestId("moldagem-idade");
  await expect(campos).toHaveCount(dados.idades.length);
  for (const [i, idade] of dados.idades.entries()) await campos.nth(i).fill(idade);
  await painel.getByTestId("moldagem-salvar").click();
  await expect(page, "Esperava abrir a página da moldagem cadastrada.").toHaveURL(/\/concreto\/[0-9a-f-]{36}/);
  return page.url().match(/[0-9a-f-]{36}/)![0];
}

test("Moldagem com 2 cilindros: etiquetas -1 e -2, ficha de rompimento aberta pelo cilindro e cilindro desligado", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0 });
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 800 });

  // O endereço antigo da lista abre a categoria Concreto de Fichas de ensaio, com a seção Moldagens.
  await irPara(page, "/concreto");
  await expect(page).toHaveURL(/\/fichas\?categoria=concreto/);
  await expect(page.getByTestId("moldagens-secao").getByRole("heading", { name: "Moldagens" })).toBeVisible();

  // O menu não tem mais um item só do concreto, e trocar a categoria tira e devolve a seção.
  await expect(page.locator('nav a[href="/concreto"]')).toHaveCount(0);
  await paginaInterativa(page);
  const categoria = (valor: string) => page.getByRole("radiogroup", { name: "Filtrar por categoria" }).locator(`[data-segmented-option="${valor}"]`);
  await clicarAte(
    () => categoria("asfalto").click(),
    () => expect(page).toHaveURL(/\/fichas\?categoria=asfalto/, { timeout: 12_000 }),
  );
  await expect(page.getByRole("radiogroup", { name: "Filtrar por subgrupo" })).toBeVisible();
  await expect(page.getByTestId("moldagens-secao")).toHaveCount(0);
  await categoria("concreto").click();
  await expect(page.getByTestId("moldagens-secao")).toBeVisible();

  // Lista vazia explica o próximo passo; o cadastro é um painel flutuante por cima dela.
  await irPara(page, LISTA_MOLDAGENS);
  await paginaInterativa(page);
  await expect(page.getByText("Nenhuma moldagem de concreto ainda")).toBeVisible();
  await expect(page.getByText(/Cadastre a moldagem, informe a idade de cada cilindro/)).toBeVisible();

  // Nenhuma idade vem preenchida ou sugerida.
  await clicarAte(
    () => page.getByRole("button", { name: "+ Nova moldagem" }).click(),
    () => expect(page.getByRole("dialog")).toBeVisible({ timeout: 12_000 }),
  );
  await expect(page.getByTestId("moldagem-idade"), "A idade do cilindro não devia vir preenchida.").toHaveValue("");
  await page.keyboard.press("Escape");

  const id = await cadastrarMoldagem(page, { peca: "Laje do bloco B", fck: "30", nota: "NF 4521", idades: ["7", "28"] });
  await paginaInterativa(page);
  await expect(page.getByTestId("moldagem-codigo")).toHaveText("CPC-0001");
  await expect(page.getByTestId("cilindro-codigo")).toHaveText(["CPC-0001-1", "CPC-0001-2"]);
  await expect(page.getByTestId("cilindro-linha").first()).toContainText("Rompimento aos 7 dias");
  await expect(page.getByTestId("cilindro-linha").first()).toContainText("sem ficha");

  // A lista mostra a moldagem, com 0 de 2 cilindros com ficha.
  await irPara(page, LISTA_MOLDAGENS);
  await expect(page.getByTestId("moldagem-data-table")).toContainText("CPC-0001");
  await expect(page.getByTestId("moldagem-data-table")).toContainText("0 de 2");
  expect(await semRolagemLateral(page), "A lista não devia rolar para o lado no computador.").toBe(true);

  // Etiquetas: uma por cilindro, com o código do cilindro, e o QR abre a moldagem no cilindro.
  await irPara(page, `/concreto/${id}`);
  await paginaInterativa(page);
  await page.getByTestId("imprimir-etiquetas").click();
  await expect(page).toHaveURL(new RegExp(`/etiquetas/concreto\\?moldagem=${id}`));
  const etiquetas = page.getByTestId("etiqueta-concreto");
  await expect(etiquetas).toHaveCount(2);
  await expect(etiquetas.nth(0).getByTestId("etiqueta-codigo")).toHaveText("CPC-0001-1");
  await expect(etiquetas.nth(1).getByTestId("etiqueta-codigo")).toHaveText("CPC-0001-2");
  await expect(etiquetas.first().getByTestId("etiqueta-tipo")).toHaveText("Concreto moldado");
  await expect(etiquetas.first().getByTestId("etiqueta-concessionaria")).toHaveText(campo.admin.nome);
  await expect(etiquetas.first().getByTestId("etiqueta-obra")).toHaveText(campo.obra);
  await expect(etiquetas.first().getByTestId("etiqueta-peca")).toHaveText("Laje do bloco B");
  await expect(etiquetas.first().getByTestId("etiqueta-fck")).toHaveText("30 MPa");
  await expect(etiquetas.first().getByTestId("etiqueta-idade")).toHaveText("7 dias");
  await expect(etiquetas.nth(1).getByTestId("etiqueta-idade")).toHaveText("28 dias");
  await expect(etiquetas.nth(1).getByTestId("qr-code")).toHaveAttribute("data-qr-value", new RegExp(`/concreto/${id}#cilindro-2$`));

  // Uma etiqueta só, pelo cilindro.
  const cilindros = await consultarBanco(`select id from concreto_cilindro where moldagem_id = '${id}' order by numero`);
  await irPara(page, `/etiquetas/concreto?moldagem=${id}&cilindro=${cilindros[1]}`);
  await expect(etiquetas).toHaveCount(1);
  await expect(etiquetas.first().getByTestId("etiqueta-codigo")).toHaveText("CPC-0001-2");

  // Ficha nova aberta pelo cilindro 1: nasce com a data da moldagem, a idade e o fck do cilindro, e o cilindro fica ligado.
  await irPara(page, `/concreto/${id}`);
  await paginaInterativa(page);
  const linha1 = page.getByTestId("cilindro-linha").first();
  await clicarAte(
    () => linha1.getByRole("button", { name: "Abrir ficha nova de rompimento" }).click(),
    () => expect(page).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 12_000 }),
  );
  const fichaId = page.url().match(/[0-9a-f-]{36}/)![0];
  await paginaInterativa(page);
  await expect(page.locator("#grade-cell-fck_projeto_mpa"), "Esperava o fck da moldagem na ficha.").toHaveValue(/^30([.,]0+)?$/);
  await expect(page.locator("#grade-cell-idade_dias"), "Esperava a idade do cilindro na ficha.").toHaveValue(/^7([.,]0+)?$/);
  const dataMoldagem = (await consultarBanco(`select data_moldagem::text from concreto_moldagem where id = '${id}'`))[0];
  await expect(page.locator("#grade-cell-data_moldagem"), "Esperava a data da moldagem na ficha.").toHaveValue(
    new RegExp(`^(${dataMoldagem}|${dataMoldagem.split("-").reverse().join("/")})$`),
  );
  expect(
    await consultarBanco(`select ficha_id::text || '|' || ficha_posicao from concreto_cilindro where moldagem_id = '${id}' and numero = 1`),
  ).toEqual([`${fichaId}|cp1`]);

  // A ficha mostra o cilindro ligado, com link para a moldagem.
  const ligados = page.getByTestId("cilindros-ligados");
  await expect(ligados).toContainText("CPC-0001-1");
  await expect(ligados.getByRole("link", { name: "CPC-0001-1" })).toHaveAttribute("href", `/concreto/${id}#cilindro-1`);

  // Na moldagem, o cilindro aparece ligado; o 2º, de outra idade, não aceita essa ficha.
  await irPara(page, `/concreto/${id}`);
  await paginaInterativa(page);
  await expect(page.getByTestId("cilindro-linha").first().locator(`a[href="/fichas/${fichaId}"]`), "O cilindro devia levar à ficha.").toBeVisible();
  await expect(page.getByTestId("cilindro-linha").first()).toContainText("CP 1");
  await expect(page.getByTestId("cilindro-linha").nth(1).getByTestId("cilindro-ficha"), "A ficha de 7 dias não devia ser oferecida ao cilindro de 28 dias.").toHaveCount(0);
  expect(await semRolagemLateral(page), "A moldagem não devia rolar para o lado no computador.").toBe(true);

  // Desligar o cilindro da ficha.
  await clicarAte(
    () => page.getByTestId("cilindro-soltar").click(),
    () => expect(page.getByTestId("cilindro-linha").first()).toContainText("sem ficha", { timeout: 12_000 }),
  );
  expect(await consultarBanco(`select count(*) from concreto_cilindro where moldagem_id = '${id}' and ficha_id is not null`)).toEqual(["0"]);

  // Com a ficha aberta e livre, o cilindro de 7 dias pode ser ligado de novo, na posição que quiser.
  await expect(page.getByTestId("cilindro-linha").first().getByTestId("cilindro-ficha")).toBeVisible();
  await page.getByTestId("cilindro-linha").first().getByTestId("cilindro-posicao").selectOption("cp2");
  await page.getByTestId("cilindro-linha").first().getByRole("button", { name: "Ligar à ficha" }).click();
  await expect(page.getByTestId("cilindro-linha").first()).toContainText("CP 2");

  // Celular: a lista e a moldagem não rolam para o lado.
  await page.setViewportSize({ width: 390, height: 844 });
  await irPara(page, LISTA_MOLDAGENS);
  await expect(page.getByTestId("moldagem-data-table")).toContainText("CPC-0001");
  expect(await semRolagemLateral(page), "A lista não devia rolar para o lado no celular.").toBe(true);
  await irPara(page, `/concreto/${id}`);
  await expect(page.getByTestId("moldagem-codigo")).toBeVisible();
  expect(await semRolagemLateral(page), "A moldagem não devia rolar para o lado no celular.").toBe(true);
});

test("Etiqueta com texto longo: código, datas, idade e fck saem inteiros; só obra e peça cortam com reticências", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0 });
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 800 });

  // Contador no fim da faixa de 4 dígitos e 50 cilindros: o maior código possível, CPC-12345-50.
  const projeto = campo.admin.projeto.replace(/'/g, "''");
  await consultarBanco(
    `insert into concreto_contador (projeto_id, ultimo) select id, 12344 from projeto where nome = '${projeto}'
       on conflict (projeto_id) do update set ultimo = 12344`,
  );
  await irPara(page, LISTA_MOLDAGENS);
  await paginaInterativa(page);
  const peca = "Viga de transição do encontro norte do viaduto sobre a rodovia, trecho entre os eixos 12 e 13, face interna";
  const id = await cadastrarMoldagem(page, {
    peca,
    fck: "100,5",
    nota: "Nota fiscal 000123456789 caminhão betoneira placa ABC1D23",
    idades: Array.from({ length: 50 }, (_, i) => String(i + 1)),
  });

  // Nomes longos da concessionária e da obra.
  const longo = "Concessionária Rodoviária Exemplar de Integração Regional e Desenvolvimento do Sertão Central Sociedade Anônima";
  await consultarBanco(`update tenant set nome = '${longo}' where nome = '${campo.admin.nome.replace(/'/g, "''")}'`);
  await consultarBanco(
    `update obra set nome = 'Obra de recuperação estrutural e duplicação da rodovia, lote 3, trecho norte e acessos' where nome = '${campo.obra.replace(/'/g, "''")}'`,
  );
  const ultimo = (await consultarBanco(`select id from concreto_cilindro where moldagem_id = '${id}' and numero = 50`))[0];
  await irPara(page, `/etiquetas/concreto?moldagem=${id}&cilindro=${ultimo}`);
  const etiqueta = page.getByTestId("etiqueta-concreto");
  await expect(etiqueta.getByTestId("etiqueta-codigo")).toHaveText("CPC-12345-50");
  await expect(etiqueta.getByTestId("etiqueta-peca")).toHaveText(peca);

  const medida = await page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('[data-testid="etiqueta-concreto"]')!;
    const caixa = e.getBoundingClientRect();
    const campo = (id: string) => {
      const n = e.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      const r = n.getBoundingClientRect();
      return {
        id,
        // Texto inteiro: o conteúdo cabe na própria caixa, sem corte.
        inteiro: n.scrollWidth <= n.clientWidth + 1,
        // Caixa inteira dentro da etiqueta.
        dentro: r.left >= caixa.left - 0.5 && r.right <= caixa.right + 0.5 && r.top >= caixa.top - 0.5 && r.bottom <= caixa.bottom + 0.5,
      };
    };
    const qr = e.querySelector<HTMLElement>('[data-testid="qr-code"]')!.getBoundingClientRect();
    const codigo = e.querySelector<HTMLElement>('[data-testid="etiqueta-codigo"]')!.getBoundingClientRect();
    const fim = e.querySelector<HTMLElement>(".etq-pe")!.getBoundingClientRect();
    return {
      campos: ["etiqueta-codigo", "etiqueta-moldagem", "etiqueta-idade", "etiqueta-rompe", "etiqueta-fck"].map(campo),
      cortaveis: ["etiqueta-obra", "etiqueta-peca"].map(campo),
      semCortarEtiqueta: e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1,
      codigoLongeDoQr: codigo.bottom <= qr.top,
      linhasNaEtiqueta: [...e.querySelectorAll(".etq-pe > *")].every((n) => n.getBoundingClientRect().bottom <= caixa.bottom - 1),
      colunaAcimaDasLinhas: [...e.querySelectorAll(".etq-dir > *")].every((n) => n.getBoundingClientRect().bottom <= fim.top + 0.5),
      mm: { largura: caixa.width / (96 / 25.4), altura: caixa.height / (96 / 25.4) },
    };
  });
  for (const c of medida.campos) {
    expect(c.inteiro, `${c.id} devia sair inteiro, sem corte.`).toBe(true);
    expect(c.dentro, `${c.id} devia ficar dentro da etiqueta.`).toBe(true);
  }
  for (const c of medida.cortaveis) expect(c.dentro, `${c.id} devia ficar dentro da etiqueta.`).toBe(true);
  expect(medida.semCortarEtiqueta, "O conteúdo da etiqueta passou do tamanho dela.").toBe(true);
  expect(medida.codigoLongeDoQr, "O código devia ficar acima do QR, sem cobri-lo.").toBe(true);
  expect(medida.linhasNaEtiqueta, "As linhas de baixo devem caber na etiqueta.").toBe(true);
  expect(medida.colunaAcimaDasLinhas, "O texto ao lado do QR não devia encostar nas linhas de baixo.").toBe(true);
  expect(Math.round(medida.mm.largura)).toBe(60);
  expect(Math.round(medida.mm.altura)).toBe(40);
});

test("Corrigir o cadastro com cilindro ligado: histórico, aviso de divergência nas duas telas, e cancelar só sem ficha ligada", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0 });
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 800 });

  await irPara(page, LISTA_MOLDAGENS);
  await paginaInterativa(page);
  const id = await cadastrarMoldagem(page, { peca: "Laje do bloco B", fck: "30", idades: ["7", "28"] });
  await paginaInterativa(page);

  // Abre a ficha de rompimento pelo cilindro 1: ela guarda fck 30 MPa.
  const linha1 = page.getByTestId("cilindro-linha").first();
  await clicarAte(
    () => linha1.getByRole("button", { name: "Abrir ficha nova de rompimento" }).click(),
    () => expect(page).toHaveURL(/\/fichas\/[0-9a-f-]{36}/, { timeout: 12_000 }),
  );
  const fichaId = page.url().match(/[0-9a-f-]{36}/)![0];

  // Corrigir o fck para 35 MPa, com motivo, mesmo com o cilindro ligado. O painel pede o motivo.
  await irPara(page, `/concreto/${id}`);
  await paginaInterativa(page);
  const painel = page.getByRole("dialog");
  await clicarAte(
    () => page.getByRole("button", { name: "Corrigir cadastro" }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await expect(painel.getByTestId("moldagem-fck")).toHaveValue("30");
  await expect(painel.getByTestId("corrigir-idade")).toHaveCount(2);
  await painel.getByTestId("moldagem-fck").fill("35");
  await painel.getByTestId("corrigir-salvar").click();
  await expect(painel.getByText("Informe o motivo da correção.")).toBeVisible();
  await painel.getByTestId("corrigir-motivo").fill("fck digitado errado");
  await painel.getByTestId("corrigir-salvar").click();

  // Lembrete de reimprimir as etiquetas, histórico em frases e aviso de divergência junto do cilindro ligado.
  await expect(page.getByTestId("corrigir-lembrete")).toContainText("Imprima as etiquetas de novo");
  await expect(page.getByTestId("historico-item")).toContainText("fck: de 30 MPa para 35 MPa");
  await expect(page.getByTestId("historico-item")).toContainText("fck digitado errado");
  await expect(page.getByTestId("cilindro-linha").first().getByTestId("aviso-divergencia")).toContainText("Confira e atualize a ficha");
  await expect(page.getByTestId("cilindro-linha").nth(1).getByTestId("aviso-divergencia")).toHaveCount(0);

  // A ficha mostra o mesmo aviso ao lado do cilindro ligado.
  await irPara(page, `/fichas/${fichaId}`);
  await expect(page.getByTestId("cilindros-ligados").getByTestId("aviso-divergencia")).toContainText("fck");

  // Cancelar com cilindro ligado a ficha em andamento: o banco recusa e a tela mostra a frase, dentro do diálogo.
  await irPara(page, `/concreto/${id}`);
  await paginaInterativa(page);
  await page.getByTestId("cancelar-moldagem").click();
  const confirmacao = page.getByRole("dialog");
  await confirmacao.locator("textarea").fill("Cadastrada por engano");
  await confirmacao.getByRole("button", { name: "Cancelar a moldagem" }).click();
  await expect(confirmacao).toContainText("desligue o cilindro da ficha");
  await page.keyboard.press("Escape");

  // Solta o cilindro e cancela: a moldagem fica com o aviso no topo, sem ações, e a etiqueta é recusada.
  await clicarAte(
    () => page.getByTestId("cilindro-soltar").click(),
    () => expect(page.getByTestId("cilindro-linha").first()).toContainText("sem ficha", { timeout: 12_000 }),
  );
  await page.getByTestId("cancelar-moldagem").click();
  await page.getByRole("dialog").locator("textarea").fill("Cadastrada por engano");
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar a moldagem" }).click();
  await expect(page.getByTestId("moldagem-cancelada")).toContainText("Cadastrada por engano");
  await expect(page.getByRole("button", { name: "Corrigir cadastro" })).toHaveCount(0);
  await expect(page.getByTestId("imprimir-etiquetas")).toHaveCount(0);
  await expect(page.getByTestId("cilindro-linha").first().getByRole("button", { name: "Abrir ficha nova de rompimento" })).toHaveCount(0);
  await expect(page.getByTestId("historico-item").first()).toContainText("Moldagem cancelada");
  await irPara(page, `/etiquetas/concreto?moldagem=${id}`);
  await expect(page.getByText("Moldagem cancelada não imprime etiqueta")).toBeVisible();

  // A lista normal esconde a cancelada e oferece "Ver canceladas (1)"; o código não é reaproveitado.
  await irPara(page, LISTA_MOLDAGENS);
  await paginaInterativa(page);
  await expect(page.getByTestId("moldagem-data-table")).toHaveCount(0);
  await clicarAte(
    () => page.getByTestId("ver-canceladas").click(),
    () => expect(page).toHaveURL(/canceladas=1/, { timeout: 12_000 }),
  );
  await expect(page.getByTestId("ver-canceladas")).toHaveCount(0);
  await expect(page.getByTestId("moldagem-data-table")).toContainText("CPC-0001");

  // Celular: a moldagem cancelada não rola para o lado.
  await page.setViewportSize({ width: 360, height: 800 });
  await irPara(page, `/concreto/${id}`);
  await expect(page.getByTestId("moldagem-cancelada")).toBeVisible();
  expect(await semRolagemLateral(page), "A moldagem cancelada não devia rolar para o lado no celular.").toBe(true);
});
