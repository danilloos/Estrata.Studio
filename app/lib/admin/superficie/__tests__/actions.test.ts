import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  autorizar: vi.fn(),
  rpc: vi.fn(),
  revalidatePath: vi.fn(),
  logError: vi.fn(),
  adminClient: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  autorizar: () => m.autorizar(),
  podeAdministrar: (ctx: { isTenantAdmin?: boolean; isPlatformAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin || ctx?.isPlatformAdmin),
  podeAdministrarCliente: (ctx: { isTenantAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin),
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => m.adminClient() }));
vi.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => m.revalidatePath(...a) }));
vi.mock("@/lib/logger", () => ({ logger: { error: (...a: unknown[]) => m.logError(...a), warn: vi.fn() } }));

import { descartarArquivoAction } from "../actions";

const ARQ = "33333333-3333-3333-3333-333333333333";
const JUST = "Carga parada, arquivo trocado";

beforeEach(() => {
  vi.clearAllMocks();
  m.autorizar.mockResolvedValue({ isTenantAdmin: true, tenantId: "t" });
  m.rpc.mockResolvedValue({ data: { arquivo_id: ARQ, blocos_removidos: 3, pontos_removidos: 120 }, error: null });
});

describe("descartarArquivoAction", () => {
  it("sucesso: chama a função do banco com o cliente do usuário, manda a justificativa aparada e atualiza a tela", async () => {
    const r = await descartarArquivoAction(ARQ, `  ${JUST}  `);
    expect(r).toEqual({ ok: true, pontosRemovidos: 120 });
    expect(m.rpc).toHaveBeenCalledWith("superficie_arquivo_descartar", { p_arquivo: ARQ, p_justificativa: JUST });
    expect(m.revalidatePath).toHaveBeenCalledWith("/admin/superficies");
    expect(m.adminClient).not.toHaveBeenCalled();
  });

  it("quem não administra é recusado antes de qualquer chamada", async () => {
    m.autorizar.mockResolvedValue({ isTenantAdmin: false, tenantId: "t" });
    const r = await descartarArquivoAction(ARQ, JUST);
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("o administrador da plataforma que não administra o cliente é recusado antes de qualquer chamada", async () => {
    m.autorizar.mockResolvedValue({ isTenantAdmin: false, isPlatformAdmin: true, tenantId: "t" });
    const r = await descartarArquivoAction(ARQ, JUST);
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem sessão, recusa", async () => {
    m.autorizar.mockResolvedValue(null);
    expect((await descartarArquivoAction(ARQ, JUST)).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["curta", "abcd"],
    ["só espaços", "      "],
    ["vazia", ""],
    ["longa", "x".repeat(501)],
  ])("justificativa %s é recusada no servidor, sem chamar o banco", async (_n, texto) => {
    const r = await descartarArquivoAction(ARQ, texto);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/justificativa/i);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("justificativa de 5 e de 500 caracteres vale", async () => {
    expect((await descartarArquivoAction(ARQ, "abcde")).ok).toBe(true);
    expect((await descartarArquivoAction(ARQ, "x".repeat(500))).ok).toBe(true);
  });

  it("id que não é UUID é recusado", async () => {
    const r = await descartarArquivoAction("nao-e-uuid", JUST);
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("42501 vira a frase de falta de permissão", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Superfície fora do seu cliente ou da sua concessão." } });
    const r = await descartarArquivoAction(ARQ, JUST);
    expect(r).toEqual({ ok: false, error: "Sem permissão para descartar este arquivo." });
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });

  it("23514 mostra a mensagem do banco (arquivo completo, ou o freio de 15 minutos com a hora)", async () => {
    const msg = 'O arquivo "a.xml" tem envio recente (último lote em 25/12/2026 10:00): só quem o abriu o descarta antes de 15 minutos de parada. Outro administrador pode descartá-lo a partir de 25/12/2026 10:15.';
    m.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: msg } });
    const r = await descartarArquivoAction(ARQ, JUST);
    expect(r).toEqual({ ok: false, error: msg });
  });

  it.each([
    ["sem SQLSTATE, só o texto de check constraint", { message: 'new row violates check constraint "x_check" (detalhe interno)' }],
    ["SQLSTATE de referência (23503)", { code: "23503", message: "detalhe interno do banco" }],
    ["SQLSTATE de exclusão (23P01)", { code: "23P01", message: "detalhe interno do banco" }],
  ])("só o SQLSTATE 23514 devolve a mensagem do banco: %s cai na frase fixa", async (_n, err) => {
    m.rpc.mockResolvedValue({ data: null, error: err });
    const r = await descartarArquivoAction(ARQ, JUST);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Não foi possível descartar/);
    expect(r.error).not.toMatch(/detalhe interno/);
  });

  it.each(["22023", "22001", "XX000", "40001", "08006"])("SQLSTATE %s cai na frase genérica e vai para o registro", async (code) => {
    m.rpc.mockResolvedValue({ data: null, error: { code, message: "detalhe interno do banco" } });
    const r = await descartarArquivoAction(ARQ, JUST);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Não foi possível descartar/);
    expect(r.error).not.toMatch(/detalhe interno/);
    expect(m.logError).toHaveBeenCalled();
  });

  it("resposta sem contagem não derruba: pontos removidos viram zero", async () => {
    m.rpc.mockResolvedValue({ data: null, error: null });
    expect(await descartarArquivoAction(ARQ, JUST)).toEqual({ ok: true, pontosRemovidos: 0 });
  });
});
