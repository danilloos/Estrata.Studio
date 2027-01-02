import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
  contexto: vi.fn(),
  podeVerPreco: vi.fn(),
  autorizar: vi.fn(),
  getContrato: vi.fn(),
  obterContrato: vi.fn(),
  gravarContrato: vi.fn(),
  gravarPreco: vi.fn(),
  encerrar: vi.fn(),
  importarServicos: vi.fn(),
  ligarEmpresa: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  getActiveObraContext: h.contexto,
  podeVerPreco: h.podeVerPreco,
  podeAdministrarCliente: (ctx: { isTenantAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin),
  autorizar: h.autorizar,
  podeAdministrar: (ctx: { isTenantAdmin?: boolean; isPlatformAdmin?: boolean } | null) => Boolean(ctx && (ctx.isTenantAdmin || ctx.isPlatformAdmin)),
}));
vi.mock("../queries", () => ({
  getContrato: h.getContrato,
  obterContrato: h.obterContrato,
  gravarContrato: h.gravarContrato,
  gravarPreco: h.gravarPreco,
  encerrarContrato: h.encerrar,
  importarServicos: h.importarServicos,
  ligarEmpresa: h.ligarEmpresa,
}));

import {
  analisarServicosAction,
  encerrarContratoAction,
  importarServicosAction,
  ligarEmpresaAction,
  novoPrecoAction,
  salvarContratoAction,
  salvarServicoAction,
} from "../actions";

const SEM_PERMISSAO = "Só quem administra o cliente ou gere a concessão altera contratos e preços.";
const PROJETO = "00000000-0000-0000-0000-0000000000a1";
const CONTRATO = "00000000-0000-0000-0000-0000000000c1";
const SERVICO = "00000000-0000-0000-0000-0000000000e1";
const EMPRESA = "00000000-0000-0000-0000-0000000000f1";
const PESSOA = "00000000-0000-0000-0000-0000000000b1";

function form(o: Record<string, string | File>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
}

async function planilha(linhas: (string | number | null)[][]): Promise<File> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Servicos");
  ws.addRow(["codigo", "descricao", "unidade", "quantidade", "preco"]);
  for (const l of linhas) ws.addRow(l);
  return new File([new Uint8Array(await wb.xlsx.writeBuffer())], "servicos.xlsx");
}

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.contexto.mockResolvedValue({ obraId: "o1", projetoId: PROJETO });
  h.podeVerPreco.mockResolvedValue(true);
  h.autorizar.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: true, isPlatformAdmin: false });
  h.getContrato.mockResolvedValue({ id: CONTRATO, projeto_id: PROJETO, encerrado_em: null });
  h.obterContrato.mockResolvedValue({ contrato: { id: CONTRATO, projeto_id: PROJETO, encerrado_em: null }, servicos: [] });
  h.gravarContrato.mockResolvedValue({ ok: true, id: CONTRATO });
  h.gravarPreco.mockResolvedValue({ ok: true });
  h.encerrar.mockResolvedValue({ ok: true });
  h.importarServicos.mockResolvedValue({ ok: true, criados: 1, precos: 1 });
  h.ligarEmpresa.mockResolvedValue({ ok: true });
});

const CONTRATO_FORM = () =>
  form({ numero: "TESTE-001", empresa: `empreiteira:${EMPRESA}`, vig_ini: "2027-01-01", vig_fim: "2027-12-31", data_base: "2027-01-01" });
const SERVICO_FORM = () =>
  form({ contratoId: CONTRATO, codigo: "S-01", descricao: "Serviço de teste", unidade: "m2", quantidade: "10,5", data_base: "2027-01-01", preco: "7,25" });
const PRECO_FORM = () => form({ contratoId: CONTRATO, servicoId: SERVICO, data_base: "2027-06-01", preco: "8" });
const ENCERRAR_FORM = () => form({ contratoId: CONTRATO, motivo: "Obra concluída" });

