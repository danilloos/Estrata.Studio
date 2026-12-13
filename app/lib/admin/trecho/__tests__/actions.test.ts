import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  confirmarLocalizacaoAction,
  definirObraPrincipalAction,
  dividirObraAction,
  recalcularTrechosAction,
  voltarAoAutomaticoAction,
  voltarParaProvisoriaAction,
} from "../actions";
import { NEGADO } from "../../_shared";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const isAdminMock = vi.fn();
const projetoMock = vi.fn();
const obraSelectMock = vi.fn();
const updateMock = vi.fn();
const updateResult = vi.fn();
const adminRpcMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => isAdminMock() }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        if (table === "projeto") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoMock() }) }) };
        }
        if (table === "obra") {
          return {
            select: () => ({ eq: () => ({ maybeSingle: () => obraSelectMock() }) }),
            update: (patch: unknown) => {
              updateMock(patch);
              return { eq: () => ({ select: () => updateResult() }) };
            },
          };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ rpc: adminRpcMock }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const ACESSO_ID = "55555555-5555-5555-5555-555555555555";

function comoAdmin() {
  getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
  rpcMock.mockResolvedValue({ data: false, error: null });
  isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
  projetoMock.mockResolvedValue({ data: { id: PROJETO_ID } });
}

beforeEach(() => {
  vi.clearAllMocks();
  comoAdmin();
});

describe("recalcularTrechosAction", () => {
  it("quem não é admin é recusado, sem chamar o banco", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    const r = await recalcularTrechosAction(PROJETO_ID);
    expect(r.ok).toBe(false);
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("concessão que a RLS não mostra é recusada", async () => {
    projetoMock.mockResolvedValue({ data: null });
    expect((await recalcularTrechosAction(PROJETO_ID)).ok).toBe(false);
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("chama a função pela conexão do dono e devolve as contagens", async () => {
    adminRpcMock.mockResolvedValue({ data: { trechos_homogeneos: 41, acessos_vinculados: 50 }, error: null });
    const r = await recalcularTrechosAction(PROJETO_ID);
    expect(adminRpcMock).toHaveBeenCalledWith("obra_hierarquia_recalcular", { p_projeto: PROJETO_ID });
    expect(r).toEqual({ ok: true, trechos: 41, acessos: 50 });
  });

  it("erro do banco vira frase", async () => {
    adminRpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await recalcularTrechosAction(PROJETO_ID);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Não foi possível recalcular/);
  });
});

describe("dividirObraAction", () => {
  beforeEach(() => obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, projeto_id: PROJETO_ID } }));

  it("quem não é admin é recusado", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await dividirObraAction(OBRA_ID)).ok).toBe(false);
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("obra invisível pela RLS é recusada", async () => {
    obraSelectMock.mockResolvedValue({ data: null });
    expect((await dividirObraAction(OBRA_ID)).ok).toBe(false);
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("divide e depois recalcula a hierarquia; devolve quantos pedaços", async () => {
    adminRpcMock.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === "obra_dividir_por_th"
          ? { data: [{ obra_id: OBRA_ID, resultado: "dividida", novas: ["a", "b", "c"] }], error: null }
          : { data: {}, error: null }
      )
    );
    const r = await dividirObraAction(OBRA_ID);
    expect(adminRpcMock).toHaveBeenCalledWith("obra_dividir_por_th", { p_obras: [OBRA_ID] });
    expect(adminRpcMock).toHaveBeenCalledWith("obra_hierarquia_recalcular", { p_projeto: PROJETO_ID });
    expect(r).toEqual({ ok: true, pedacos: 3 });
  });

  it("obra com dados lançados volta recusada, com o motivo em palavras", async () => {
    adminRpcMock.mockResolvedValue({
      data: [{ obra_id: OBRA_ID, resultado: "bloqueada:lancamentos:etapa_obra=2", novas: null }],
      error: null,
    });
    const r = await dividirObraAction(OBRA_ID);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("2 etapas da obra");
  });

  it("não atravessa e excluída da regra têm frase própria", async () => {
    adminRpcMock.mockResolvedValue({ data: [{ obra_id: OBRA_ID, resultado: "nao_atravessa", novas: null }], error: null });
    expect((await dividirObraAction(OBRA_ID)).error).toMatch(/não atravessa/);
    adminRpcMock.mockResolvedValue({ data: [{ obra_id: OBRA_ID, resultado: "excluida_da_regra", novas: null }], error: null });
    expect((await dividirObraAction(OBRA_ID)).error).toMatch(/inteira/);
  });

  it("erro do banco vira frase", async () => {
    adminRpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await dividirObraAction(OBRA_ID);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Não foi possível dividir/);
  });
});

