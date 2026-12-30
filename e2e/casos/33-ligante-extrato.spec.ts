import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, semearCampo, semearLigante } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";
import { entrarNaObra } from "../lib/usuarios";

// Saldo e extrato da conta de ligante (0250 e 0251): o gestor abre a conta com a primeira medição, o operador registra uma saída direta para a
// pista, o fiscal da usina mede e o sistema mostra a diferença, o gestor ajusta o saldo, anula a saída e anula a medição, com motivo.
// No fim, o mínimo da conta: a página inicial avisa o gestor do saldo baixo e não avisa o operador; a página da usina mostra o mesmo saldo.
// O tanque tem densidade de 1.000 kg/m³ e é medido a 20 °C: o fator é 1 e as toneladas são iguais ao volume (0253). Dados fictícios.

const ontem = () => {
  const d = new Date(Date.now() - 27 * 3_600_000);
  return `${d.toISOString().slice(0, 10)}T07:00`;
};

test("Da primeira medição à diferença: gestor, operador e fiscal da usina", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, operador: true, fiscal: true });
  const { ligante } = await semearLigante(campo);
  const [conta] = await consultarBanco(`insert into ligante_conta (tenant_id, usina_id, ligante_id)
    select u.tenant_id, u.id, l.id from usina u, ligante l where u.id = '${campo.ids.usina}' and l.nome = '${ligante}' returning id`);
  await consultarBanco(`insert into tanque_ligante (tenant_id, obra_id, usina_id, ligante_id, codigo, capacidade_m3, densidade_estoque_kgm3)
    select tenant_id, '${campo.ids.obra}', usina_id, ligante_id, 'T1', 120, 1000 from ligante_conta where id = '${conta}'`);

  const abrirConta = async (email: string): Promise<Page> => {
    const { page } = await entrar(browser, email);
    await entrarNaObra(page, campo.obra);
    await irPara(page, `/ligantes/${conta}`);
    await paginaInterativa(page);
    return page;
  };
  const abrirPainel = async (page: Page, nome: string) => {
    const painel = page.getByRole("dialog");
    await clicarAte(
      () => page.getByRole("button", { name: nome, exact: true }).first().click(),
      () => expect(painel).toBeVisible({ timeout: 5_000 }),
    );
    return painel;
  };
  const medir = async (page: Page, volume: string, quando?: string) => {
    const painel = await abrirPainel(page, "Registrar medição");
    if (quando) await painel.getByLabel("Medido em").fill(quando);
    const tanque = painel.getByRole("group", { name: "Tanque T1" });
    await tanque.getByLabel("Volume (m³)").fill(volume);
    await expect(tanque.getByLabel("Toneladas")).toHaveCount(0);
    // Sem temperatura o sistema não grava e diz o que falta, no campo.
    await painel.getByRole("button", { name: "Gravar medição" }).click();
    await expect(tanque.getByText("Informe a temperatura do tanque.")).toBeVisible();
    await tanque.getByLabel("Temperatura (°C)").fill("20");
    // O sistema calcula e mostra a conta antes de gravar.
    await expect(tanque.getByText(`${volume} t`, { exact: true })).toBeVisible();
    await expect(tanque.getByText(`${volume} m³ × 1 = ${volume} m³ a 20 °C. Densidade de 1.000 kg/m³, do cadastro do tanque. Tabela pública do Mississippi (EUA), passada de 60 °F para 20 °C. Não é norma brasileira.`)).toBeVisible();
    await painel.getByRole("button", { name: "Gravar medição" }).click();
    await expect(painel).toHaveCount(0);
  };

  // Fiscal: a primeira medição não é dele.
  const f = await abrirConta(campo.fiscal!.email);
  await expect(f.getByRole("button", { name: "Confirmar chegada" })).toBeVisible();
  await expect(f.getByRole("button", { name: "Registrar medição" })).toHaveCount(0);

  // Gestor: abre a conta com 100 t.
  const g = await abrirConta(campo.gestor!.email);
  await medir(g, "100", ontem());
  await expect(g.getByTestId("numeros-da-conta")).toContainText("100 t");
  await expect(g.getByText("Abertura por medição")).toBeVisible();

  // Operador: 5 t saem direto para a pista. Ele não anula.
  const o = await abrirConta(campo.operador!.email);
  const saida = await abrirPainel(o, "Saída direta");
  await saida.getByLabel("Obra que recebeu").selectOption({ label: campo.obra });
  await saida.getByLabel("Toneladas").fill("5");
  await expect(saida.getByText("95 t")).toBeVisible();
  await saida.getByRole("button", { name: "Registrar saída" }).click();
  await expect(saida).toHaveCount(0);
  await expect(o.getByTestId("extrato-ligante").getByText("Saída direta para a pista")).toBeVisible();
  await expect(o.getByRole("table", { name: "Consumo por obra no período" })).toContainText(campo.obra);
  await expect(o.getByRole("button", { name: "Anular saída" })).toHaveCount(0);

  // Fiscal: mede 94 t onde deveria haver 95 t. A medição só mostra a diferença; o saldo não muda.
  await irPara(f, `/ligantes/${conta}`);
  await paginaInterativa(f);
  await medir(f, "94");
  await expect(f.getByTestId("numeros-da-conta")).toContainText("−1 t");
  await expect(f.getByTestId("numeros-da-conta")).toContainText("95 t");

  await expect(f.getByRole("button", { name: "Decidir a diferença" })).toHaveCount(0);

  // Gestor: decide ajustar, com motivo. O saldo passa a ser o medido.
  await irPara(g, `/ligantes/${conta}`);
  await paginaInterativa(g);
  const extrato = g.getByTestId("extrato-ligante");
  const numeros = g.getByTestId("numeros-da-conta");
  const decidir = await abrirPainel(g, "Decidir a diferença");
  await expect(decidir.getByRole("radio", { name: /Ajustar o saldo para o medido/ })).toBeChecked();
  await decidir.getByRole("button", { name: "Gravar decisão" }).click();
  await expect(decidir.getByText("Escreva o motivo da decisão.")).toBeVisible();
  await decidir.getByLabel("Motivo").fill("Perda no aquecimento");
  await decidir.getByRole("button", { name: "Gravar decisão" }).click();
  await expect(decidir).toHaveCount(0);
  await expect(numeros).toContainText("Saldo teórico94 t");
  await expect(numeros).toContainText("ajustada em");
  await expect(extrato.getByText("Ajuste por medição")).toBeVisible();
  await expect(extrato.getByText("Os lançamentos mudaram depois do ajuste.")).toHaveCount(0);
  await expect(g.getByRole("button", { name: "Decidir a diferença" })).toHaveCount(0);

  // Gestor: anula a saída, com motivo. As 5 t voltam, e o extrato avisa que o ajuste foi feito com outros lançamentos.
  const anular = await abrirPainel(g, "Anular saída");
  await anular.getByRole("button", { name: "Anular saída" }).click();
  await expect(anular.getByText("Escreva o motivo da anulação.")).toBeVisible();
  await anular.getByLabel("Motivo da anulação").fill("Caminhão voltou cheio");
  await anular.getByRole("button", { name: "Anular saída" }).click();
  await expect(anular).toHaveCount(0);
  await expect(extrato.getByText("Saída direta para a pista")).toHaveCount(0);
  await expect(extrato.getByText("Os lançamentos mudaram depois do ajuste.")).toBeVisible();
  await expect(numeros).toContainText("Saldo teórico99 t");
  const [motivo] = await consultarBanco(`select anulada_motivo from ligante_saida_direta where conta_id = '${conta}'`);
  expect(motivo).toBe("Caminhão voltou cheio");

  // Gestor: anula a medição. O ajuste sai junto e a conta volta às 100 t da abertura.
  const anularMedicao = await abrirPainel(g, "Anular medição");
  await anularMedicao.getByLabel("Motivo da anulação").fill("Régua errada");
  await anularMedicao.getByRole("button", { name: "Anular medição" }).click();
  await expect(anularMedicao).toHaveCount(0);
  await expect(extrato.getByText("Ajuste por medição")).toHaveCount(0);
  await expect(numeros).toContainText("Saldo teórico100 t");

  // Gestor: mínimo de 120 t. O aviso aparece na página inicial dele e leva ao painel; o operador não o recebe.
  const minimo = await abrirPainel(g, "Definir mínimo");
  await minimo.getByLabel("Mínimo (t)").fill("120");
  await minimo.getByRole("button", { name: "Gravar mínimo" }).click();
  await expect(minimo).toHaveCount(0);
  await irPara(g, "/home");
  const aviso = g.getByRole("link", { name: "1 conta de ligante com saldo baixo. Ver ligantes" });
  await expect(aviso).toBeVisible();
  await irPara(o, "/home");
  await expect(o.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(o.getByRole("link", { name: /Ver ligantes/ })).toHaveCount(0);
  await aviso.click();
  await expect(g.getByTestId("painel-ligantes")).toContainText("Saldo baixo");

  // O mesmo saldo aparece na lista e na página da usina; o tanque mostra a medição que vale (a anulada não conta). O fiscal vê a conta, não os tanques.
  await irPara(g, "/usinas");
  await expect(g.getByTestId(`usina-estoque-${campo.ids.usina}`)).toContainText("Ligante: Saldo baixo");
  await irPara(g, `/usinas/${campo.ids.usina}`);
  await expect(g.getByTestId("usina-ligantes")).toContainText("100 t");
  await expect(g.getByTestId("tanque-data-table")).toContainText("100 m³ de 120 m³ (83%)");
  await irPara(f, `/usinas/${campo.ids.usina}`);
  await expect(f.getByTestId("tanque-data-table")).toHaveCount(0);
  await f.getByTestId("usina-ligantes").getByRole("link", { name: ligante }).click();
  await expect(f).toHaveURL(new RegExp(`/ligantes/${conta}`));
});