describe("ações de contrato: permissão antes do banco", () => {
  it("ação recusa papel sem permissão antes de gravar (a leitura do contrato sob RLS vem antes, para achar a concessão)", async () => {
    h.podeVerPreco.mockResolvedValue(false);
    const arquivo = await planilha([["S-01", "Serviço de teste", "m", 1, 2]]);
    const resultados = [
      await salvarContratoAction(CONTRATO_FORM()),
      await salvarContratoAction((() => { const f = CONTRATO_FORM(); f.set("id", CONTRATO); return f; })()),
      await salvarServicoAction(SERVICO_FORM()),
      await novoPrecoAction(PRECO_FORM()),
      await encerrarContratoAction(ENCERRAR_FORM()),
      await importarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo })),
      await analisarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo })),
    ];
    for (const r of resultados) expect(r).toEqual({ ok: false, error: SEM_PERMISSAO });
    for (const f of [h.gravarContrato, h.gravarPreco, h.encerrar, h.importarServicos]) expect(f).not.toHaveBeenCalled();
  });

  it("a concessão do contrato vem do banco, nunca do formulário nem da obra ativa", async () => {
    h.contexto.mockResolvedValue({ obraId: "o9", projetoId: "00000000-0000-0000-0000-0000000000ee" });
    const f = SERVICO_FORM();
    f.set("projetoId", "00000000-0000-0000-0000-0000000000ff");
    await salvarServicoAction(f);
    expect(h.podeVerPreco).toHaveBeenCalledWith(PROJETO);
    // Serviço novo e primeiro preço saem numa chamada só (função do banco, uma transação), com uma linha.
    expect(h.importarServicos).toHaveBeenCalledTimes(1);
    expect(h.importarServicos).toHaveBeenCalledWith(CONTRATO, "2027-01-01", [
      { codigo: "S-01", descricao: "Serviço de teste", unidade: "m2", quantidade: 10.5, preco: 7.25, aditivo: null },
    ]);
  });

  it("serviço que já existe no contrato é recusado ANTES do banco: nada é gravado", async () => {
    h.obterContrato.mockResolvedValue({
      contrato: { id: CONTRATO, projeto_id: PROJETO, encerrado_em: null },
      servicos: [{ id: SERVICO, codigo: "S-01", aditivo: null, unidade: "m2", precos: [] }],
    });
    const r = await salvarServicoAction(SERVICO_FORM());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/já existe serviço com este código/i);
    expect(h.importarServicos).not.toHaveBeenCalled();
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("mesmo código com outro aditivo não é o mesmo serviço: segue para o banco", async () => {
    h.obterContrato.mockResolvedValue({
      contrato: { id: CONTRATO, projeto_id: PROJETO, encerrado_em: null },
      servicos: [{ id: SERVICO, codigo: "S-01", aditivo: "Aditivo 1", unidade: "m2", precos: [] }],
    });
    const r = await salvarServicoAction(SERVICO_FORM());
    expect(r).toEqual({ ok: true });
    expect(h.importarServicos).toHaveBeenCalledTimes(1);
  });

  it("não consegui conferir se o serviço existe: recusa sem gravar", async () => {
    h.obterContrato.mockRejectedValue(new Error("falhou"));
    const r = await salvarServicoAction(SERVICO_FORM());
    expect(r.ok).toBe(false);
    expect(h.importarServicos).not.toHaveBeenCalled();
  });

  it("corrida: o banco devolve criados 0 (serviço surgiu no meio) e o preço FOI gravado: sucesso com aviso e tela atualizada", async () => {
    h.importarServicos.mockResolvedValue({ ok: true, criados: 0, precos: 1 });
    const r = await salvarServicoAction(SERVICO_FORM());
    expect(r.ok).toBe(true);
    expect(r.ok && r.aviso).toMatch(/já existia.*preço.*01\/01\/2027/i);
    expect(h.revalidate).toHaveBeenCalledWith(`/contratos/${CONTRATO}`);
  });

  it("erro do banco ao cadastrar serviço volta como frase", async () => {
    h.importarServicos.mockResolvedValue({ ok: false, error: "Já existe preço com esta data-base para o serviço S-01." });
    const r = await salvarServicoAction(SERVICO_FORM());
    expect(r).toEqual({ ok: false, error: "Já existe preço com esta data-base para o serviço S-01." });
  });

  it("contrato novo usa a concessão da obra ativa", async () => {
    const r = await salvarContratoAction(CONTRATO_FORM());
    expect(r).toEqual({ ok: true, id: CONTRATO });
    expect(h.podeVerPreco).toHaveBeenCalledWith(PROJETO);
    expect(h.gravarContrato).toHaveBeenCalledWith(
      PROJETO,
      expect.objectContaining({ numero: "TESTE-001", empreiteira_id: EMPRESA, usina_id: null, vig_ini: "2027-01-01", vig_fim: "2027-12-31" }),
      undefined
    );
  });

  it("contrato encerrado não recebe serviço nem preço", async () => {
    h.getContrato.mockResolvedValue({ id: CONTRATO, projeto_id: PROJETO, encerrado_em: "2027-02-01T10:00:00Z" });
    expect((await salvarServicoAction(SERVICO_FORM())).ok).toBe(false);
    expect((await novoPrecoAction(PRECO_FORM())).ok).toBe(false);
    expect(h.importarServicos).not.toHaveBeenCalled();
    expect(h.gravarPreco).not.toHaveBeenCalled();
  });

  it("campo inválido volta com o erro do campo e sem chamar o banco", async () => {
    const f = SERVICO_FORM();
    f.set("unidade", "km");
    f.set("preco", "0");
    const r = await salvarServicoAction(f);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.fieldErrors).toEqual(expect.objectContaining({ unidade: expect.any(String), preco: expect.any(String) }));
    expect(h.importarServicos).not.toHaveBeenCalled();
  });

  it("falha ao ler o contrato vira frase, sem gravar", async () => {
    h.getContrato.mockRejectedValue(new Error("getContrato"));
    const r = await novoPrecoAction(PRECO_FORM());
    expect(r.ok).toBe(false);
    expect(h.gravarPreco).not.toHaveBeenCalled();
  });
});