describe("definirObraPrincipalAction", () => {
  it("quem não é admin é recusado", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await definirObraPrincipalAction(ACESSO_ID, OBRA_ID)).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("id malformado é recusado", async () => {
    expect((await definirObraPrincipalAction("x", OBRA_ID)).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("grava o vínculo e a marca de correção manual pela sessão do usuário", async () => {
    updateResult.mockResolvedValue({ data: [{ id: ACESSO_ID }], error: null });
    const r = await definirObraPrincipalAction(ACESSO_ID, OBRA_ID);
    expect(updateMock).toHaveBeenCalledWith({ obra_principal_id: OBRA_ID, obra_principal_manual: true });
    expect(r).toEqual({ ok: true });
  });

  it("recusa da trava do banco (23514) aparece em frase", async () => {
    updateResult.mockResolvedValue({ data: null, error: { code: "23514", message: "x" } });
    const r = await definirObraPrincipalAction(ACESSO_ID, OBRA_ID);
    expect(r.ok).toBe(false);
    expect(r.error).toBe("A obra principal precisa ser uma obra ativa que não seja acesso.");
  });

  it("nenhuma linha alterada (RLS) é recusa", async () => {
    updateResult.mockResolvedValue({ data: [], error: null });
    expect((await definirObraPrincipalAction(ACESSO_ID, OBRA_ID)).ok).toBe(false);
  });
});

describe("voltarAoAutomaticoAction", () => {
  beforeEach(() => obraSelectMock.mockResolvedValue({ data: { id: ACESSO_ID, projeto_id: PROJETO_ID } }));

  it("quem não é admin é recusado", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await voltarAoAutomaticoAction(ACESSO_ID)).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("tira a marca manual e recalcula os vínculos da concessão", async () => {
    updateResult.mockResolvedValue({ data: [{ id: ACESSO_ID }], error: null });
    adminRpcMock.mockResolvedValue({ data: 50, error: null });
    const r = await voltarAoAutomaticoAction(ACESSO_ID);
    expect(updateMock).toHaveBeenCalledWith({ obra_principal_manual: false });
    expect(adminRpcMock).toHaveBeenCalledWith("acesso_vincular", { p_projeto: PROJETO_ID });
    expect(r).toEqual({ ok: true });
  });

  it("se o recálculo falhar, avisa que a marca foi tirada mas falta recalcular", async () => {
    updateResult.mockResolvedValue({ data: [{ id: ACESSO_ID }], error: null });
    adminRpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await voltarAoAutomaticoAction(ACESSO_ID);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Recalcular a partir da malha/);
  });
});

describe("confirmarLocalizacaoAction (T-282)", () => {
  const dados = { estudo_data: "2020-03-12", estudo_ref: "  RT-045  " };

  it("quem não é admin é recusado, sem escrever", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await confirmarLocalizacaoAction(ACESSO_ID, dados)).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("id malformado é recusado", async () => {
    expect((await confirmarLocalizacaoAction("x", dados)).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("dados inválidos voltam com erro por campo, sem escrever", async () => {
    const r = await confirmarLocalizacaoAction(ACESSO_ID, { estudo_data: "2999-01-01", estudo_ref: "R" });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.estudo_data).toBe("A data do estudo de tráfego não pode ser futura.");
    expect(r.fieldErrors?.estudo_ref).toBeTruthy();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("grava só estado, data e referência pela sessão do usuário (quem e quando são do banco)", async () => {
    updateResult.mockResolvedValue({ data: [{ id: ACESSO_ID }], error: null });
    const r = await confirmarLocalizacaoAction(ACESSO_ID, dados);
    expect(updateMock).toHaveBeenCalledWith({
      localizacao_estado: "confirmada",
      localizacao_estudo_data: "2020-03-12",
      localizacao_estudo_ref: "RT-045",
    });
    expect(adminRpcMock).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: true });
  });

  it("nenhuma linha alterada (RLS) é recusa", async () => {
    updateResult.mockResolvedValue({ data: [], error: null });
    expect(await confirmarLocalizacaoAction(ACESSO_ID, dados)).toEqual(NEGADO);
  });

  it("erros do banco viram as frases da tela (42501 e 23514)", async () => {
    updateResult.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    expect((await confirmarLocalizacaoAction(ACESSO_ID, dados)).error).toBe(
      "Sem permissão para confirmar a localização deste acesso."
    );
    updateResult.mockResolvedValue({ data: null, error: { code: "23514", message: "x" } });
    expect((await confirmarLocalizacaoAction(ACESSO_ID, dados)).error).toBe(
      "Informe a data (até hoje) e a referência do estudo de tráfego."
    );
    updateResult.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect((await confirmarLocalizacaoAction(ACESSO_ID, dados)).error).toBe(
      "Não foi possível confirmar agora. Tente de novo; se persistir, contate o suporte."
    );
  });
});

describe("voltarParaProvisoriaAction (T-282)", () => {
  it("quem não é admin é recusado", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await voltarParaProvisoriaAction(ACESSO_ID)).ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("grava só o estado provisório (o banco limpa o resto e a auditoria guarda o anterior)", async () => {
    updateResult.mockResolvedValue({ data: [{ id: ACESSO_ID }], error: null });
    expect(await voltarParaProvisoriaAction(ACESSO_ID)).toEqual({ ok: true });
    expect(updateMock).toHaveBeenCalledWith({ localizacao_estado: "provisoria" });
  });

  it("nenhuma linha alterada é recusa; erro do banco vira frase", async () => {
    updateResult.mockResolvedValue({ data: [], error: null });
    expect(await voltarParaProvisoriaAction(ACESSO_ID)).toEqual(NEGADO);
    updateResult.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect((await voltarParaProvisoriaAction(ACESSO_ID)).error).toBe(
      "Não foi possível voltar para provisória agora. Tente de novo; se persistir, contate o suporte."
    );
  });
});
