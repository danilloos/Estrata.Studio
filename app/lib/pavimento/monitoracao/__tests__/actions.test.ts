import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
  contexto: vi.fn(),
  podeEscreverConcessao: vi.fn(),
  autorizar: vi.fn(),
  getCampanha: vi.fn(),
  getCarga: vi.fn(),
  criarCampanha: vi.fn(),
  salvarLimite: vi.fn(),
  cancelarCarga: vi.fn(),
  analisarCarga: vi.fn(),
  gravarCarga: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));
vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  getActiveObraContext: h.contexto,
  podeEscreverConcessao: h.podeEscreverConcessao,
  autorizar: h.autorizar,
  // Mesma regra de `lib/auth.ts`: só o administrador do cliente; o da plataforma não vale.
  podeAdministrarCliente: (ctx: { isTenantAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin),
  SO_CONSULTA: "Seu papel nesta obra é só de consulta. Peça a um gestor para fazer a alteração.",
}));
vi.mock("../queries", () => ({
  getCampanha: h.getCampanha,
  getCarga: h.getCarga,
  criarCampanha: h.criarCampanha,
  salvarLimite: h.salvarLimite,
  cancelarCarga: h.cancelarCarga,
}));
vi.mock("../importar", () => ({ analisarCarga: h.analisarCarga, gravarCarga: h.gravarCarga }));

import {
  analisarCargaAction,
  cancelarCargaAction,
  criarCampanhaAction,
  gravarCargaAction,
  salvarLimiteAction,
} from "../actions";

const SO_CONSULTA = "Seu papel nesta obra é só de consulta. Peça a um gestor para fazer a alteração.";
const CAMPANHA = "00000000-0000-0000-0000-0000000000c1";
const CARGA = "00000000-0000-0000-0000-0000000000d1";
const DO_BANCO = "00000000-0000-0000-0000-0000000000a1";
const DO_FORM = "00000000-0000-0000-0000-0000000000b2";
const HASH = "a".repeat(64);

function form(o: Record<string, string | File>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
}
const arquivo = (bytes = "conteudo") => new File([bytes], "levantamento.xlsx");

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.contexto.mockResolvedValue({ obraId: "o1", projetoId: DO_BANCO });
  h.podeEscreverConcessao.mockResolvedValue(true);
  h.autorizar.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: true, isPlatformAdmin: false });
  h.getCampanha.mockResolvedValue({ id: CAMPANHA, projeto_id: DO_BANCO });
  h.getCarga.mockResolvedValue({ id: CARGA, projeto_id: DO_BANCO, campanha_id: CAMPANHA, cancelado_em: null });
  h.criarCampanha.mockResolvedValue({ ok: true, id: CAMPANHA });
  h.salvarLimite.mockResolvedValue({ ok: true, id: "l1" });
  h.cancelarCarga.mockResolvedValue({ ok: true });
  h.analisarCarga.mockResolvedValue({ ok: true, hash: HASH, formato: "padrao", segmentos: 1, porParametro: { IRI: 1 }, semLeitura: 0, porKmEscrito: 0, problemas: [], abasPuladas: [] });
  h.gravarCarga.mockResolvedValue({ ok: true, cargaId: CARGA });
});

const CAMPANHA_FORM = () => form({ nome: "Campanha 1" });
const ANALISAR_FORM = () => form({ campanhaId: CAMPANHA, referencia: "SNV", arquivo: arquivo() });
const GRAVAR_FORM = () => form({ campanhaId: CAMPANHA, referencia: "SNV", hash: HASH, arquivo: arquivo() });
const CANCELAR_FORM = () => form({ cargaId: CARGA, motivo: "Arquivo errado" });
const LIMITE_FORM = () =>
  form({ parametro: "IRI", pista: "principal", base_m: "200", valor: "3,5", sentido_limite: "maximo", papel: "contratual", vig_ini: "2026-01-01" });

