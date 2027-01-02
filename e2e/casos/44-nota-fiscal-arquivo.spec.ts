import { expect, test, type Page } from "@playwright/test";
import { CNPJ_DESTINATARIO, CNPJ_EMITENTE, DESTINATARIO_NOME, chaveExemplo, pdfExemplo, xmlExemplo } from "../lib/nfe_exemplo";
import { consultarBanco, semearCampo, semearCnpjAceito, semearLigante, semearPedidoLigante } from "../lib/semente";
import { entrar, irPara, paginaInterativa } from "../lib/sessao";
import { convidarEAtivar, entrarNaObra } from "../lib/usuarios";

// Nota fiscal por arquivo: o fornecedor (com CNPJ), um pedido de 100 t e o CNPJ aceito do destinatário já estão cadastrados (0275). O gestor
// envia dois XML e um PDF com texto, confere (pedido, quantidade), grava; cada nota cria a entrega a caminho do pedido, ligada à nota; as três
// notas entram na listagem e o detalhe de uma mostra itens, impostos, transporte, origem e o arquivo original. Ao reenviar um dos arquivos a linha
// vem "Repetida" e "Completar a nota" a deixa gravada. O leitor não vê o botão e, pelo endereço direto, vê o aviso de só consulta. O
// fiscal da usina continua sem acesso à tela. Empresa, CNPJ e chave inventados; os arquivos são gerados no próprio caso.

const SEM_ACESSO = "Seu perfil não tem acesso a esta tela.";
const NOTAS = [
  { numero: 1001, arquivo: "nota-1001.xml", tipo: "xml", toneladas: "30,5" },
  { numero: 1002, arquivo: "nota-1002.xml", tipo: "xml", toneladas: "25" },
  { numero: 1003, arquivo: "nota-1003.pdf", tipo: "pdf", toneladas: "30,5" },
] as const;

const arquivo = (n: (typeof NOTAS)[number]) =>
  n.tipo === "pdf"
    ? { name: n.arquivo, mimeType: "application/pdf", buffer: pdfExemplo(n.numero) }
    : {
        name: n.arquivo,
        mimeType: "text/xml",
        buffer: Buffer.from(xmlExemplo(n.numero, n.toneladas === "25" ? "25.0000" : "30.5000", "3000.0000000000"), "utf8"),
      };

const abrir = async (page: Page, rota: string) => {
  await irPara(page, rota);
  await paginaInterativa(page);
};