describe("importação de serviços por planilha", () => {
  it("importação com problema não chama o banco", async () => {
    const arquivo = await planilha([["S-01", "Serviço de teste", "km", 1, 2]]);
    const r = await importarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problemas?.map((p) => p.linha)).toEqual([2]);
    expect(h.importarServicos).not.toHaveBeenCalled();
  });

  it("planilha boa grava tudo numa chamada só, com a data-base informada", async () => {
    const arquivo = await planilha([
      ["S-01", "Serviço de teste um", "m2", 10, 5],
      ["S-02", "Serviço de teste dois", "t", 3, 9.5],
    ]);
    const r = await importarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo }));
    expect(r).toEqual({ ok: true, criados: 1, precos: 1 });
    expect(h.importarServicos).toHaveBeenCalledTimes(1);
    const [id, dataBase, linhas] = h.importarServicos.mock.calls[0];
    expect([id, dataBase]).toEqual([CONTRATO, "2027-01-01"]);
    expect(linhas).toEqual([
      { codigo: "S-01", descricao: "Serviço de teste um", unidade: "m2", quantidade: 10, preco: 5, aditivo: null },
      { codigo: "S-02", descricao: "Serviço de teste dois", unidade: "t", quantidade: 3, preco: 9.5, aditivo: null },
    ]);
  });

  it("data-base ausente ou inválida não chama o banco", async () => {
    const arquivo = await planilha([["S-01", "Serviço de teste", "m", 1, 2]]);
    const r = await importarServicosAction(form({ contratoId: CONTRATO, dataBase: "31/12/2027", arquivo }));
    expect(r.ok).toBe(false);
    expect(h.importarServicos).not.toHaveBeenCalled();
  });

  it("conferir conta os serviços novos e os preços novos e não grava", async () => {
    h.obterContrato.mockResolvedValue({
      contrato: { id: CONTRATO, projeto_id: PROJETO, encerrado_em: null },
      servicos: [{ id: SERVICO, codigo: "S-01", aditivo: null, unidade: "m2", precos: [{ data_base: "2026-01-01", preco: 4 }] }],
    });
    const arquivo = await planilha([
      ["S-01", "Serviço de teste um", "m2", 10, 5],
      ["S-02", "Serviço de teste dois", "t", 3, 9.5],
    ]);
    const r = await analisarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo }));
    expect(r).toEqual({ ok: true, novos: 1, precos: 2, problemas: [] });
    expect(h.importarServicos).not.toHaveBeenCalled();
  });

  it("conferir avisa, com a linha, o preço que já existe na data-base e a unidade diferente da cadastrada", async () => {
    h.obterContrato.mockResolvedValue({
      contrato: { id: CONTRATO, projeto_id: PROJETO, encerrado_em: null },
      servicos: [
        { id: SERVICO, codigo: "S-01", aditivo: null, unidade: "m2", precos: [{ data_base: "2027-01-01", preco: 4 }] },
        { id: "s2", codigo: "S-02", aditivo: null, unidade: "t", precos: [] },
      ],
    });
    const arquivo = await planilha([
      ["S-01", "Serviço de teste um", "m2", 10, 5],
      ["S-02", "Serviço de teste dois", "m3", 3, 9.5],
    ]);
    const r = await analisarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo }));
    expect(r.ok).toBe(true);
    const problemas = r.ok ? r.problemas : [];
    expect(problemas.map((p) => p.linha)).toEqual([2, 3]);
    expect(problemas[0].mensagem).toMatch(/já existe preço com esta data-base/i);
    expect(problemas[1].mensagem).toMatch(/unidade/i);
  });

  it("erro do banco na importação volta como frase, com o serviço citado", async () => {
    h.importarServicos.mockResolvedValue({ ok: false, error: "Já existe preço com esta data-base para o serviço S-01." });
    const arquivo = await planilha([["S-01", "Serviço de teste", "m", 1, 2]]);
    const r = await importarServicosAction(form({ contratoId: CONTRATO, dataBase: "2027-01-01", arquivo }));
    expect(r).toEqual({ ok: false, error: "Já existe preço com esta data-base para o serviço S-01." });
  });
});

