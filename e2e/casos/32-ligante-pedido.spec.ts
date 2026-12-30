import { expect, test } from "@playwright/test";
import { consultarBanco, semearCampo, semearLigante } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";
import { entrarNaObra } from "../lib/usuarios";

// Conta de ligante, pedido e chegada (0249): o gestor faz o pedido, o operador marca o caminhão a caminho, o fiscal da usina confirma a
// chegada pelo peso da balança e o gestor corrige com motivo. Dados fictícios: Usina Exemplo, Emulsão e Fornecedor de teste.

test("Do pedido à chegada corrigida: gestor, operador e fiscal da usina", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, operador: true, fiscal: true });
  const { ligante, fornecedor } = await semearLigante(campo);

  // Gestor: faz o pedido de 40 t.
  const g = (await entrar(browser, campo.gestor!.email)).page;
  await entrarNaObra(g, campo.obra);
  await irPara(g, "/ligantes");
  await paginaInterativa(g);
  const painel = g.getByRole("dialog");
  await clicarAte(
    () => g.getByRole("button", { name: "Novo pedido" }).first().click(),
    () => expect(painel).toBeVisible({ timeout: 5_000 }),
  );
  await painel.getByLabel("Usina").selectOption({ label: "Usina Exemplo" });
  await painel.getByLabel("Ligante").selectOption({ label: ligante });
  await painel.getByLabel("Obra que pede").selectOption({ label: campo.obra });
  await painel.getByLabel("Fornecedor").selectOption({ label: fornecedor });
  await painel.getByLabel("Toneladas").fill("40");
  await painel.getByRole("button", { name: "Criar pedido" }).click();
  await expect(painel).toHaveCount(0);
  const [conta] = await consultarBanco(`select id from ligante_conta where usina_id = '${campo.ids.usina}'`);
  await irPara(g, `/ligantes/${conta}`);
  await expect(g.getByText(/^Pedido \d+, /)).toBeVisible();

  // Operador: marca um caminhão de 30 t a caminho. Não corrige nem anula.
  const o = (await entrar(browser, campo.operador!.email)).page;
  await entrarNaObra(o, campo.obra);
  await irPara(o, `/ligantes/${conta}`);
  await paginaInterativa(o);
  await expect(o.getByRole("button", { name: "Corrigir chegada" })).toHaveCount(0);
  const marcar = o.getByRole("dialog");
  await clicarAte(
    () => o.getByRole("button", { name: "Marcar caminhão a caminho" }).click(),
    () => expect(marcar).toBeVisible({ timeout: 5_000 }),
  );
  await marcar.getByLabel("Toneladas no caminhão (t)").fill("30");
  await marcar.getByRole("button", { name: /^Marcar/ }).last().click();
  await expect(marcar).toHaveCount(0);
  await expect(o.getByText("A caminho").first()).toBeVisible();

  // Fiscal da usina: confirma a chegada, mas não marca caminhão nem faz pedido. A nota é obrigatória.
  const f = (await entrar(browser, campo.fiscal!.email)).page;
  await entrarNaObra(f, campo.obra);
  await irPara(f, `/ligantes/${conta}`);
  await paginaInterativa(f);
  await expect(f.getByRole("button", { name: "Marcar caminhão a caminho" })).toHaveCount(0);
  await expect(f.getByRole("button", { name: "Novo pedido" })).toHaveCount(0);
  const chegada = f.getByRole("dialog");
  await clicarAte(
    () => f.getByRole("button", { name: "Confirmar chegada" }).first().click(),
    () => expect(chegada).toBeVisible({ timeout: 5_000 }),
  );
  await chegada.getByLabel("Peso na balança (t)").fill("29,6");
  await chegada.getByRole("button", { name: "Confirmar chegada" }).click();
  await expect(chegada.getByText("Informe o número da nota fiscal.")).toBeVisible();
  await expect(chegada.getByText("Informe a série da nota fiscal.")).toBeVisible();
  await chegada.getByLabel("Número da nota").fill("NF-0001");
  await chegada.getByLabel("Série da nota").fill("1");
  await chegada.getByRole("button", { name: "Confirmar chegada" }).click();
  await expect(chegada).toHaveCount(0);
  await expect(f.getByText("Recebida").first()).toBeVisible();
  await expect(f.getByText("NF-0001, série 1").first()).toBeVisible();

  // Gestor: corrige o peso, com motivo. O registro anterior fica no banco, e o de número maior vale.
  await irPara(g, `/ligantes/${conta}`);
  await paginaInterativa(g);
  const correcao = g.getByRole("dialog");
  await clicarAte(
    () => g.getByRole("button", { name: "Corrigir chegada" }).first().click(),
    () => expect(correcao).toBeVisible({ timeout: 5_000 }),
  );
  await correcao.getByLabel("Peso na balança (t)").fill("29,8");
  await correcao.getByRole("button", { name: "Gravar correção" }).click();
  await expect(correcao.getByText("Escreva o motivo da correção.")).toBeVisible();
  await correcao.getByLabel("Motivo da correção").fill("Balança leu errado");
  await correcao.getByRole("button", { name: "Gravar correção" }).click();
  await expect(correcao).toHaveCount(0);
  const pesos = await consultarBanco(`select r.peso_t from ligante_recebimento r join ligante_entrega e on e.id = r.entrega_id join ligante_pedido p on p.id = e.pedido_id
    where p.conta_id = '${conta}' order by r.numero`);
  expect(pesos.map(Number)).toEqual([29.6, 29.8]);
});

// 0255: a usina já tem ligante no tanque. O gestor abre a conta sem pedido e cai na tela dela, onde mede o tanque.
test("Conta aberta sem pedido", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true });
  const { ligante } = await semearLigante(campo);
  const g = (await entrar(browser, campo.gestor!.email)).page;
  await entrarNaObra(g, campo.obra);
  await irPara(g, "/ligantes");
  await paginaInterativa(g);
  const painel = g.getByRole("dialog");
  await clicarAte(
    () => g.getByRole("button", { name: "Abrir conta sem pedido" }).first().click(),
    () => expect(painel).toBeVisible({ timeout: 5_000 }),
  );
  await painel.getByLabel("Usina").selectOption({ label: "Usina Exemplo" });
  await painel.getByLabel("Ligante").selectOption({ label: ligante });
  await painel.getByRole("button", { name: "Abrir conta", exact: true }).click();
  await expect(g).toHaveURL(/\/ligantes\/[0-9a-f-]{36}$/);
  const [conta] = await consultarBanco(`select id from ligante_conta where usina_id = '${campo.ids.usina}'`);
  expect(g.url()).toContain(conta);
  expect(await consultarBanco(`select count(*) from ligante_pedido where conta_id = '${conta}'`)).toEqual(["0"]);
});
