import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, semearCampo } from "../lib/semente";
import { irPara, paginaInterativa } from "../lib/sessao";

// Catálogo das cinco etiquetas de 60 × 40 mm, etiqueta de equipamento e de amostra de jazida (DECISÃO-515): o nome da concessionária
// sai em todas, nada passa da área impressa e o QR da amostra de jazida abre a jazida. Dados fictícios.

const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};
/** Cada etiqueta da página tem 60 × 40 mm, nada passa dela e leva o nome da concessionária. */
const conferirEtiquetas = async (page: Page, total: number, concessionaria: string) => {
  const etiquetas = page.locator(".etq");
  await expect(etiquetas).toHaveCount(total);
  for (const e of await etiquetas.all()) {
    await expect(e.getByTestId("etiqueta-concessionaria")).toHaveText(concessionaria);
    const m = await e.evaluate((n) => ({ l: (n.getBoundingClientRect().width * 25.4) / 96, a: (n.getBoundingClientRect().height * 25.4) / 96, sobra: n.scrollHeight - n.clientHeight }));
    expect(m.l).toBeCloseTo(60, 0);
    expect(m.a).toBeCloseTo(40, 0);
    expect(m.sobra).toBeLessThanOrEqual(0);
  }
};

test("Catálogo, etiqueta de teste, folha A4, equipamento e amostra de jazida", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true });
  const obra = campo.ids.obra;
  const concessionaria = campo.admin.nome;
  const { page: g } = await entrarNoCelular(browser, campo.gestor!, campo, "/etiquetas", { largura: 1280 });

  await expect(g.getByRole("heading", { name: "Etiquetas", exact: true })).toBeVisible();
  await conferirEtiquetas(g, 5, concessionaria);
  await cabeNaTela(g, "Catálogo de etiquetas");

  await g.getByTestId("modelo-equipamento").getByRole("link", { name: "Imprimir etiqueta de teste" }).click();
  await expect(g).toHaveURL(/\/etiquetas\/teste\?modelo=equipamento/);
  await conferirEtiquetas(g, 1, concessionaria);
  await expect(g.getByTestId("etiqueta-codigo")).toHaveText("EQ-TESTE");

  await irPara(g, "/etiquetas/catalogo");
  await expect(g.getByRole("button", { name: "Imprimir catálogo" })).toBeVisible();
  await conferirEtiquetas(g, 5, concessionaria);
  await cabeNaTela(g, "Catálogo em A4");
  const folha = await g.pdf({ path: "test-results/catalogo-a4.pdf", preferCSSPageSize: true });
  expect(folha.toString("latin1").match(/\/Type\s*\/Page\b/g), "O catálogo impresso ocupa uma folha A4.").toHaveLength(1);

  // Equipamento: a validade da calibração sai impressa (DECISÃO-515).
  const [equipamento] = await consultarBanco(`insert into equipamento (tenant_id, descricao, numero_certificado, data_calibracao, data_validade) select tenant_id, 'Prensa de ensaio fictícia', 'CERT-0001', '2026-03-10', '2027-03-10' from obra where id = '${obra}' returning id`);
  await irPara(g, `/equipamentos/${equipamento}`);
  await paginaInterativa(g);
  await g.getByTestId("equipamento-btn-etiqueta").click();
  await expect(g.getByTestId("etiqueta-validade")).toHaveText("10/03/2027");
  await conferirEtiquetas(g, 1, concessionaria);

  // Amostra de jazida: o QR aponta para /amostras/<id>, que leva à jazida.
  const [amostra] = await consultarBanco(`
    with t as (select tenant_id from obra where id = '${obra}'),
    j as (insert into jazida (tenant_id, codigo, nome_curto, tipo) select tenant_id, 'JZ-E2E', 'Jazida Exemplo', 'jazida' from t returning id, tenant_id),
    p as (insert into ponto_coleta (tenant_id, jazida_id, codigo, data_coleta, latitude, longitude, geom, papel_malha, etapa) select tenant_id, id, 'PC-01', '2026-12-30', -12.5, -40.5, st_setsrid(st_makepoint(-40.5, -12.5), 4326), 'centro', 'etapa_2' from j returning id, tenant_id),
    c as (insert into ponto_coleta_camada (tenant_id, ponto_coleta_id, ordem) select tenant_id, id, 1 from p returning id, tenant_id)
    insert into amostra (tenant_id, ponto_coleta_camada_id, codigo, finalidade, massa_kg, numero_lacre, data_coleta) select tenant_id, id, '', 'contraprova', 65, 'L-0042', '2026-12-30' from c returning id`);
  await irPara(g, `/etiquetas/jazida?amostra=${amostra}`);
  await expect(g.getByTestId("etiqueta-lacre")).toHaveText("L-0042");
  await expect(g.getByTestId("etiqueta-jazida")).toHaveText("Jazida Exemplo");
  await conferirEtiquetas(g, 1, concessionaria);
  await g.goto(`/amostras/${amostra}`);
  await expect(g).toHaveURL(/\/jazidas\/[0-9a-f-]{36}/, { timeout: 45_000 });
});