describe("ligar a pessoa a uma empresa", () => {
  it("administrador liga a pessoa a uma empresa na tela de usuários", async () => {
    const r = await ligarEmpresaAction(PESSOA, `usina:${EMPRESA}`);
    expect(r).toEqual({ ok: true });
    expect(h.ligarEmpresa).toHaveBeenCalledWith(PESSOA, { tipo: "usina", id: EMPRESA });
  });

  it("escolher 'sem empresa' desliga o vínculo", async () => {
    await ligarEmpresaAction(PESSOA, "");
    expect(h.ligarEmpresa).toHaveBeenCalledWith(PESSOA, null);
  });

  it("quem não administra o cliente é recusado antes do banco", async () => {
    h.autorizar.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false });
    const r = await ligarEmpresaAction(PESSOA, `usina:${EMPRESA}`);
    expect(r.ok).toBe(false);
    expect(h.ligarEmpresa).not.toHaveBeenCalled();
  });

  // M-7: o banco confere `is_tenant_admin()`; a ação usa a mesma função do botão e recusa o administrador da plataforma antes.
  it("administrador da plataforma (que não é admin do cliente) é recusado antes do banco", async () => {
    h.autorizar.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: true });
    const r = await ligarEmpresaAction(PESSOA, `usina:${EMPRESA}`);
    expect(r.ok).toBe(false);
    expect(h.ligarEmpresa).not.toHaveBeenCalled();
  });

  it("valor de empresa malformado é recusado", async () => {
    const r = await ligarEmpresaAction(PESSOA, "fornecedor:abc");
    expect(r.ok).toBe(false);
    expect(h.ligarEmpresa).not.toHaveBeenCalled();
  });
});
