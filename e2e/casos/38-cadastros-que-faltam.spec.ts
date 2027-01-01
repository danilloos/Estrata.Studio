import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Cadastros que faltam (0260): cada pessoa vê, na página inicial e na tela onde o trabalho para, só o que trava o trabalho dela,
// com o atalho se puder resolver ou o nome de quem resolve. Dados fictícios.

const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};
const faltas = (page: Page) => page.locator("[data-cadastro]").evaluateAll((l) => l.map((e) => e.getAttribute("data-cadastro")));
const abrir = async (page: Page, rota: string) => {
  await irPara(page, rota);
  await paginaInterativa(page);
};

test("Cada pessoa vê o cadastro que trava o trabalho dela e como resolver", async ({ browser }) => {
  test.setTimeout(480_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, operador: true, laboratorio: true, fiscal: true });
  const { obra, usina, tenant, lote_a: lote } = campo.ids;
  // A semente entrega a obra pronta: aqui cada cadastro deixa de valer, sem apagar nada.
  await consultarBanco(`begin; set local session_replication_role = replica;
    update trecho set excluido_em = now() where obra_id = '${obra}';
    update etapa_obra set ativo = false where obra_id = '${obra}';
    update projeto_dosagem set ativo = false where tenant_id = '${tenant}';
    update equipamento set data_validade = current_date - 2 where tenant_id = '${tenant}' and tipo = 'termometro';
    update obra_empreiteira set ativa = false where obra_id = '${obra}'; commit`);

  // Gestor: atalho no que ele resolve, nome do administrador no que não resolve.
  const g = (await entrarNoCelular(browser, campo.gestor!, campo, "/home")).page;
  const naHome = g.getByTestId("cadastros-pendentes");
  await expect(naHome.getByRole("heading", { name: "Cadastros que faltam" })).toBeVisible();
  expect(await faltas(g)).toEqual(["nenhum_laboratorio", "sem_trecho", "sem_etapa", "sem_mistura", "sem_termometro", "sem_empreiteira"]);
  await expect(naHome.getByRole("link", { name: "Abrir os equipamentos" })).toHaveAttribute("href", "/equipamentos");
  const trecho = naHome.locator('[data-cadastro="sem_trecho"]');
  await expect(trecho).toContainText("Quem resolve:");
  await expect(trecho.getByRole("link")).toHaveCount(0);
  await cabeNaTela(g, "Página inicial com cadastros que faltam");

  // Fiscal da usina: vê só o da usina, e a mesma falta na tela de abrir lote e na de saída.
  const f = (await entrarNoCelular(browser, campo.fiscal!, campo, "/home")).page;
  expect(await faltas(f)).toEqual(["nenhum_laboratorio", "sem_mistura", "sem_termometro", "sem_empreiteira"]);
  await expect(f.locator('[data-cadastro="sem_mistura"]')).toContainText(campo.gestor!.nome);
  await expect(f.getByTestId("cadastros-pendentes").getByRole("link")).toHaveCount(0);
  await abrir(f, `/usinas/${usina}`);
  expect(await faltas(f)).toEqual(["sem_mistura"]);
  await abrir(f, `/saidas?usina=${usina}&lote=${lote}`);
  expect(await faltas(f)).toEqual(["sem_termometro", "sem_empreiteira"]);
  await cabeNaTela(f, "Saída de carga sem termômetro");

  // Operador: o assistente da ficha diz o que falta na obra escolhida.
  const o = (await entrarNoCelular(browser, campo.operador!, campo, `/fichas/nova?obra=${obra}`)).page;
  await clicarAte(
    () => o.getByTestId("nova-ficha-btn-pular-equipamento").click(),
    () => expect(o.getByTestId("nova-ficha-passo-trecho-etapa")).toBeVisible({ timeout: 5_000 }),
  );
  expect(await faltas(o)).toEqual(["sem_trecho", "sem_etapa"]);
  await cabeNaTela(o, "Nova ficha sem trecho");

  // Laboratório sem laboratório no cadastro: lê na lista de fichas, que é a entrada dele, e na de amostras.
  const l = (await entrar(browser, campo.laboratorio!.email)).page;
  await abrir(l, "/fichas");
  expect(await faltas(l)).toEqual(["pessoa_sem_laboratorio"]);
  await abrir(l, "/amostras");
  await expect(l.getByText("Seu usuário ainda não tem laboratório")).toBeVisible();
  await expect(l.getByText("Quem resolve:")).toBeVisible();

  // Resolvido o termômetro e a empreiteira, a saída abre sem aviso.
  await consultarBanco(`begin; set local session_replication_role = replica;
    update equipamento set data_validade = current_date + 90 where tenant_id = '${tenant}' and tipo = 'termometro';
    update obra_empreiteira set ativa = true where obra_id = '${obra}'; commit`);
  await abrir(f, `/saidas?usina=${usina}&lote=${lote}`);
  await expect(f.getByTestId("cadastros-pendentes")).toHaveCount(0);

  // Administrador: resolve tudo, com o atalho da obra.
  const a = campo.admin.page;
  await abrir(a, "/home");
  await expect(a.locator('[data-cadastro="sem_trecho"]').getByRole("link", { name: "Abrir o cadastro da obra" })).toHaveAttribute("href", `/admin/obras/${obra}`);

  // 0261: cliente sem nenhuma usina. O gestor recebe o atalho, cadastra a primeira e o aviso sai.
  await consultarBanco(`begin; set local session_replication_role = replica;
    update usina set ativo = false where tenant_id = '${tenant}'; commit`);
  await abrir(g, "/home");
  await g.locator('[data-cadastro="sem_usina"]').getByRole("link", { name: "Abrir as usinas" }).click();
  await g.waitForURL("**/usinas");
  await abrir(g, "/usinas?novo=1");
  const codigo = `E${Date.now().toString(36).slice(-5)}`.toUpperCase();
  await g.getByTestId("usina-input-nome").fill("Usina do gestor");
  // Sair do nome sugere um código; o teste espera a sugestão, como uma pessoa, e escreve o dele por cima.
  await g.getByTestId("usina-input-nome").blur();
  await expect(g.getByTestId("usina-input-codigo")).not.toHaveValue("");
  await g.getByTestId("usina-input-codigo").fill(codigo);
  await expect(g.getByTestId("usina-input-codigo")).toHaveValue(codigo);
  await g.getByTestId("usina-btn-salvar").click();
  await expect(g.getByTestId("usina-form")).toBeHidden({ timeout: 30_000 });
  await expect(g.getByText(codigo).first()).toBeVisible();
  await abrir(g, "/home");
  await expect(naHome).toBeVisible();
  expect(await faltas(g)).not.toContain("sem_usina");
});