describe("quem não pode escrever na concessão é recusado", () => {
  beforeEach(() => h.podeEscreverConcessao.mockResolvedValue(false));

  it("criarCampanhaAction", async () => {
    expect(await criarCampanhaAction(CAMPANHA_FORM())).toEqual({ ok: false, error: SO_CONSULTA });
    expect(h.criarCampanha).not.toHaveBeenCalled();
  });
  it("analisarCargaAction", async () => {
    expect(await analisarCargaAction(ANALISAR_FORM())).toEqual({ ok: false, error: SO_CONSULTA });
    expect(h.analisarCarga).not.toHaveBeenCalled();
  });
  it("gravarCargaAction", async () => {
    expect(await gravarCargaAction(GRAVAR_FORM())).toEqual({ ok: false, error: SO_CONSULTA });
    expect(h.gravarCarga).not.toHaveBeenCalled();
  });
  it("cancelarCargaAction", async () => {
    expect(await cancelarCargaAction(CANCELAR_FORM())).toEqual({ ok: false, error: SO_CONSULTA });
    expect(h.cancelarCarga).not.toHaveBeenCalled();
  });
});

describe("limite é só de quem administra", () => {
  it("recusa quem não é administrador do cliente", async () => {
    h.autorizar.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false });
    const r = await salvarLimiteAction(LIMITE_FORM());
    expect(r.ok).toBe(false);
    expect(h.salvarLimite).not.toHaveBeenCalled();
  });

  it("recusa o administrador da plataforma que não é administrador do cliente, antes de tocar o banco", async () => {
    h.autorizar.mockResolvedValue({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: true });
    const r = await salvarLimiteAction(LIMITE_FORM());
    expect(r).toEqual({ ok: false, error: "Só o administrador do cliente salva limites." });
    expect(h.contexto).not.toHaveBeenCalled();
    expect(h.salvarLimite).not.toHaveBeenCalled();
  });

  it("recusa sessão sem contexto de autorização", async () => {
    h.autorizar.mockResolvedValue(null);
    expect((await salvarLimiteAction(LIMITE_FORM())).ok).toBe(false);
    expect(h.salvarLimite).not.toHaveBeenCalled();
  });

  it("grava com a concessão da obra ativa e o número em pt-BR", async () => {
    const r = await salvarLimiteAction(LIMITE_FORM());
    expect(r.ok).toBe(true);
    expect(h.salvarLimite).toHaveBeenCalledWith(DO_BANCO, expect.objectContaining({ parametro: "IRI", base_m: 200, valor: 3.5, papel: "contratual" }), undefined);
  });

  it("recusa valor fora da lista antes de gravar", async () => {
    const f = LIMITE_FORM();
    f.set("parametro", "XYZ");
    const r = await salvarLimiteAction(f);
    expect(r.ok).toBe(false);
    expect(h.salvarLimite).not.toHaveBeenCalled();
  });
});

describe("a concessão vem do banco, não do formulário", () => {
  it("analisar usa a concessão da campanha lida no banco", async () => {
    const f = ANALISAR_FORM();
    f.set("projetoId", DO_FORM);
    const r = await analisarCargaAction(f);
    expect(r.ok).toBe(true);
    expect(h.getCampanha).toHaveBeenCalledWith(CAMPANHA);
    expect(h.podeEscreverConcessao).toHaveBeenCalledWith(DO_BANCO);
    expect(h.analisarCarga).toHaveBeenCalledWith(DO_BANCO, "SNV", expect.any(Buffer), "levantamento.xlsx");
  });

  it("gravar usa a concessão da campanha lida no banco", async () => {
    const f = GRAVAR_FORM();
    f.set("projetoId", DO_FORM);
    const r = await gravarCargaAction(f);
    expect(r).toEqual({ ok: true, cargaId: CARGA });
    expect(h.podeEscreverConcessao).toHaveBeenCalledWith(DO_BANCO);
    expect(h.gravarCarga).toHaveBeenCalledWith(CAMPANHA, DO_BANCO, "SNV", expect.any(Buffer), "levantamento.xlsx", HASH);
    expect(h.revalidate).toHaveBeenCalled();
  });

  it("cancelar usa a concessão da carga lida no banco", async () => {
    const f = CANCELAR_FORM();
    f.set("projetoId", DO_FORM);
    expect((await cancelarCargaAction(f)).ok).toBe(true);
    expect(h.podeEscreverConcessao).toHaveBeenCalledWith(DO_BANCO);
    expect(h.cancelarCarga).toHaveBeenCalledWith(CARGA, "Arquivo errado");
  });

  it("criar campanha usa a concessão da obra ativa, ignorando o formulário", async () => {
    const f = CAMPANHA_FORM();
    f.set("projetoId", DO_FORM);
    expect((await criarCampanhaAction(f)).ok).toBe(true);
    expect(h.podeEscreverConcessao).toHaveBeenCalledWith(DO_BANCO);
    expect(h.criarCampanha).toHaveBeenCalledWith(DO_BANCO, expect.objectContaining({ nome: "Campanha 1" }));
  });

  it("campanha que o banco não devolve: recusa sem analisar nem gravar", async () => {
    h.getCampanha.mockResolvedValue(null);
    expect((await analisarCargaAction(ANALISAR_FORM())).ok).toBe(false);
    expect((await gravarCargaAction(GRAVAR_FORM())).ok).toBe(false);
    expect(h.analisarCarga).not.toHaveBeenCalled();
    expect(h.gravarCarga).not.toHaveBeenCalled();
  });

  it("carga que o banco não devolve: recusa sem cancelar", async () => {
    h.getCarga.mockResolvedValue(null);
    expect((await cancelarCargaAction(CANCELAR_FORM())).ok).toBe(false);
    expect(h.cancelarCarga).not.toHaveBeenCalled();
  });
});

