import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Estrutura do pavimento no perfil da rodovia: janelas e testemunho do intervalo viram colunas; estrutura igual dá transição estimada,
// diferente dá mudança com o motivo. Depois o administrador troca, no formulário, o material antigo escrito à mão pelo da lista.
// Dados fictícios: BR-999/BA, km 20,000 a 20,400.

const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};

test("Janelas e testemunho aparecem sob o perfil, com transição, mudança de estrutura e detalhe da coluna", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const obra = campo.ids.obra;
  const [eixo] = await consultarBanco(`insert into eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo)
    select tenant_id, projeto_id, 'BR999BA-PS', 'BR-999/BA', 'BA', 'PS' from obra where id = '${obra}' returning id`);
  await consultarBanco(`insert into eixo_snv (tenant_id, projeto_id, eixo_id, ordem, trecho_snv, km_snv_ini, km_snv_fim, km_conc_ini, km_conc_fim, geom)
    select tenant_id, projeto_id, id, 1, '999BBA0010', 20, 20.4, 20, 20.4, ST_GeomFromText('LINESTRING M (-38 -12 20, -38 -11.9964 20.4)', 4326) from eixo where id = '${eixo}'`);
  await consultarBanco(`insert into malha_marco (tenant_id, projeto_id, rodovia, uf, km, geom, atributos)
    select e.tenant_id, e.projeto_id, e.rodovia, e.uf, m.km, ST_SetSRID(ST_MakePoint(-38, -12 + (m.km - 20) * 0.009), 4326), jsonb_build_object('km_snv', m.km, 'trecho_snv', '999BBA0010')
      from eixo e, generate_series(20.0, 20.4, 0.02) as m(km) where e.id = '${eixo}'`);

  /** Furo com camadas: [função, código do material, texto, espessura em m]. */
  const furo = async (tipo: "pavimento" | "testemunho", km: number, camadas: [string, string | null, string | null, number][], rodovia = "BR-999/BA") => {
    const fundo = camadas.reduce((t, c) => t + c[3], 0).toFixed(3);
    const [id] = await consultarBanco(`insert into sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom, coord_origem, km_origem, rodovia, km, lado, pav_pista, pav_tipo_pista, pav_sentido, pav_faixa)
      select tenant_id, projeto_id, 'PV-${Math.round(km * 1000)}', '${tipo}', ${fundo}, ST_SetSRID(ST_MakePoint(-38, ${(-12 + (km - 20) * 0.009).toFixed(6)}), 4326), 'latlng', 'informado', '${rodovia}', ${km}, 'LD', 'principal', 'dupla', 'crescente', 'faixa_1' from obra where id = '${obra}' returning id`);
    let de = 0;
    for (const [funcao, cod, texto, esp] of camadas) {
      await consultarBanco(`insert into sondagem_camada (tenant_id, projeto_id, sondagem_id, prof_de_m, prof_ate_m, descricao, funcao_pavimento, material_pavimento_cod, material_pavimento)
        select tenant_id, projeto_id, id, ${de.toFixed(3)}, ${(de + esp).toFixed(3)}, 'Camada', '${funcao}', ${cod ? `'${cod}'` : "null"}, ${texto ? `'${texto}'` : "null"} from sondagem where id = '${id}'`);
      de += esp;
    }
    const [codigo] = await consultarBanco(`select codigo from sondagem where id = '${id}'`);
    return { id, codigo };
  };
  const a = await furo("pavimento", 20.05, [["revestimento", "concreto_asfaltico", null, 0.05], ["base", "brita_graduada", null, 0.15], ["subleito", null, null, 0.3]]);
  const b = await furo("pavimento", 20.18, [["revestimento", "concreto_asfaltico", null, 0.1], ["base", "brita_graduada", null, 0.2], ["subleito", null, null, 0.3]]);
  const c = await furo("pavimento", 20.33, [["revestimento", "concreto_asfaltico", null, 0.05], ["base", null, "Solo brita", 0.2], ["subleito", null, null, 0.3]]);
  const t = await furo("testemunho", 20.18, [["revestimento", "concreto_asfaltico", null, 0.12]]);
  const semUf = await furo("pavimento", 20.1, [["revestimento", "concreto_asfaltico", null, 0.05]], "BR-999");

  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 860 });
  await irPara(page, "/cadastro/perfil");
  await paginaInterativa(page);
  const faixa = page.getByTestId("faixa-estrutura");
  await expect(faixa.getByRole("heading", { name: "Estrutura do pavimento" })).toBeVisible();
  await expect(faixa.getByText("Entre janelas, a estrutura é estimada por transição gradual. Não é medida.")).toBeVisible();
  await expect(faixa.getByRole("button", { name: /, km / })).toHaveCount(3);
  await expect(faixa.getByTestId("mudanca-estrutura")).toHaveCount(1);
  await expect(faixa.getByText(new RegExp(`a rodovia está sem o estado.*${semUf.codigo}`))).toBeVisible();
  await expect(faixa.getByRole("note"), "Janela de 10 cm e testemunho de 12 cm: a diferença é dita.").toContainText("a janela mede 10 cm e o testemunho mede 12 cm");
  await cabeNaTela(page, "Perfil com a estrutura");

  // A coluna abre pelo teclado e leva ao furo.
  const coluna = faixa.getByRole("button", { name: new RegExp(`^${b.codigo}, km 20,180, janela e testemunho, 32 cm`) });
  await coluna.focus();
  await page.keyboard.press("Enter");
  const detalhe = faixa.getByTestId("detalhe-estrutura");
  await expect(detalhe.getByRole("row", { name: "Revestimento Concreto asfáltico 12 Testemunho" })).toBeVisible();
  await expect(detalhe.getByRole("link", { name: t.codigo })).toHaveAttribute("href", `/sondagens/${t.id}`);
  await page.screenshot({ path: "resultado/olhar/estrutura-1280.png", fullPage: true });
  await page.setViewportSize({ width: 375, height: 860 });
  await page.screenshot({ path: "resultado/olhar/estrutura-375.png", fullPage: true });
  await page.setViewportSize({ width: 1280, height: 860 });

  // Material antigo, escrito à mão: aparece no formulário até alguém escolher na lista.
  await irPara(page, `/sondagens/${c.id}`);
  await paginaInterativa(page);
  const painel = page.getByRole("dialog");
  await clicarAte(
    () => page.getByRole("button", { name: "Editar", exact: true }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.getByRole("tab", { name: "Camadas" }).click();
  const material = painel.getByLabel("Camada 2: material");
  await expect(material.getByRole("option", { name: "Solo brita (fora da lista)" })).toBeAttached();
  await page.screenshot({ path: "resultado/olhar/estrutura-form.png" });
  await material.selectOption({ label: "Brita graduada" });
  await painel.getByRole("button", { name: "Salvar alterações" }).click();
  await expect
    .poll(() => consultarBanco(`select material_pavimento_cod from sondagem_camada where sondagem_id = '${c.id}' and funcao_pavimento = 'base'`))
    .toEqual(["brita_graduada"]);
  expect(await consultarBanco(`select pav_pista, pav_sentido, pav_faixa from sondagem where id = '${c.id}'`), "Editar não apaga o local da janela.").toEqual(["principal|crescente|faixa_1"]);

  // Agora as três janelas têm a mesma estrutura: só transições.
  await irPara(page, "/cadastro/perfil");
  await paginaInterativa(page);
  await expect(faixa.getByRole("button", { name: new RegExp(`^${a.codigo}, km 20,050`) })).toBeVisible();
  await expect(faixa.getByTestId("mudanca-estrutura")).toHaveCount(0);
  await expect(faixa.getByTestId("transicao")).toHaveCount(2);
});
