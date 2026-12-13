import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeHabilitarEmpreiteira: vi.fn(),
  habilitarEmpreiteira: vi.fn(),
  atualizarHabilitacao: vi.fn(),
  encerrarHabilitacao: vi.fn(),
  getHabilitacao: vi.fn(),
  lerEmpreiteira: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u-1" }),
  podeHabilitarEmpreiteira: h.podeHabilitarEmpreiteira,
}));
vi.mock("../habilitacao_queries", () => ({
  habilitarEmpreiteira: h.habilitarEmpreiteira,
  atualizarHabilitacao: h.atualizarHabilitacao,
  encerrarHabilitacao: h.encerrarHabilitacao,
  getHabilitacao: h.getHabilitacao,
}));

vi.mock("../queries", () => ({ lerEmpreiteira: h.lerEmpreiteira }));

import { habilitarEmpreiteiraAction, atualizarHabilitacaoAction, encerrarHabilitacaoAction } from "../habilitacao_actions";

const EMP = "22222222-2222-4222-8222-222222222222";
const OBRA = "11111111-1111-4111-8111-111111111111";
const HAB = "33333333-3333-4333-8333-333333333333";
function form(campos: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}
const ok = { empreiteira_id: EMP, obra_id: OBRA, data_inicio: "2026-12-01", contrato_numero: "CT-1" };

beforeEach(() => {
  vi.clearAllMocks();
  h.podeHabilitarEmpreiteira.mockResolvedValue(true);
  h.habilitarEmpreiteira.mockResolvedValue({ id: HAB });
  h.atualizarHabilitacao.mockResolvedValue({ ok: true });
  h.encerrarHabilitacao.mockResolvedValue({ ok: true });
  h.getHabilitacao.mockResolvedValue({ id: HAB, obra_id: OBRA, empreiteira_id: EMP });
  h.lerEmpreiteira.mockResolvedValue({ ok: true, empreiteira: { id: EMP, nome: "Alfa" } });
});

describe("habilitarEmpreiteiraAction (SEC-5.4: mesma função do botão)", () => {
  it("confere podeHabilitarEmpreiteira(obra) ANTES de gravar", async () => {
    h.podeHabilitarEmpreiteira.mockResolvedValue(false);
    const r = await habilitarEmpreiteiraAction(null, form(ok));
    expect(r).toMatchObject({ ok: false });
    expect(h.podeHabilitarEmpreiteira).toHaveBeenCalledWith(OBRA);
    expect(h.habilitarEmpreiteira).not.toHaveBeenCalled();
  });
  it("a empreiteira tem de ser do cliente (RLS esconde a de outro): senão não grava", async () => {
    h.lerEmpreiteira.mockResolvedValue({ ok: true, empreiteira: null });
    const r = await habilitarEmpreiteiraAction(null, form(ok));
    expect(r).toEqual({ ok: false, error: "Empreiteira não encontrada neste cliente." });
    expect(h.lerEmpreiteira).toHaveBeenCalledWith(EMP);
    expect(h.habilitarEmpreiteira).not.toHaveBeenCalled();
  });
  it("erro AO LER a empreiteira não vira 'não encontrada': devolve falha genérica e não grava", async () => {
    h.lerEmpreiteira.mockResolvedValue({ ok: false });
    const r = await habilitarEmpreiteiraAction(null, form(ok));
    expect(r).toEqual({ ok: false, error: "Falha ao conferir a empreiteira. Tente de novo." });
    expect(h.habilitarEmpreiteira).not.toHaveBeenCalled();
  });
  it("início obrigatório e fim não pode ser antes do início", async () => {
    expect(await habilitarEmpreiteiraAction(null, form({ ...ok, data_inicio: "" }))).toMatchObject({
      ok: false, fieldErrors: { data_inicio: expect.any(String) },
    });
    expect(await habilitarEmpreiteiraAction(null, form({ ...ok, data_fim: "2026-11-01" }))).toMatchObject({
      ok: false, fieldErrors: { data_fim: expect.any(String) },
    });
    expect(h.habilitarEmpreiteira).not.toHaveBeenCalled();
  });
  it("grava com a empreiteira e devolve o id", async () => {
    const r = await habilitarEmpreiteiraAction(null, form(ok));
    expect(r).toEqual({ ok: true, id: HAB });
    expect(h.habilitarEmpreiteira).toHaveBeenCalledWith(EMP, expect.objectContaining({ obra_id: OBRA, data_inicio: "2026-12-01", contrato_numero: "CT-1" }));
  });
  it("vínculo repetido: devolve a frase de 'edite a vigência'", async () => {
    h.habilitarEmpreiteira.mockResolvedValue({ error: "Esta empreiteira já está habilitada nesta obra; edite a vigência." });
    const r = await habilitarEmpreiteiraAction(null, form(ok));
    expect(r).toEqual({ ok: false, error: "Esta empreiteira já está habilitada nesta obra; edite a vigência." });
  });
});

describe("atualizarHabilitacaoAction", () => {
  const upd = { habilitacao_id: HAB, obra_id: OBRA, data_inicio: "2026-12-02", data_fim: "2026-12-31" };
  it("a permissão vale para a obra GRAVADA na habilitação, não a que veio no formulário", async () => {
    h.getHabilitacao.mockResolvedValue({ id: HAB, obra_id: "obra-real", empreiteira_id: EMP });
    await atualizarHabilitacaoAction(null, form(upd));
    expect(h.podeHabilitarEmpreiteira).toHaveBeenCalledWith("obra-real");
  });
  it("sem permissão, não grava", async () => {
    h.podeHabilitarEmpreiteira.mockResolvedValue(false);
    expect(await atualizarHabilitacaoAction(null, form(upd))).toMatchObject({ ok: false });
    expect(h.atualizarHabilitacao).not.toHaveBeenCalled();
  });
  it("atualiza a vigência da mesma habilitação (não cria outra)", async () => {
    const r = await atualizarHabilitacaoAction(null, form(upd));
    expect(r).toEqual({ ok: true, id: HAB });
    expect(h.atualizarHabilitacao).toHaveBeenCalledWith(HAB, expect.objectContaining({ data_inicio: "2026-12-02", data_fim: "2026-12-31" }));
    expect(h.habilitarEmpreiteira).not.toHaveBeenCalled();
  });
  it("habilitação inexistente (RLS) é recusada", async () => {
    h.getHabilitacao.mockResolvedValue(null);
    expect(await atualizarHabilitacaoAction(null, form(upd))).toMatchObject({ ok: false });
    expect(h.atualizarHabilitacao).not.toHaveBeenCalled();
  });
});

describe("encerrarHabilitacaoAction", () => {
  it("sem permissão na obra da habilitação, não encerra", async () => {
    h.podeHabilitarEmpreiteira.mockResolvedValue(false);
    expect(await encerrarHabilitacaoAction(HAB)).toMatchObject({ ok: false });
    expect(h.encerrarHabilitacao).not.toHaveBeenCalled();
  });
  it("encerra e confere a obra gravada", async () => {
    expect(await encerrarHabilitacaoAction(HAB)).toEqual({ ok: true, id: HAB });
    expect(h.podeHabilitarEmpreiteira).toHaveBeenCalledWith(OBRA);
    expect(h.encerrarHabilitacao).toHaveBeenCalledWith(HAB);
  });
});
