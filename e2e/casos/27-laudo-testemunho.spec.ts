import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Laudo do testemunho (0246): a peça chegou danificada; o laudo espera a decisão do gestor e as camadas. O gestor decide, uma camada
// ganha ensaio com resultado, a outra é marcada para não ensaiar, a profundidade é corrigida sem trocar a letra, e o laudo sai em PDF.
// Dados fictícios: BR-999/BA, Laboratório Exemplo.

/** Nenhuma tela rola para o lado, do celular ao computador. Termina em 1280. */
const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};

test("Da peça danificada ao laudo: decisão, camada sem ensaio, correção de profundidade e PDF", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, gestor: true, operador: true });
  const obra = campo.ids.obra;
  const [lab] = await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, 'Laboratório Exemplo', 'Cidade Exemplo', 'BA' from obra where id = '${obra}' returning id`);
  const [envio] = await consultarBanco(`insert into testemunho_remessa (tenant_id, projeto_id, codigo, data_envio, transportado_por, laboratorio_id)
    select tenant_id, projeto_id, 'G-0001', current_date - 1, 'Fulano de Tal', '${lab}' from obra where id = '${obra}' returning id`);
  const [id] = await consultarBanco(`insert into sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom, rodovia, km, pav_sentido, pav_faixa)
    select tenant_id, projeto_id, 'x', 'testemunho', 0.2, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326), 'BR-999/BA', 410.05, 'crescente', 'faixa_1' from obra where id = '${obra}' returning id`);
  await consultarBanco(`insert into sondagem_camada (tenant_id, projeto_id, sondagem_id, prof_de_m, prof_ate_m, descricao)
    select tenant_id, projeto_id, id, d, d + 0.1, 'Camada' from sondagem, (values (0.0), (0.1)) v(d) where id = '${id}'`);
  await consultarBanco(`insert into sondagem_anexo (tenant_id, projeto_id, sondagem_id, tipo, storage_key, nome_arquivo, mime, tamanho_bytes)
    select tenant_id, projeto_id, id, 'foto_pista_testemunho', 'e2e/' || id, 'pista.jpg', 'image/jpeg', 10 from sondagem where id = '${id}'`);
  await consultarBanco(`insert into testemunho_dado (tenant_id, projeto_id, sondagem_id) select tenant_id, projeto_id, id from sondagem where id = '${id}'`);
  await consultarBanco(`update testemunho_dado set extraido_em = now() - interval '3 days' where sondagem_id = '${id}'`);
  await consultarBanco(`insert into testemunho_remessa_item (tenant_id, projeto_id, remessa_id, sondagem_id, sufixo, caixa)
    select tenant_id, projeto_id, '${envio}', sondagem_id, sufixo, 'Caixa 1' from sondagem_camada where sondagem_id = '${id}'`);
  // A conferência em si é o caso 26. Aqui o registro da peça danificada entra direto.
  await consultarBanco(`insert into testemunho_recebimento (tenant_id, projeto_id, remessa_id, sondagem_id, codigo, situacao, por_qr, observacao, foto_key, registrado_por)
    select s.tenant_id, s.projeto_id, '${envio}', s.id, s.codigo, 'trincada', false, 'Trinca na base', 'e2e/peca.jpg', u.id
      from sondagem s, app_user u where s.id = '${id}' and u.email = '${campo.admin.adminEmail}'`);

  const { page: g } = await entrar(browser, campo.gestor!.email);
  await g.setViewportSize({ width: 1280, height: 860 });
  await irPara(g, "/obras");
  await paginaInterativa(g);
  await clicarAte(
    () => g.getByLabel(`Entrar na obra ${campo.obra}`).first().click(),
    () => expect(g).not.toHaveURL(/\/obras/, { timeout: 15_000 }),
  );

  // Antes: a página diz o que falta, e o endereço do laudo recusa com a mesma lista.
  const ficha = `/sondagens/${id}`;
  const laudo = g.getByRole("region", { name: "Laudo do testemunho" });
  const historico = g.getByRole("region", { name: "Histórico do testemunho" });
  await irPara(g, ficha);
  await expect(laudo.getByRole("listitem")).toHaveCount(3);
  await expect(laudo).toContainText("A peça chegou danificada. O gestor precisa decidir no envio G-0001.");
  await expect(laudo.getByRole("link", { name: "Baixar laudo (PDF)" })).toHaveCount(0);
  const recusa = await g.request.get(`/api${ficha}/laudo`);
  expect(recusa.status(), "Faltando decisão e ensaios, o laudo não sai nem pelo endereço.").toBe(409);
  expect(((await recusa.json()) as { faltas: string[] }).faltas).toHaveLength(3);
  await cabeNaTela(g, "Testemunho com faltas");

  // O gestor decide no envio; sem motivo não confirma.
  await irPara(g, `/sondagens/testemunho/envios/${envio}`);
  await paginaInterativa(g);
  await g.getByRole("button", { name: "Decidir sobre CPA-0001" }).click();
  const decisao = g.getByRole("dialog", { name: "Decidir sobre CPA-0001" });
  await decisao.getByLabel("Ensaiar assim mesmo").check();
  await cabeNaTela(g, "Decisão sobre a peça");
  await decisao.getByLabel("Motivo da decisão").fill("A trinca não alcança o topo");
  await decisao.getByRole("button", { name: "Confirmar decisão" }).click();
  await expect(g.getByText("Decisão do gestor: Ensaiar assim mesmo")).toBeVisible();

  // A camada A ganha um ensaio com resultado; a B é marcada para não ensaiar pelo operador, que não decide sobre a peça.
  await consultarBanco(`insert into ensaio (tenant_id, obra_id, familia, etapa, ref_tipo, ref_id, tipo, resultado, parecer)
    select o.tenant_id, o.id, 'misturas_asfalticas', 'laboratorio', 'sondagem_camada', c.id, 'Resistência à tração', '{"valor": 0.9, "unidade": "MPa"}', 'aprovado'
      from obra o, sondagem_camada c where o.id = '${obra}' and c.sondagem_id = '${id}' and c.sufixo = 'A'`);
  const { page: o } = await entrar(browser, campo.operador!.email);
  await o.setViewportSize({ width: 1280, height: 860 });
  await irPara(o, `/sondagens/testemunho/envios/${envio}`);
  await expect(o.getByText("Decisão do gestor: Ensaiar assim mesmo")).toBeVisible();
  await expect(o.getByRole("button", { name: /^Decidir sobre/ })).toHaveCount(0);
  await irPara(o, ficha);
  await paginaInterativa(o);
  await expect(o.getByRole("button", { name: "Não ensaiar a camada A" }), "Camada com ensaio concluído não se marca.").toHaveCount(0);
  await o.getByRole("button", { name: "Não ensaiar a camada B" }).click();
  const marca = o.getByRole("dialog", { name: "Não ensaiar a camada B" });
  await marca.getByLabel("Motivo de não ensaiar").fill("Material solto");
  await marca.getByRole("button", { name: "Confirmar" }).click();
  await expect(o.getByRole("button", { name: "Voltar a ensaiar a camada B" })).toBeVisible();

  // Corrigir a profundidade: a letra fica e o histórico guarda antes e depois.
  const painel = o.getByRole("dialog");
  await clicarAte(
    () => o.getByRole("button", { name: "Editar", exact: true }).click(),
    () => expect(painel).toBeVisible({ timeout: 12_000 }),
  );
  await painel.getByRole("tab", { name: "Camadas" }).click();
  await painel.getByLabel("Camada 1: até (m)").fill("0,12");
  await painel.getByLabel("Camada 2: de (m)").fill("0,12");
  await painel.getByRole("button", { name: "Salvar alterações" }).click();
  await expect
    .poll(() => consultarBanco(`select sufixo, prof_de_m, prof_ate_m from sondagem_camada where sondagem_id = '${id}' order by prof_de_m`))
    .toEqual(["A|0.00|0.12", "B|0.12|0.20"]);

  // O gestor vê o histórico inteiro e baixa o laudo.
  await irPara(g, ficha);
  await expect(historico).toContainText("Profundidade da camada A corrigida");
  await expect(historico).toContainText("De 0,00 a 0,10 m para 0,00 a 0,12 m. A letra continua a mesma.");
  await expect(historico).toContainText("Camada B não será ensaiada");
  await expect(historico).toContainText("Motivo: A trinca não alcança o topo");
  await expect(historico).toContainText("Enviado ao laboratório no envio G-0001");
  await expect(historico).toContainText("Extraído");
  await cabeNaTela(g, "Testemunho com laudo");
  await paginaInterativa(g);
  const baixado = g.waitForEvent("download");
  await laudo.getByRole("link", { name: "Baixar laudo (PDF)" }).click();
  expect((await baixado).suggestedFilename()).toBe("laudo-CPA-0001.pdf");
  const pdf = await g.request.get(`/api${ficha}/laudo`);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});
