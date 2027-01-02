import { expect, test, type Page } from "@playwright/test";
import { CNPJ_DESTINATARIO, CNPJ_EMITENTE, DESTINATARIO_NOME, xmlExemplo } from "../lib/nfe_exemplo";
import { consultarBanco, semearCampo, semearLigante } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";
import { entrarNaObra } from "../lib/usuarios";

// Nota fiscal de ligante ligada ao pedido, fornecedor homologado e CNPJ aceito (0275). Dados fictícios: Usina Exemplo, duas emulsões e dois
// fornecedores, CNPJ 11.222.333/0001-81 (emitente) e 11.444.777/0001-61 (destinatário).
//  1. O administrador retira a homologação de um fornecedor; o gestor não vê o botão e não acha esse fornecedor no "Novo pedido".
//  2. O administrador inclui o CNPJ aceito, com razão social diferente da do XML.
//  3. O gestor faz dois pedidos ao fornecedor homologado e abre a conta com a primeira medição.
//  4. O operador envia o XML: escolhe entre os dois pedidos, confirma a razão social do destinatário, vê o aviso de quantidade e grava.
//  5. A conta mostra a entrega a caminho com nota fiscal; o saldo não muda.
//  6. O fiscal da usina confirma a chegada: série errada é recusada; com número e série certos grava; o saldo soma.
//  7. XML com destinatário fora da lista e XML de emitente sem cadastro vêm bloqueados.
//  8. Nota à mão: fornecedor homologado, pedido, grava e cria a entrega.

const ontem = () => {
  const d = new Date(Date.now() - 27 * 3_600_000);
  return `${d.toISOString().slice(0, 10)}T07:00`;
};
const RAZAO_DA_LISTA = "Concessionaria Exemplo Matriz Ltda";
const OUTRO_DESTINATARIO = { cnpj: CNPJ_EMITENTE, nome: "Outra Empresa Exemplo" };

const abrir = async (page: Page, rota: string) => {
  await irPara(page, rota);
  await paginaInterativa(page);
};

const xml = (numero: number, toneladas: string, ...resto: Parameters<typeof xmlExemplo> extends [unknown, unknown, unknown, ...infer R] ? R : never) => ({
  name: `nota-${numero}.xml`,
  mimeType: "text/xml",
  buffer: Buffer.from(xmlExemplo(numero, toneladas, "3000.0000000000", ...resto), "utf8"),
});

