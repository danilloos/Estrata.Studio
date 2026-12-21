import { expect, test } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { entrarNaPagina, irPara, novoContexto, paginaInterativa } from "../lib/sessao";
import { convidarEAtivar, entrarNaObra } from "../lib/usuarios";

// Tela "Perfil da rodovia": o administrador abre pelo menu lateral, cola pontos da planilha, justifica e grava; uma linha errada
// recusa o lote inteiro com o motivo; o leitor abre a tela e não vê nenhum controle de edição. Dados fictícios: BR-999, trecho
// SNV 999BBA0010 (km 20,000 a 20,400). O eixo e o trecho nascem direto no banco da pilha (a tela de geração de eixos precisa de
// marcos da malha, que não são o assunto deste caso), junto com três marcos com km e trecho SNV. A tela é larga (1280) para o
// menu lateral ficar fixo.

const POR_QUE = /Por que esta alteração/;

test("O administrador cola 3 pontos, justifica e vê as rampas; lote com linha errada é recusado; o leitor só olha", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const projeto = campo.admin.projeto.replace(/'/g, "''");
  const eixo = (
    await consultarBanco(
      `insert into eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo)
       select p.tenant_id, p.id, 'BR999BA-PS', 'BR-999', 'BA', 'PS' from projeto p where p.nome = '${projeto}' returning id`,
    )
  )[0];
  await consultarBanco(
    `insert into eixo_snv (tenant_id, projeto_id, eixo_id, ordem, trecho_snv, km_snv_ini, km_snv_fim, km_conc_ini, km_conc_fim, geom)
     select e.tenant_id, e.projeto_id, e.id, 1, '999BBA0010', 20, 20.4, 20, 20.4,
            ST_GeomFromText('LINESTRING M (-38 -12 20, -38 -11.9 20.4)', 4326)
       from eixo e where e.id = '${eixo}'`,
  );
  // A tela filtra pelo km do marco: sem marco com km e trecho SNV ela não abre o perfil.
  await consultarBanco(
    `insert into malha_marco (tenant_id, projeto_id, rodovia, uf, km, geom, atributos)
     select e.tenant_id, e.projeto_id, e.rodovia, e.uf, m.km, ST_SetSRID(ST_MakePoint(-38, m.lat), 4326),
            jsonb_build_object('km_snv', m.km, 'trecho_snv', '999BBA0010')
       from eixo e, (values (20.0, -12.0), (20.2, -11.95), (20.4, -11.9)) as m(km, lat) where e.id = '${eixo}'`,
  );

  const admin = campo.admin.page;
  await admin.setViewportSize({ width: 1280, height: 800 });
  await irPara(admin, "/home");
  await paginaInterativa(admin);
  // O grupo "Acervo" do menu abre fechado quando a tela atual é de outro grupo: abre antes de procurar o item.
  const acervo = admin.locator('[data-nav-group-toggle="acervo"]');
  if ((await acervo.getAttribute("aria-expanded")) !== "true") await acervo.click();
  await admin.getByRole("link", { name: "Perfil da rodovia" }).first().click();
  await expect(admin.getByRole("heading", { name: "Perfil da rodovia" }), "Esperava abrir a tela pelo item do menu.").toBeVisible();
  await expect(admin).toHaveURL(/\/cadastro\/perfil/);
  await paginaInterativa(admin);
  await expect(admin.getByText("999BBA0010").first(), "Esperava o trecho SNV do intervalo como informação.").toBeVisible();

  // Lote com uma linha errada: a conferência diz o motivo, pede para corrigir e o botão não grava.
  await admin.getByRole("button", { name: "Colar da planilha" }).click();
  let painel = admin.getByRole("dialog");
  await painel.getByLabel(/Linhas copiadas da planilha/).fill("20,0\t100\n21,0\t101\n20,4\t101,5");
  await expect(painel.getByText("km fora do trecho (20,000 a 20,400)"), "Esperava o motivo da linha errada.").toBeVisible();
  await expect(painel.getByTestId("colagem-resumo")).toHaveText("Corrija 1 linha antes de gravar.");
  await expect(painel.getByRole("button", { name: "Gravar" })).toBeDisabled();
  expect(await consultarBanco(`select count(*) from eixo_greide_piv where eixo_id = '${eixo}'`), "Nada devia ter sido gravado.").toEqual(["0"]);

  // Lote certo: 3 pontos, uma justificativa.
  await painel.getByLabel(/Linhas copiadas da planilha/).fill("km\tcota\tcurva\n20,0\t100\t0\n20,2\t101\t0\n20,4\t101,5\t0");
  await expect(painel.getByTestId("colagem-resumo")).toHaveText("3 linhas lidas, nenhuma com problema.");
  await painel.getByLabel(POR_QUE).fill("Carga do projeto executivo de teste");
  await painel.getByRole("button", { name: "Gravar" }).click();
  await expect(admin.getByText("Gravado: 3 incluídos, 0 alterados, 0 sem mudança."), "Esperava a confirmação da gravação.").toBeVisible();

  const tabela = admin.getByRole("table", { name: /Pontos do projeto a executar/ });
  await expect(tabela.getByRole("row")).toHaveCount(4);
  await expect(tabela.getByRole("row").nth(2), "O ponto do meio devia ter as rampas calculadas pelo banco.").toContainText("0,5");
  await expect(tabela.getByRole("row").nth(2)).toContainText("0,25");

  // Leitor: abre a mesma tela e não vê edição.
  const leitor = await convidarEAtivar(browser, admin, { rotulo: "leit", papel: "Visualizador" });
  const ctx = await novoContexto(browser, { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await entrarNaPagina(page, leitor.email);
  await entrarNaObra(page, campo.obra);
  await irPara(page, "/cadastro/perfil");
  await paginaInterativa(page);
  await expect(page.getByRole("table", { name: /Pontos do projeto a executar/ }), "O leitor devia ver os pontos.").toBeVisible();
  await expect(page.getByRole("button", { name: "Colar da planilha" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Incluir ou alterar ponto" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Remover ponto/ })).toHaveCount(0);
  await ctx.close();
});