test("Nota fiscal por arquivo: gestor envia XML e PDF, confere e grava; reenvio pede completar; leitor e fiscal da usina sem o envio", async ({ browser }) => {
  test.setTimeout(600_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true, fiscal: true });
  const { ligante, fornecedor } = await semearLigante(campo, { cnpj: CNPJ_EMITENTE });
  const { pedidoId } = await semearPedidoLigante(campo, { ligante, fornecedor, toneladas: 100 });
  await semearCnpjAceito(campo, CNPJ_DESTINATARIO, DESTINATARIO_NOME);
  const [liganteId] = await consultarBanco(`select id from public.ligante where nome = '${ligante}'`);
  expect(liganteId, `Esperava achar o ligante ${ligante} no banco.`).toBeTruthy();
  const leitor = await convidarEAtivar(browser, campo.admin.page, { rotulo: "leit", papel: "Visualizador" });

  const gestor = await entrar(browser, campo.gestor!.email);
  const g = gestor.page;
  await g.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(g, campo.obra);

  // Listagem: o botão de envio leva à tela de envio.
  await abrir(g, "/nfe");
  await expect(g.getByTestId("nfe-enviar-arquivos"), 'O gestor devia ver o botão "Enviar arquivos".').toBeVisible({ timeout: 30_000 });
  await g.getByTestId("nfe-enviar-arquivos").click();
  await expect(g, "Esperava abrir a tela de envio de arquivos.").toHaveURL(/\/nfe\/importar$/, { timeout: 30_000 });
  await paginaInterativa(g);

  // Envio: dois XML e um PDF de uma vez; cada arquivo vira uma linha lida, com as mesmas três notas inventadas.
  await g.locator("input[type=file]").setInputFiles(NOTAS.map(arquivo));
  const linhas = g.getByTestId("nfe-linha");
  await expect(linhas, "Esperava uma linha por arquivo enviado.").toHaveCount(3, { timeout: 60_000 });
  await expect(g.locator('[data-testid="nfe-linha"][data-situacao="lendo"]'), "Esperava a leitura dos três arquivos terminar.").toHaveCount(0, { timeout: 120_000 });
  for (const [i, n] of NOTAS.entries()) {
    const l = linhas.nth(i);
    await expect(l, `O arquivo ${n.arquivo} devia sair lido, sem campo em branco.`).toHaveAttribute("data-situacao", "lida");
    await expect(l).toContainText(n.arquivo);
    await expect(l, `Esperava o número ${n.numero} lido do arquivo ${n.arquivo}.`).toContainText(`Nota ${n.numero}`);
    await expect(l).toContainText("Distribuidora Exemplo de Ligantes Ltda".toUpperCase().slice(0, 12), { ignoreCase: true });
    await expect(l.getByLabel("Quantidade (t)"), `A quantidade de ${n.arquivo} devia vir do arquivo.`).toHaveValue(n.toneladas);
  }
  // Conferência: o emitente já é fornecedor homologado, e o pedido em aberto dele (um só) já vem escolhido; usina e ligante saem do pedido.
  for (let i = 0; i < 3; i++) {
    const l = linhas.nth(i);
    await expect(l.getByTestId("nfe-fornecedor"), "O emitente devia ser achado como fornecedor cadastrado e homologado.").toContainText("Fornecedor homologado");
    await expect(l.getByLabel("Pedido", { exact: true }), "O único pedido em aberto do fornecedor devia vir escolhido.").toHaveValue(pedidoId);
    await expect(l.getByTestId("nfe-usina")).toContainText("Usina Exemplo");
    await expect(l.getByTestId("nfe-ligante")).toContainText(ligante);
  }
  await g.getByRole("button", { name: "Gravar conferidas" }).click();
  await expect(g.locator('[data-testid="nfe-linha"][data-situacao="gravada"]'), "Esperava as três notas gravadas.").toHaveCount(3, { timeout: 120_000 });
  // Cada nota gravada criou uma entrega a caminho do pedido, ligada à nota.
  expect(
    await consultarBanco(`select count(*) from public.ligante_entrega e join public.nota_fiscal n on n.id = e.nota_fiscal_id
      where e.pedido_id = '${pedidoId}' and e.cancelada_em is null and n.numero in ('1001', '1002', '1003')`),
    "Esperava três entregas a caminho no pedido, cada uma com a sua nota.",
  ).toEqual(["3"]);
  const verNotas = g.getByRole("link", { name: "Ver a nota" });
  await expect(verNotas).toHaveCount(3);
  const hrefPdf = await verNotas.nth(2).getAttribute("href");
  await verNotas.first().click();

  // Detalhe da nota do primeiro XML: origem, itens, impostos, transporte e o arquivo original para baixar.
  await expect(g, "Esperava abrir o detalhe da nota gravada.").toHaveURL(/\/nfe\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(g.getByRole("heading", { name: "NF-e 1001" })).toBeVisible({ timeout: 30_000 });
  const doc = g.getByTestId("nfe-detalhe-documento");
  await expect(doc.getByTestId("nfe-field-origem")).toContainText("XML");
  await expect(doc.getByTestId("nfe-field-chave"), "A chave de acesso devia aparecer em grupos de quatro dígitos.").toContainText(chaveExemplo(1001).replace(/(\d{4})(?=\d)/g, "$1 "));
  await expect(doc.getByTestId("nfe-field-emitente")).toContainText("Distribuidora Exemplo de Ligantes Ltda");
  await expect(g.getByTestId("nfe-detalhe-itens"), "Esperava o item da nota.").toContainText("Cimento asfaltico de petroleo CAP 50/70");
  await expect(g.getByTestId("nfe-detalhe-impostos"), "Esperava o bloco de impostos.").toBeVisible();
  await expect(g.getByTestId("nfe-detalhe-transporte"), "Esperava o bloco de transporte.").toContainText("Transportes Exemplo Ltda");
  const anexo = g.getByTestId("nfe-anexo-item");
  await expect(anexo, "Esperava o XML original como anexo da nota.").toContainText("nota-1001.xml");
  const href = await anexo.getAttribute("href");
  expect(href, "O anexo devia ter endereço de download.").toBeTruthy();
  const baixado = await g.request.get(href!);
  expect(baixado.status(), "Esperava baixar o arquivo original.").toBe(200);
  expect((await baixado.text()).startsWith("<?xml"), "O arquivo baixado devia ser o XML enviado.").toBe(true);

  // A nota do PDF: origem PDF e o PDF original guardado.
  await abrir(g, hrefPdf!);
  await expect(g.getByRole("heading", { name: "NF-e 1003" })).toBeVisible({ timeout: 30_000 });
  await expect(g.getByTestId("nfe-field-origem")).toContainText("PDF");
  await expect(g.getByTestId("nfe-anexo-item")).toContainText("nota-1003.pdf");

  // Listagem: as três notas.
  await abrir(g, "/nfe");
  const tabela = g.getByTestId("nfe-data-table");
  for (const n of NOTAS) await expect(tabela, `A nota ${n.numero} devia estar na listagem.`).toContainText(String(n.numero), { timeout: 30_000 });

  // Reenvio do primeiro XML: a linha vem repetida. A nota já veio de arquivo, então não há o que completar: sem o botão "Completar a
  // nota", com o texto, e "Recusar" tira a linha.
  await abrir(g, "/nfe/importar");
  await g.locator("input[type=file]").setInputFiles(arquivo(NOTAS[0]));
  const reenvio = g.getByTestId("nfe-linha");
  await expect(reenvio, "Esperava a linha do reenvio marcada como repetida.").toHaveAttribute("data-situacao", "repetida", { timeout: 60_000 });
  await expect(reenvio.getByTestId("nfe-repetida")).toBeVisible();
  await expect(reenvio.getByTestId("nfe-diferencas"), "O mesmo arquivo não devia ter diferença com a nota gravada.").toContainText("Nenhuma diferença");
  await expect(reenvio.getByRole("button", { name: "Completar a nota" }), "Nota que já veio de arquivo não devia oferecer completar.").toHaveCount(0);
  await expect(reenvio).toContainText("Esta nota já foi lançada por arquivo. Não há o que completar.");
  await expect(reenvio.getByRole("button", { name: "Recusar" })).toBeVisible();
  await reenvio.getByRole("button", { name: "Recusar" }).click();
  await expect(g.getByTestId("nfe-linha"), '"Recusar" devia tirar a linha.').toHaveCount(0);

  // Nota digitada à mão (sem itens nem CNPJ do emitente) e o XML dela: a linha vem repetida e "Completar a nota" a deixa gravada.
  const numeroMao = 1004;
  await consultarBanco(`insert into public.nota_fiscal (tenant_id, obra_id, ligante_id, numero, data_nf, quantidade_t)
    select tenant_id, id, '${liganteId}', '${numeroMao}', date '2026-12-15', 30.5 from public.obra where id = '${campo.ids.obra}'`);
  await abrir(g, "/nfe/importar");
  await g.locator("input[type=file]").setInputFiles({
    name: `nota-${numeroMao}.xml`,
    mimeType: "text/xml",
    buffer: Buffer.from(xmlExemplo(numeroMao, "30.5000", "3000.0000000000"), "utf8"),
  });
  const completar = g.getByTestId("nfe-linha");
  await expect(completar, "Esperava a nota digitada à mão marcada como repetida.").toHaveAttribute("data-situacao", "repetida", { timeout: 60_000 });
  await completar.getByRole("button", { name: "Completar a nota" }).click();
  await expect(completar, "Esperava a nota completada e a linha gravada.").toHaveAttribute("data-situacao", "gravada", { timeout: 60_000 });
  await completar.getByRole("link", { name: "Ver a nota" }).click();
  await expect(g.getByRole("heading", { name: `NF-e ${numeroMao}` })).toBeVisible({ timeout: 30_000 });
  await expect(g.getByTestId("nfe-detalhe-itens"), "A nota completada devia ganhar o item do arquivo.").toContainText("Cimento asfaltico de petroleo CAP 50/70");
  await expect(g.getByTestId("nfe-anexo-item")).toContainText(`nota-${numeroMao}.xml`);
  await gestor.ctx.close();

  // Leitor: sem o botão de envio; pelo endereço direto, o aviso de só consulta.
  const sessaoLeitor = await entrar(browser, leitor.email);
  const l = sessaoLeitor.page;
  await l.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(l, campo.obra);
  await abrir(l, "/nfe");
  await expect(l.getByTestId("nfe-data-table"), "O leitor devia ver a lista de notas.").toBeVisible({ timeout: 30_000 });
  await expect(l.getByTestId("nfe-enviar-arquivos"), 'O leitor não devia ver o botão "Enviar arquivos".').toHaveCount(0);
  await abrir(l, "/nfe/importar");
  await expect(l.getByTestId("so-consulta"), "Esperava o aviso de só consulta no endereço direto do envio.").toBeVisible({ timeout: 30_000 });
  await expect(l.locator("input[type=file]")).toHaveCount(0);
  await sessaoLeitor.ctx.close();

  // Fiscal da usina: sem acesso à tela de notas, como hoje (volta ao início com o aviso).
  const sessaoFiscal = await entrar(browser, campo.fiscal!.email);
  const f = sessaoFiscal.page;
  await f.setViewportSize({ width: 1280, height: 900 });
  await entrarNaObra(f, campo.obra);
  for (const tela of ["/nfe", "/nfe/importar"]) {
    await f.goto(tela);
    await expect(f, `${tela} pelo endereço devia voltar ao início para o fiscal da usina.`).toHaveURL(/\/home/, { timeout: 30_000 });
    await expect(f.locator("[data-aviso-sem-acesso-tela]")).toContainText(SEM_ACESSO);
  }
  await sessaoFiscal.ctx.close();
});