test("Nota ligada ao pedido: homologação, CNPJ aceito, destinatário, chegada com nota e nota à mão", async ({ browser }) => {
  test.setTimeout(900_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, operador: true, fiscal: true });
  const bom = await semearLigante(campo, { cnpj: CNPJ_EMITENTE });
  const sobra = await semearLigante(campo);
  const [fornecedorBomId] = await consultarBanco(`select id from public.fornecedor where nome = '${bom.fornecedor}'`);

  // 1. Administrador: retira a homologação do segundo fornecedor, com confirmação. O gestor não vê o botão nem acha o fornecedor no pedido.
  const a = campo.admin.page;
  await a.setViewportSize({ width: 1280, height: 900 });
  await abrir(a, "/fornecedores");
  const linhaSobra = a.locator("tr", { hasText: sobra.fornecedor });
  await expect(linhaSobra.getByTestId("fornecedor-homologado"), "O fornecedor da semente devia nascer homologado.").toHaveText("Sim");
  await linhaSobra.getByRole("button", { name: `Retirar homologação de ${sobra.fornecedor}` }).click();
  const confirmar = a.getByRole("dialog");
  await expect(confirmar).toBeVisible({ timeout: 10_000 });
  await confirmar.getByRole("button", { name: "Confirmar retirada" }).click();
  await expect(confirmar).toHaveCount(0);
  await expect(linhaSobra.getByTestId("fornecedor-homologado"), "Esperava o fornecedor sem homologação depois de confirmar.").toHaveText("Não", { timeout: 30_000 });
  await expect(linhaSobra.getByRole("button", { name: `Homologar ${sobra.fornecedor}` })).toBeVisible();
  expect(await consultarBanco(`select homologado_ligante from public.fornecedor where nome = '${sobra.fornecedor}'`)).toEqual(["f"]);

  const gestor = await entrar(browser, campo.gestor!.email);
  const g = gestor.page;
  await g.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(g, campo.obra);
  await abrir(g, "/fornecedores");
  await expect(g.getByTestId("fornecedor-listagem-table"), "O gestor devia ver a lista de fornecedores.").toContainText(sobra.fornecedor);
  await expect(g.getByTestId("fornecedor-homologar"), "Só o administrador do cliente devia ver o botão de homologação.").toHaveCount(0);

  await abrir(g, "/ligantes");
  const painel = g.getByRole("dialog");
  const novoPedido = async () =>
    clicarAte(
      () => g.getByRole("button", { name: "Novo pedido" }).first().click(),
      () => expect(painel).toBeVisible({ timeout: 5_000 }),
    );
  await novoPedido();
  const opcoes = painel.getByLabel("Fornecedor").locator("option");
  await expect(opcoes.filter({ hasText: bom.fornecedor }), "O fornecedor homologado devia aparecer no pedido novo.").toHaveCount(1);
  await expect(opcoes.filter({ hasText: sobra.fornecedor }), "O fornecedor sem homologação não devia aparecer no pedido novo.").toHaveCount(0);

  // 2. Administrador: inclui o CNPJ aceito, com razão social diferente da do XML. O painel fecha ao gravar.
  await abrir(a, "/admin/minha-empresa");
  await clicarAte(
    () => a.getByRole("button", { name: "Incluir CNPJ" }).click(),
    () => expect(a.getByTestId("cnpj-aceito-form")).toBeVisible({ timeout: 5_000 }),
  );
  const formCnpj = a.getByTestId("cnpj-aceito-form");
  await formCnpj.getByLabel("CNPJ", { exact: true }).fill("11.444.777/0001-61");
  await formCnpj.getByLabel("Razão social").fill(RAZAO_DA_LISTA);
  await formCnpj.getByRole("button", { name: "Incluir", exact: true }).click();
  await expect(a.getByTestId("cnpj-aceito-form"), "O painel devia fechar depois de gravar o CNPJ.").toHaveCount(0, { timeout: 30_000 });
  await expect(a.getByTestId("cnpj-aceito-linha").filter({ hasText: "11.444.777/0001-61" })).toContainText(RAZAO_DA_LISTA);
  expect(await consultarBanco(`select cnpj from public.tenant_cnpj_aceito where razao_social = '${RAZAO_DA_LISTA}'`)).toEqual([CNPJ_DESTINATARIO]);

  // 3. Gestor: dois pedidos ao fornecedor homologado (40 t e 100 t). A conta nasce no primeiro pedido.
  await g.keyboard.press("Escape");
  for (const toneladas of ["40", "100"]) {
    await abrir(g, "/ligantes");
    await novoPedido();
    await painel.getByLabel("Usina").selectOption({ label: "Usina Exemplo" });
    await painel.getByLabel("Ligante").selectOption({ label: bom.ligante });
    await painel.getByLabel("Obra que pede").selectOption({ label: campo.obra });
    await painel.getByLabel("Fornecedor").selectOption({ label: bom.fornecedor });
    await painel.getByLabel("Toneladas").fill(toneladas);
    await painel.getByRole("button", { name: "Criar pedido" }).click();
    await expect(painel).toHaveCount(0);
  }
  const [p1, p2] = await consultarBanco(`select id from public.ligante_pedido where obra_id = '${campo.ids.obra}' order by numero`);
  expect(p2, "Esperava os dois pedidos no banco.").toBeTruthy();
  const [conta] = await consultarBanco(`select id from public.ligante_conta where usina_id = '${campo.ids.usina}'`);
  // A conta abre com a primeira medição (100 t), para o saldo poder mudar depois.
  await consultarBanco(`insert into public.tanque_ligante (tenant_id, obra_id, usina_id, ligante_id, codigo, capacidade_m3, densidade_estoque_kgm3)
    select tenant_id, '${campo.ids.obra}', usina_id, ligante_id, 'T1', 120, 1000 from public.ligante_conta where id = '${conta}'`);
  await abrir(g, `/ligantes/${conta}`);
  const medicao = g.getByRole("dialog");
  await clicarAte(
    () => g.getByRole("button", { name: "Registrar medição", exact: true }).first().click(),
    () => expect(medicao).toBeVisible({ timeout: 5_000 }),
  );
  await medicao.getByLabel("Medido em").fill(ontem());
  const tanque = medicao.getByRole("group", { name: "Tanque T1" });
  await tanque.getByLabel("Volume (m³)").fill("100");
  await tanque.getByLabel("Temperatura (°C)").fill("20");
  await medicao.getByRole("button", { name: "Gravar medição" }).click();
  await expect(medicao).toHaveCount(0);
  const numeros = g.getByTestId("numeros-da-conta");
  await expect(numeros).toContainText("Saldo teórico100 t");

  // 4. Operador: envia o XML (45 t). A linha pede a escolha entre os dois pedidos.
  const operador = await entrar(browser, campo.operador!.email);
  const o = operador.page;
  await o.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(o, campo.obra);
  await abrir(o, "/nfe/importar");
  await o.locator("input[type=file]").setInputFiles(xml(2001, "45.0000"));
  const linha = o.getByTestId("nfe-linha");
  await expect(linha, "Esperava a linha do XML lida.").toHaveAttribute("data-situacao", "lida", { timeout: 60_000 });
  await expect(linha.getByTestId("nfe-fornecedor")).toContainText(bom.fornecedor);
  const escolha = linha.getByLabel("Pedido", { exact: true });
  await expect(escolha, "Com dois pedidos em aberto a pessoa escolhe: nada devia vir escolhido.").toHaveValue("");
  await expect(escolha.locator("option"), "Esperava os dois pedidos e a opção em branco.").toHaveCount(3);
  // Razão social diferente: os dois textos na tela.
  await expect(linha.getByTestId("nfe-destinatario-nota")).toHaveText(DESTINATARIO_NOME);
  await expect(linha.getByTestId("nfe-destinatario-lista")).toHaveText(RAZAO_DA_LISTA);
  await escolha.selectOption(p1);
  await expect(linha.getByTestId("nfe-usina")).toContainText("Usina Exemplo");
  await expect(linha.getByTestId("nfe-ligante")).toContainText(bom.ligante);
  await expect(linha.getByTestId("nfe-aviso-quantidade"), "A nota de 45 t passa das 40 t do pedido: a tela devia avisar.").toContainText("passa do que falta entregar");
  // Sem confirmar a razão social, não grava.
  await o.getByRole("button", { name: "Gravar conferidas" }).click();
  await expect(linha, "Sem confirmar o destinatário, a frase do destinatário devia aparecer.").toContainText("Confirme o destinatário");
  await expect(linha).toHaveAttribute("data-situacao", "lida");
  expect(await consultarBanco(`select count(*) from public.nota_fiscal where numero = '2001'`), "Nada devia ser gravado sem a confirmação.").toEqual(["0"]);
  await linha.getByTestId("nfe-confirmar-destinatario").check();
  await o.getByRole("button", { name: "Gravar conferidas" }).click();
  await expect(linha, "Esperava a nota gravada depois da confirmação.").toHaveAttribute("data-situacao", "gravada", { timeout: 60_000 });

  // 5. A entrega nasceu a caminho, com a nota, no pedido escolhido. O saldo não muda: a nota não é chegada.
  expect(
    await consultarBanco(`select e.prevista_t || '|' || n.numero || '|' || n.destinatario_cnpj from public.ligante_entrega e join public.nota_fiscal n on n.id = e.nota_fiscal_id
      where e.pedido_id = '${p1}' and e.cancelada_em is null`),
  ).toEqual([`45.000|2001|${CNPJ_DESTINATARIO}`]);
  await abrir(g, `/ligantes/${conta}`);
  await expect(numeros).toContainText("Saldo teórico100 t");
  await expect(numeros, "A entrega de 45 t devia estar a caminho, fora do saldo.").toContainText("45 t");

  // 6. Fiscal da usina: a chegada da entrega com nota pede o número e a série do papel. Série errada é recusada.
  const fiscal = await entrar(browser, campo.fiscal!.email);
  const f = fiscal.page;
  await f.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(f, campo.obra);
  await abrir(f, `/ligantes/${conta}`);
  const chegada = f.getByRole("dialog");
  await clicarAte(
    () => f.getByRole("button", { name: "Confirmar chegada" }).first().click(),
    () => expect(chegada).toBeVisible({ timeout: 5_000 }),
  );
  await expect(chegada.getByTestId("chegada-com-nota"), "A chegada devia avisar que a entrega tem nota ligada.").toBeVisible();
  await expect(chegada.getByText(/com nota fiscal/).first()).toBeVisible();
  await chegada.getByLabel("Peso na balança (t)").fill("44,6");
  await chegada.getByLabel("Número da nota").fill("2001");
  await chegada.getByLabel("Série da nota").fill("9");
  await chegada.getByRole("button", { name: "Confirmar chegada" }).click();
  await expect(chegada.getByText("A série digitada não é a da nota ligada a esta entrega."), "Série diferente da nota devia ser recusada.").toBeVisible({ timeout: 30_000 });
  expect(await consultarBanco(`select count(*) from public.ligante_recebimento r join public.ligante_entrega e on e.id = r.entrega_id where e.pedido_id = '${p1}'`)).toEqual(["0"]);
  await chegada.getByLabel("Série da nota").fill("1");
  await chegada.getByRole("button", { name: "Confirmar chegada" }).click();
  await expect(chegada).toHaveCount(0, { timeout: 30_000 });
  await expect(f.getByText("Chegada, nota 2001, série 1"), "O extrato devia mostrar a chegada com o número e a série da nota.").toBeVisible();
  // A entrega continua ligada à nota, e o saldo somou o peso da balança (100 + 44,6).
  expect(await consultarBanco(`select count(*) from public.ligante_entrega e join public.nota_fiscal n on n.id = e.nota_fiscal_id where e.pedido_id = '${p1}' and n.numero = '2001'`)).toEqual(["1"]);
  await abrir(g, `/ligantes/${conta}`);
  await expect(numeros, "O saldo devia somar só a chegada confirmada.").toContainText("Saldo teórico144,6 t");

  // 7. Operador: destinatário fora da lista e emitente sem cadastro vêm bloqueados.
  await abrir(o, "/nfe/importar");
  await o.locator("input[type=file]").setInputFiles([xml(2002, "10.0000", OUTRO_DESTINATARIO), xml(2003, "10.0000", undefined, CNPJ_DESTINATARIO)]);
  const bloqueadas = o.getByTestId("nfe-linha");
  await expect(bloqueadas).toHaveCount(2, { timeout: 60_000 });
  await expect(o.locator('[data-testid="nfe-linha"][data-situacao="lendo"]')).toHaveCount(0, { timeout: 60_000 });
  await expect(bloqueadas.nth(0)).toHaveAttribute("data-situacao", "bloqueada");
  await expect(bloqueadas.nth(0).getByTestId("nfe-bloqueio"), "CNPJ do destinatário fora da lista devia bloquear a linha.").toContainText("não está na lista de CNPJ aceitos");
  await expect(bloqueadas.nth(1)).toHaveAttribute("data-situacao", "bloqueada");
  await expect(bloqueadas.nth(1).getByTestId("nfe-bloqueio"), "Emitente sem cadastro devia bloquear a linha com a frase do cadastro.").toContainText("não está no cadastro de fornecedores");
  await expect(o.getByRole("button", { name: "Gravar conferidas" })).toBeDisabled();
  expect(await consultarBanco(`select count(*) from public.nota_fiscal where numero in ('2002', '2003')`)).toEqual(["0"]);
  expect(await consultarBanco(`select count(*) from public.fornecedor where cnpj = '${CNPJ_DESTINATARIO}'`), "A nota não cria fornecedor pelo emitente.").toEqual(["0"]);

  // 8. Nota à mão: só fornecedor homologado; o pedido em aberto (o segundo; o primeiro foi recebido) vem escolhido; grava e cria a entrega.
  await abrir(o, "/nfe");
  await clicarAte(
    () => o.getByRole("button", { name: "+ Nova NF-e" }).click(),
    () => expect(o.getByTestId("nfe-numero")).toBeVisible({ timeout: 5_000 }),
  );
  await expect(o.getByTestId("nfe-fornecedor_id").locator("option").filter({ hasText: sobra.fornecedor }), "Fornecedor sem homologação não devia estar na nota à mão.").toHaveCount(0);
  await o.getByTestId("nfe-numero").fill("3001");
  await o.getByTestId("nfe-data_nf").fill("2026-12-16");
  await o.getByTestId("nfe-fornecedor_id").selectOption(fornecedorBomId);
  await expect(o.getByTestId("nfe-pedido_id"), "O único pedido em aberto devia vir escolhido.").toHaveValue(p2);
  await expect(o.getByTestId("nfe-usina")).toContainText("Usina Exemplo");
  await expect(o.getByTestId("nfe-ligante")).toContainText(bom.ligante);
  await o.getByTestId("nfe-quantidade_t").fill("30");
  await o.getByTestId("nfe-submit").click();
  await expect(o.getByTestId("nfe-form-success"), "Esperava a nota à mão gravada.").toBeVisible({ timeout: 30_000 });
  expect(
    await consultarBanco(`select e.prevista_t || '|' || n.numero from public.ligante_entrega e join public.nota_fiscal n on n.id = e.nota_fiscal_id
      where e.pedido_id = '${p2}' and e.cancelada_em is null`),
    "A nota à mão devia criar a entrega a caminho do pedido.",
  ).toEqual(["30.000|3001"]);

  await fiscal.ctx.close();
  await operador.ctx.close();
  await gestor.ctx.close();
});
