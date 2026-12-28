import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  criarObraAction,
  recalcularNomesObrasAction,
  restaurarNomeAutomaticoAction,
  salvarObraAction,
} from "../obra/actions";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const projetoSelectMock = vi.fn();
const obraSelectMock = vi.fn();
const insertMock = vi.fn();
const updateEqMock = vi.fn();
const updateMock = vi.fn();
const adminRpcMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: rpcMock,
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { is_tenant_admin: true } }) }) }) };
        }
        if (table === "tenant") {
          return { select: () => ({ maybeSingle: () => Promise.resolve({ data: { id: TENANT_ID } }) }) };
        }
        if (table === "projeto") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoSelectMock() }) }) };
        }
        if (table === "obra") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => obraSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    rpc: adminRpcMock,
    from: () => ({
      insert: insertMock,
      update: (patch: unknown) => {
        updateMock(patch);
        return { eq: updateEqMock };
      },
    }),
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";

describe("criarObraAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    insertMock.mockResolvedValue({ error: null });
  });

  it("rejeita sem usuário autenticado", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const result = await criarObraAction({ nome: "Obra X", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rejeita dados inválidos (nome curto)", async () => {
    const result = await criarObraAction({ nome: "A", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.nome).toBeDefined();
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("rejeita quando o projeto não pertence ao tenant efetivo", async () => {
    projetoSelectMock.mockResolvedValue({ data: null });
    const result = await criarObraAction({ nome: "Obra X", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(false);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("cria a obra no projeto e tenant validados", async () => {
    const result = await criarObraAction({ nome: "Obra X", codigo: "OX-01", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(true);
    expect(insertMock).toHaveBeenCalledWith({
      tenant_id: TENANT_ID,
      projeto_id: PROJETO_ID,
      nome: "Obra X",
      codigo: "OX-01",
      status: "ativo",
      // T-166: obra criada sem lote grava o vínculo nulo explicitamente.
      lote_concessao_id: null,
    });
  });

  it("traduz violação de unicidade de código em erro de campo", async () => {
    insertMock.mockResolvedValue({ error: { code: "23505" } });
    const result = await criarObraAction({ nome: "Obra X", codigo: "OX-01", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.codigo).toMatch(/já em uso/);
  });

  it("contrato informado entra na criação (aparado); sem contrato a chave não vai", async () => {
    await criarObraAction({ nome: "Obra X", codigo: "", projeto_id: PROJETO_ID, status: "ativo", contrato: "  CT-9/2026 " });
    expect(insertMock.mock.calls[0][0].contrato).toBe("CT-9/2026");
    insertMock.mockClear();
    await criarObraAction({ nome: "Obra X", codigo: "", projeto_id: PROJETO_ID, status: "ativo", contrato: "" });
    expect(insertMock.mock.calls[0][0]).not.toHaveProperty("contrato");
  });

  it("contrato com mais de 120 caracteres é recusado com erro de campo", async () => {
    const result = await criarObraAction({ nome: "Obra X", codigo: "", projeto_id: PROJETO_ID, status: "ativo", contrato: "x".repeat(121) });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.contrato).toBeDefined();
    expect(insertMock).not.toHaveBeenCalled();
  });
});

describe("salvarObraAction — contrato da obra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    // Nome igual ao enviado: a action não renomeia nem chama a malha, e o teste olha só o contrato.
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Obra Y", nome_base: "Obra Y" } });
    updateEqMock.mockResolvedValue({ error: null });
    adminRpcMock.mockResolvedValue({ data: null, error: null });
  });
  const base ={ nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "ativo" };

  it("grava o contrato aparado", async () => {
    await salvarObraAction(OBRA_ID, { ...base, contrato: " CT-9/2026 " });
    expect(updateMock.mock.calls[0][0].contrato).toBe("CT-9/2026");
  });

  it("contrato vazio limpa (grava nulo)", async () => {
    await salvarObraAction(OBRA_ID, { ...base, contrato: "" });
    expect(updateMock.mock.calls[0][0]).toHaveProperty("contrato", null);
  });

  it("contrato ausente no envio não toca na coluna", async () => {
    await salvarObraAction(OBRA_ID, base);
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("contrato");
  });

  it("contrato longo demais é recusado e nada é gravado", async () => {
    const r = await salvarObraAction(OBRA_ID, { ...base, contrato: "x".repeat(121) });
    expect(r.ok).toBe(false);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("salvarObraAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID } });
    updateEqMock.mockResolvedValue({ error: null });
    adminRpcMock.mockResolvedValue({ data: null, error: null });
  });

  it("rejeita quando a obra alvo não existe (id forjado)", async () => {
    obraSelectMock.mockResolvedValue({ data: null });
    const result = await salvarObraAction(OBRA_ID, { nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(false);
    expect(updateEqMock).not.toHaveBeenCalled();
  });

  it("salva os campos validados", async () => {
    const result = await salvarObraAction(OBRA_ID, { nome: "Obra Y", codigo: "OY-02", projeto_id: PROJETO_ID, status: "pausado" });
    expect(result.ok).toBe(true);
    expect(updateEqMock).toHaveBeenCalledWith("id", OBRA_ID);
  });

  it("T-208: nome diferente do atual desliga a renomeação automática", async () => {
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Z01 · TH20 · Salvador" } });
    await salvarObraAction(OBRA_ID, { nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ nome: "Obra Y", nome_automatico: false }));
  });

  it("T-208: nome igual ao atual não toca a coluna nome_automatico", async () => {
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Obra Y" } });
    await salvarObraAction(OBRA_ID, { nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "pausado" });
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("nome_automatico");
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("nome");
  });

  it("T-210: editar o nome grava nome_base sem prefixo e o nome com o prefixo da malha", async () => {
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Z06 · TH21 · Duplicação", nome_base: null } });
    adminRpcMock.mockResolvedValue({ data: "Z06 · TH21 · P2 - Teofilândia", error: null });
    await salvarObraAction(OBRA_ID, { nome: "P2 - Teofilândia", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(updateMock).toHaveBeenNthCalledWith(1,
      expect.objectContaining({ nome: "P2 - Teofilândia", nome_base: "P2 - Teofilândia", nome_automatico: false }));
    expect(adminRpcMock).toHaveBeenCalledWith("obra_nome_padrao", { p_obra: OBRA_ID });
    expect(updateMock).toHaveBeenNthCalledWith(2, { nome: "Z06 · TH21 · P2 - Teofilândia" });
  });

  it("T-210: salvar obra manual sem mudar a parte digitada não regrava nome nem nome_base", async () => {
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Z06 · TH21 · P2", nome_base: "P2" } });
    await salvarObraAction(OBRA_ID, { nome: "P2", codigo: "", projeto_id: PROJETO_ID, status: "pausado" });
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("nome");
    expect(updateMock.mock.calls[0][0]).not.toHaveProperty("nome_base");
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("aceita latitude/longitude ausentes (obra sem coordenada)", async () => {
    const result = await salvarObraAction(OBRA_ID, { nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "ativo" });
    expect(result.ok).toBe(true);
  });

  it("aceita latitude/longitude ambas preenchidas", async () => {
    const result = await salvarObraAction(OBRA_ID, {
      nome: "Obra Y",
      codigo: "",
      projeto_id: PROJETO_ID,
      status: "ativo",
      latitude: -23.5,
      longitude: -46.6,
    });
    expect(result.ok).toBe(true);
  });

  it("rejeita latitude sem longitude (Mapas F6 — ambos-ou-nenhum)", async () => {
    const result = await salvarObraAction(OBRA_ID, {
      nome: "Obra Y",
      codigo: "",
      projeto_id: PROJETO_ID,
      status: "ativo",
      latitude: -23.5,
      longitude: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
    expect(updateEqMock).not.toHaveBeenCalled();
  });
});

describe("T-208 restaurarNomeAutomaticoAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID } });
    adminRpcMock.mockResolvedValue({ data: "Z01 · TH20 · Salvador", error: null });
    updateEqMock.mockResolvedValue({ error: null });
  });

  it("obra invisível pela RLS é negada, sem tocar no banco", async () => {
    obraSelectMock.mockResolvedValue({ data: null });
    const r = await restaurarNomeAutomaticoAction(OBRA_ID);
    expect(r.ok).toBe(false);
    expect(adminRpcMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("T-210: limpa nome_base, religa o automático e grava o nome padrão da malha", async () => {
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Z01 · TH20 · Ponte", nome_base: "Ponte" } });
    const r = await restaurarNomeAutomaticoAction(OBRA_ID);
    expect(r).toEqual({ ok: true });
    expect(updateMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ nome_base: null, nome_automatico: true }));
    expect(adminRpcMock).toHaveBeenCalledWith("obra_nome_padrao", { p_obra: OBRA_ID });
    expect(updateMock).toHaveBeenNthCalledWith(2, { nome: "Z01 · TH20 · Salvador" });
    expect(updateEqMock).toHaveBeenCalledWith("id", OBRA_ID);
  });

  it("T-210: malha sem zona nem TH: erro legível e a obra volta a ser manual como estava", async () => {
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Ponte", nome_base: "Ponte" } });
    adminRpcMock.mockResolvedValue({ data: null, error: null });
    const r = await restaurarNomeAutomaticoAction(OBRA_ID);
    expect(r).toEqual({ ok: false, error: "A malha não tem zona nem TH no trecho desta obra." });
    expect(updateMock).toHaveBeenLastCalledWith(expect.objectContaining({ nome_base: "Ponte", nome_automatico: false }));
  });
});

describe("T-208 recalcularNomesObrasAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    adminRpcMock.mockResolvedValue({ data: 4, error: null });
  });

  it("concessão invisível pela RLS é negada, sem chamar a RPC", async () => {
    projetoSelectMock.mockResolvedValue({ data: null });
    const r = await recalcularNomesObrasAction(PROJETO_ID);
    expect(r.ok).toBe(false);
    expect(adminRpcMock).not.toHaveBeenCalled();
  });

  it("chama a RPC da concessão e devolve quantas obras mudaram", async () => {
    const r = await recalcularNomesObrasAction(PROJETO_ID);
    expect(adminRpcMock).toHaveBeenCalledWith("obra_renomear_automaticas", { p_projeto: PROJETO_ID });
    expect(r).toEqual({ ok: true, renomeadas: 4 });
  });
});

describe("salvarObraAction — tipo detalhado da obra (0239)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, nome: "Obra Y", nome_base: "Obra Y" } });
    updateEqMock.mockResolvedValue({ error: null });
    adminRpcMock.mockResolvedValue({ data: null, error: null });
  });
  const base = { nome: "Obra Y", codigo: "", projeto_id: PROJETO_ID, status: "ativo" };

  it("grava aparado; vazio limpa; ausente não toca", async () => {
    await salvarObraAction(OBRA_ID, { ...base, tipo_detalhe: " Trevo completo " });
    expect(updateMock.mock.calls[0][0].tipo_detalhe).toBe("Trevo completo");
    await salvarObraAction(OBRA_ID, { ...base, tipo_detalhe: "" });
    expect(updateMock.mock.calls[1][0]).toHaveProperty("tipo_detalhe", null);
    await salvarObraAction(OBRA_ID, base);
    expect(updateMock.mock.calls[2][0]).not.toHaveProperty("tipo_detalhe");
  });

  it("longo demais é recusado e nada é gravado", async () => {
    const r = await salvarObraAction(OBRA_ID, { ...base, tipo_detalhe: "x".repeat(121) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors?.tipo_detalhe).toBeDefined();
    expect(updateMock).not.toHaveBeenCalled();
  });
});
