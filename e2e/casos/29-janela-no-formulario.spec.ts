import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, fotoPequena, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Janela de pavimento no formulário da sondagem: tamanho, defeitos, estado das camadas e corte em caixa. A ficha diz tudo o que falta
// para conferir; com o boletim, a foto e os campos preenchidos, a janela é conferida e, ao editar, nada do que foi gravado se perde.
// Dados fictícios: BR-999/BA, km 20,000 a 20,400.

const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

test("Janela cadastrada com tamanho, defeitos e estados é conferida e abre de novo com tudo o que foi gravado", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const obra = campo.ids.obra;
  const [eixo] = await consultarBanco(`insert into eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo)
    select tenant_id, projeto_id, 'BR999BA-PS', 'BR-999/BA', 'BA', 'PS' from obra where id = '${obra}' returning id`);
  await consultarBanco(`insert into eixo_snv (tenant_id, projeto_id, eixo_id, ordem, trecho_snv, km_snv_ini, km_snv_fim, km_conc_ini, km_conc_fim, geom)
    select tenant_id, projeto_id, id, 1, '999BBA0010', 20, 20.4, 20, 20.4, ST_GeomFromText('LINESTRING M (-38 -12 20, -38 -11.9964 20.4)', 4326) from eixo where id = '${eixo}'`);
  await consultarBanco(`insert into malha_marco (tenant_id, projeto_id, rodovia, uf, km, geom, atributos)
    select e.tenant_id, e.projeto_id, e.rodovia, e.uf, m.km, ST_SetSRID(ST_MakePoint(-38, -12 + (m.km - 20) * 0.009), 4326), jsonb_build_object('km_snv', m.km, 'trecho_snv', '999BBA0010')
      from eixo e, generate_series(20.0, 20.4, 0.02) as m(km) where e.id = '${eixo}'`);

  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 860 });
  await irPara(page, "/sondagens");
  await paginaInterativa(page);
  const painel = page.getByRole("dialog");
  const aba = (nome: string) => painel.getByRole("tab", { name: nome, exact: true }).click();
  const camada = async (n: number, ate: string, descricao: string, funcao: string, material?: string) => {
    await painel.getByRole("button", { name: "+ camada" }).click();
    await painel.getByLabel(`Camada ${n}: até (m)`).fill(ate);
    await painel.getByLabel(`Camada ${n}: descrição`).fill(descricao);
    await painel.getByLabel(`Camada ${n}: função no pavimento`).selectOption({ label: funcao });
    if (material) await painel.getByLabel(`Camada ${n}: material`).selectOption({ label: material });
  };
  const estados = (n: number) => painel.getByRole("group", { name: `Camada ${n}: estado` });

  await clicarAte(
    () => page.getByRole("button", { name: "+ Nova sondagem" }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.locator("#sond-tipo").selectOption("pavimento");
  await painel.locator("#sond-codigo").fill("JP-01");
  await painel.locator("#sond-prof-final").fill("0,50");
  await painel.locator("#sond-rodovia").fill("BR-999/BA");
  await painel.locator("#sond-km").fill("20,180");
  await aba("Camadas");
  await camada(1, "0,05", "Capa", "Revestimento", "Concreto asfáltico");
  await camada(2, "0,20", "Brita", "Base", "Brita graduada");
  await camada(3, "0,50", "Argila", "Subleito");

  // Os estados mudam com o material, e "sem alteração visível" fica sozinho.
  await expect(estados(1).getByLabel("Descolada da camada inferior")).toBeVisible();
  await expect(estados(2).getByLabel("Descolada da camada inferior")).toHaveCount(0);
  await estados(1).getByLabel("Sem alteração visível").check();
  await estados(1).getByLabel("Trincada em toda a espessura").check();
  await expect(estados(1).getByLabel("Sem alteração visível")).not.toBeChecked();
  await estados(2).getByLabel("Contaminada por finos", { exact: true }).check();
  await estados(2).getByLabel("Contaminada por finos: visual, a confirmar").check();
  // Todas as opções de estado cabem na largura do painel, mesmo com a tabela mais larga que ele.
  const [marca, caixa] = [await estados(1).getByText("Descolada da camada inferior").boundingBox(), await painel.boundingBox()];
  expect(marca!.x + marca!.width, "Opção de estado cortada à direita.").toBeLessThan(caixa!.x + caixa!.width);
  await page.screenshot({ path: "resultado/olhar/janela-camadas-1280.png" });

  // Rascunho incompleto: salva sem tamanho nem defeitos, com o corte tracejado.
  await aba("Janela");
  await expect(painel.getByRole("img", { name: /Espessura total: 20 cm/ })).toBeVisible();
  await cabeNaTela(page, "Aba Janela");
  await painel.getByRole("button", { name: "Salvar sondagem" }).click();
  await expect(painel.getByRole("status")).toContainText("JP-01");
  await painel.getByRole("link", { name: "Abrir a sondagem" }).click();
  await expect(page).toHaveURL(/\/sondagens\/[0-9a-f-]{36}/);
  const id = page.url().match(/[0-9a-f-]{36}/)![0];
  await paginaInterativa(page);

  // A ficha bloqueia o botão e lista tudo o que falta de uma vez.
  const conferir = page.getByRole("button", { name: "Marcar como conferida" });
  const faltas = page.getByText("Ainda não dá para conferir:").locator("..");
  await expect(conferir).toBeDisabled();
  await expect(faltas.getByRole("listitem")).toHaveCount(9);
  await page.screenshot({ path: "resultado/olhar/janela-faltas-1280.png", fullPage: true });

  const anexar = async (arquivo: { name: string; mimeType: string; buffer: Buffer }, tipo: string) => {
    const f = page.getByRole("form", { name: "Anexar arquivo" });
    await f.locator("input[type=file]").setInputFiles(arquivo);
    await f.getByRole("combobox").selectOption({ label: tipo });
    await f.getByRole("button", { name: "Anexar", exact: true }).click();
    await expect(page.getByRole("link", { name: arquivo.name }).first()).toBeVisible();
  };
  await anexar({ name: "boletim.pdf", mimeType: "application/pdf", buffer: PDF }, "Boletim (PDF)");
  await anexar(await fotoPequena(page, "janela.jpg"), "Foto");
  await expect(faltas.getByRole("listitem")).toHaveCount(7);

  const editar = () =>
    clicarAte(
      () => page.getByRole("button", { name: "Editar", exact: true }).click(),
      () => expect(painel).toBeVisible({ timeout: 12_000 }),
    );
  await editar();
  await painel.locator("#sond-pav-pista").selectOption("principal");
  await painel.locator("#sond-pav-tipo-pista").selectOption("dupla");
  await painel.locator("#sond-pav-faixa").selectOption("faixa_1");
  await painel.locator("#sond-pav-sentido").selectOption("crescente");
  await aba("Janela");
  await painel.getByLabel("Comprimento (cm)").fill("60");
  await painel.getByLabel("Largura (cm)").fill("50");
  await painel.getByLabel("Sem defeito").check();
  await painel.getByLabel(/^J Trincas interligadas tipo jacaré/).check();
  await painel.getByLabel(/^P Panelas/).check();
  await expect(painel.getByLabel("Sem defeito")).not.toBeChecked();
  await page.screenshot({ path: "resultado/olhar/janela-aba-1280.png" });
  await painel.getByRole("img", { name: /Espessura total/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "resultado/olhar/janela-corte-1280.png" });
  await page.setViewportSize({ width: 375, height: 860 });
  await page.screenshot({ path: "resultado/olhar/janela-corte-375.png" });
  await page.setViewportSize({ width: 1280, height: 860 });
  await painel.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(painel.getByRole("status")).toContainText("salvas");
  const gravado = () =>
    consultarBanco(`select janela_comprimento_cm::float, janela_largura_cm::float, array_to_string(janela_defeitos, ','), pav_faixa, status from sondagem where id = '${id}'`);
  expect(await gravado()).toEqual(["60|50|J,P|faixa_1|rascunho"]);

  await page.reload();
  await paginaInterativa(page);
  await expect(page.getByRole("heading", { name: "Janela de pavimento", exact: true })).toBeVisible();
  await expect(page.getByText("Panelas ou buracos", { exact: false }).first()).toBeVisible();
  await expect(faltas).toHaveCount(0);
  await cabeNaTela(page, "Ficha da janela");
  await page.screenshot({ path: "resultado/olhar/janela-ficha-1280.png", fullPage: true });
  await page.setViewportSize({ width: 375, height: 860 });
  await page.screenshot({ path: "resultado/olhar/janela-ficha-375.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 860 });
  await conferir.click();
  await expect(page.getByTestId("sondagem-status")).toHaveText("Conferida");
  await expect.poll(gravado).toEqual(["60|50|J,P|faixa_1|conferida"]);

  // Reabrir e salvar sem mexer na janela não apaga nada (e devolve a rascunho, como em qualquer furo).
  await page.reload();
  await paginaInterativa(page);
  await editar();
  await aba("Camadas");
  await expect(estados(1).getByLabel("Trincada em toda a espessura")).toBeChecked();
  await expect(estados(2).getByLabel("Contaminada por finos: visual, a confirmar")).toBeChecked();
  await painel.getByLabel("Camada 3: descrição").fill("Argila arenosa");
  await painel.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(painel.getByRole("status")).toContainText("salvas");
  expect(await gravado()).toEqual(["60|50|J,P|faixa_1|rascunho"]);
  expect(
    await consultarBanco(`select array_to_string(estados_pavimento, ','), array_to_string(estados_visuais, ',') from sondagem_camada where sondagem_id = '${id}' order by prof_de_m`),
  ).toEqual(["trincada_toda_espessura|", "contaminada_por_finos|contaminada_por_finos", "|"]);
});