describe("validação do formulário", () => {
  it("criar campanha: nome vazio devolve erro de campo e não grava", async () => {
    const r = await criarCampanhaAction(form({ nome: "   " }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { nome: expect.any(String) } });
    expect(h.criarCampanha).not.toHaveBeenCalled();
  });

  it("criar campanha: período invertido é recusado", async () => {
    const r = await criarCampanhaAction(form({ nome: "C", data_ini: "2026-05-02", data_fim: "2026-05-01" }));
    expect(r.ok).toBe(false);
    expect(h.criarCampanha).not.toHaveBeenCalled();
  });

  it("analisar e gravar: arquivo ausente, referência inválida e hash ausente", async () => {
    expect((await analisarCargaAction(form({ campanhaId: CAMPANHA, referencia: "SNV" }))).ok).toBe(false);
    expect((await analisarCargaAction(form({ campanhaId: CAMPANHA, referencia: "XXX", arquivo: arquivo() }))).ok).toBe(false);
    expect((await gravarCargaAction(form({ campanhaId: CAMPANHA, referencia: "SNV", arquivo: arquivo() }))).ok).toBe(false);
    expect(h.analisarCarga).not.toHaveBeenCalled();
    expect(h.gravarCarga).not.toHaveBeenCalled();
  });

  it("analisar: arquivo acima de 10 MB é recusado sem ler a campanha", async () => {
    const grande = new File([new Uint8Array(10 * 1024 * 1024 + 1)], "grande.xlsx");
    expect((await analisarCargaAction(form({ campanhaId: CAMPANHA, referencia: "SNV", arquivo: grande }))).ok).toBe(false);
    expect(h.analisarCarga).not.toHaveBeenCalled();
  });

  it("cancelar: motivo vazio é recusado", async () => {
    expect((await cancelarCargaAction(form({ cargaId: CARGA, motivo: " " }))).ok).toBe(false);
    expect(h.cancelarCarga).not.toHaveBeenCalled();
  });
});

describe("resultado", () => {
  it("analisar devolve a prévia com o nome do arquivo", async () => {
    const r = await analisarCargaAction(ANALISAR_FORM());
    expect(r).toMatchObject({ ok: true, arquivo: "levantamento.xlsx", hash: HASH, segmentos: 1 });
  });

  it("analisar repassa a recusa da análise", async () => {
    h.analisarCarga.mockResolvedValue({ ok: false, error: "O arquivo está vazio." });
    expect(await analisarCargaAction(ANALISAR_FORM())).toEqual({ ok: false, error: "O arquivo está vazio." });
  });

  it("gravar repassa a recusa da gravação e não atualiza a tela", async () => {
    h.gravarCarga.mockResolvedValue({ ok: false, error: "O arquivo mudou depois da conferência. Confira de novo." });
    expect(await gravarCargaAction(GRAVAR_FORM())).toEqual({ ok: false, error: "O arquivo mudou depois da conferência. Confira de novo." });
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});
