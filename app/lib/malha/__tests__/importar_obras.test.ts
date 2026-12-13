import { describe, it, expect, vi, beforeEach } from "vitest";
import { importarObrasSchema } from "../schema_obras";
import { importarObras } from "../importar_obras";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const isAdminMock = vi.fn();
const projetoSelectMock = vi.fn();
const loteCountMock = vi.fn();
const tipoInMock = vi.fn();
const obraInsertResult = vi.fn();
const faixaInsertResult = vi.fn();
const adminRpcMock = vi.fn();

let obraRows: Record<string, unknown>[] = [];
let faixaRows: Record<string, unknown>[] = [];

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
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    rpc: adminRpcMock,
    from: (table: string) => {
      if (table === "lote_concessao") {
        return { select: () => ({ eq: () => ({ in: () => loteCountMock() }) }) };
      }
      if (table === "tipo_obra_cliente") {
        return { select: () => ({ eq: () => ({ is: () => ({ in: () => tipoInMock() }) }) }) };
      }
      if (table === "obra") {
        return {
          insert: (rows: Record<string, unknown>[]) => {
            obraRows = rows;
            return { select: () => obraInsertResult() };
          },
        };
      }
      if (table === "obra_faixa") {
        return {
          insert: (rows: Record<string, unknown>[]) => {
            faixaRows = rows;
            return faixaInsertResult();
          },
        };
      }
      throw new Error(`tabela admin inesperada: ${table}`);
    },
  }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const LOTE_ID = "44444444-4444-4444-4444-444444444444";
const TIPO_CLIENTE_ID = "55555555-5555-5555-5555-555555555555";
const OBRA_A_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const OBRA_B_ID = "aaaaaaaa-0000-0000-0000-000000000002";

function candidata(over: Record<string, unknown> = {}) {
  return {
    linha: 1,
    nome: "Duplicação km 10–20",
    tipo: "duplicacao",
    rodovia: "BR-116/BA",
    km_inicial: 10,
    km_final: 20.5,
    sentido: "Norte–Sul",
    ano_concessao: 3,
    origem_per: { "Observação do PER": "interferência X" },
    grupo: 0,
    lote_id: null,
    ...over,
  };
}

describe("T-169 f6 importarObrasSchema — revalidação no servidor (§6.2/§8)", () => {
  it("aceita payload bem formado, com candidatas juntadas e tipo do cliente (uuid)", () => {
    const r = importarObrasSchema.safeParse({
      obras: [
        candidata(),
        candidata({ linha: 2, grupo: 0 }),
        candidata({ linha: 3, grupo: 1, tipo: TIPO_CLIENTE_ID, lote_id: LOTE_ID }),
      ],
    });
    expect(r.success).toBe(true);
  });

  it("recusa rodovia sem UF, tipo inválido, lote malformado e grupo negativo", () => {
    expect(importarObrasSchema.safeParse({ obras: [candidata({ rodovia: "BR-116" })] }).success).toBe(false);
    expect(importarObrasSchema.safeParse({ obras: [candidata({ tipo: "Duplicação" })] }).success).toBe(false);
    expect(importarObrasSchema.safeParse({ obras: [candidata({ lote_id: "x" })] }).success).toBe(false);
    expect(importarObrasSchema.safeParse({ obras: [candidata({ grupo: -1 })] }).success).toBe(false);
  });

  it("recusa km final antes do inicial (espelha o CHECK da obra_faixa)", () => {
    const r = importarObrasSchema.safeParse({ obras: [candidata({ km_inicial: 20, km_final: 10 })] });
    expect(r.success).toBe(false);
  });

  it("recusa ano fora do CHECK da obra e mais de 500 candidatas", () => {
    expect(importarObrasSchema.safeParse({ obras: [candidata({ ano_concessao: 99 })] }).success).toBe(false);
    const muitas = Array.from({ length: 501 }, (_, i) => candidata({ linha: i + 1, km_inicial: i, km_final: i }));
    expect(importarObrasSchema.safeParse({ obras: muitas }).success).toBe(false);
  });
});

describe("T-169 f6 importarObras — autorização e gravação", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    obraRows = [];
    faixaRows = [];
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID, tenant_id: TENANT_ID } });
    loteCountMock.mockResolvedValue({ count: 1, error: null });
    tipoInMock.mockResolvedValue({ data: [{ id: TIPO_CLIENTE_ID }], error: null });
    obraInsertResult.mockResolvedValue({
      data: [{ id: OBRA_A_ID }, { id: OBRA_B_ID }],
      error: null,
    });
    faixaInsertResult.mockResolvedValue({ error: null });
    // T-281: sem obra atravessando trecho homogêneo por padrão.
    adminRpcMock.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === "obra_dividir_por_th"
          ? { data: [], error: null }
          : { data: { trechos_homogeneos: 0, acessos_vinculados: 0 }, error: null }
      )
    );
  });

  it("sem sessão → 401, sem tocar no banco", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r).toMatchObject({ ok: false, status: 401 });
    expect(obraRows).toEqual([]);
  });

  it("não-admin → 403", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("concessão de outro tenant → 403", async () => {
    projetoSelectMock.mockResolvedValue({ data: null });
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("payload inválido → 400 sem tocar em nada", async () => {
    const r = await importarObras(PROJETO_ID, { obras: [candidata({ rodovia: "BR-116" })] });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(obraRows).toEqual([]);
    expect(loteCountMock).not.toHaveBeenCalled();
  });

  it("lote citado que não existe na concessão → 400", async () => {
    loteCountMock.mockResolvedValue({ count: 0, error: null });
    const r = await importarObras(PROJETO_ID, { obras: [candidata({ lote_id: LOTE_ID })] });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(obraRows).toEqual([]);
  });

  it("tipo de cliente arquivado/inexistente → 400", async () => {
    tipoInMock.mockResolvedValue({ data: [], error: null });
    const r = await importarObras(PROJETO_ID, { obras: [candidata({ tipo: TIPO_CLIENTE_ID })] });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("chave de catálogo inexistente → 400 sem consultar tipos", async () => {
    const r = await importarObras(PROJETO_ID, { obras: [candidata({ tipo: "inventado" })] });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(tipoInMock).not.toHaveBeenCalled();
  });

  it("grava 2 obras (1 juntada com 2 faixas + 1 solitária) com tipo, lote e ordem certos", async () => {
    const r = await importarObras(PROJETO_ID, {
      obras: [
        candidata({ grupo: 0, lote_id: LOTE_ID }),
        candidata({ linha: 2, nome: "Duplicação km 20–30", grupo: 0, lote_id: LOTE_ID, ano_concessao: null }),
        candidata({ linha: 3, nome: "Praça km 40", grupo: 1, tipo: TIPO_CLIENTE_ID, km_inicial: 40, km_final: 40, ano_concessao: null }),
      ],
    });

    // T-281: o retorno ganhou as contagens da divisão por trecho homogêneo (aqui, nenhuma).
    expect(r).toEqual({ ok: true, gravadas: 2, divididas: 0, pedacos: 0 });
    expect(obraRows).toHaveLength(2);
    // Obra juntada: nome marcado, tipo do catálogo da 1ª, ano da primeira que tiver.
    expect(obraRows[0]).toMatchObject({
      tenant_id: TENANT_ID,
      projeto_id: PROJETO_ID,
      nome: "Duplicação km 10–20 (+1)",
      tipo_catalogo: "duplicacao",
      ano_concessao: 3,
      // O lote escolhido na prévia tem de chegar à obra (antes era validado e descartado).
      lote_concessao_id: LOTE_ID,
    });
    expect(obraRows[1]).toMatchObject({
      nome: "Praça km 40",
      tipo_cliente_id: TIPO_CLIENTE_ID,
      ano_concessao: null,
      lote_concessao_id: null,
    });
    expect(obraRows[0].tipo_cliente_id).toBeUndefined();
    expect(obraRows[1].tipo_catalogo).toBeUndefined();

    // 3 faixas: ordem 1,2 na obra A e 1 na obra B.
    expect(faixaRows).toHaveLength(3);
    expect(faixaRows.map((f) => f.ordem)).toEqual([1, 2, 1]);
    expect(faixaRows[0].obra_id).toBe(OBRA_A_ID);
    expect(faixaRows[2].obra_id).toBe(OBRA_B_ID);
    expect(faixaRows[2]).toMatchObject({ km_inicial: 40, km_final: 40, sentido: "Norte–Sul" });
  });

  it("T-208: toda obra inserida nasce com nome_automatico = true", async () => {
    await importarObras(PROJETO_ID, {
      obras: [
        candidata({ grupo: 0, lote_id: LOTE_ID }),
        candidata({ linha: 2, nome: "Praça km 40", grupo: 1, tipo: TIPO_CLIENTE_ID, km_inicial: 40, km_final: 40, ano_concessao: null }),
      ],
    });
    expect(obraRows).toHaveLength(2);
    expect(obraRows.map((o) => o.nome_automatico)).toEqual([true, true]);
  });

  it("origem_per: solitária verbatim; juntada indexada pelo nome do placemark", async () => {
    await importarObras(PROJETO_ID, {
      obras: [
        candidata({ grupo: 1, origem_per: { Nota: "sem obs" } }),
        candidata({ linha: 2, nome: "Trecho B", grupo: 0, lote_id: LOTE_ID, origem_per: { Nota: "com obs" } }),
        candidata({ linha: 3, nome: "Trecho C", grupo: 0, lote_id: LOTE_ID, origem_per: {} }),
      ],
    });
    expect(obraRows[0].origem_per).toEqual({ Nota: "sem obs" });
    expect(obraRows[1].origem_per).toEqual({ "Trecho B": { Nota: "com obs" } });
  });

  it("erro no insert de obra → 500, sem gravar faixa", async () => {
    obraInsertResult.mockResolvedValue({ data: null, error: { code: "23503", message: "fk" } });
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(faixaInsertResult).not.toHaveBeenCalled();
  });

  it("erro no insert de faixa → 500 pedindo conferência na listagem", async () => {
    faixaInsertResult.mockResolvedValue({ error: { code: "23503", message: "fk" } });
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(r.ok === false && r.erro).toContain("Complete à mão");
  });

  it("T-281: divide as obras criadas que atravessam trechos homogêneos e depois recalcula a hierarquia", async () => {
    adminRpcMock.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === "obra_dividir_por_th"
          ? {
              data: [
                { obra_id: OBRA_A_ID, resultado: "dividida", novas: ["n1", "n2", "n3"] },
                { obra_id: OBRA_B_ID, resultado: "nao_atravessa", novas: null },
              ],
              error: null,
            }
          : { data: {}, error: null }
      )
    );
    const r = await importarObras(PROJETO_ID, { obras: [candidata(), candidata({ linha: 2, grupo: 1 })] });
    expect(adminRpcMock).toHaveBeenNthCalledWith(1, "obra_dividir_por_th", { p_obras: [OBRA_A_ID, OBRA_B_ID] });
    expect(adminRpcMock).toHaveBeenNthCalledWith(2, "obra_hierarquia_recalcular", { p_projeto: PROJETO_ID });
    expect(r).toEqual({ ok: true, gravadas: 2, divididas: 1, pedacos: 3 });
  });

  it("T-281: falha na divisão não derruba a importação; devolve um aviso", async () => {
    adminRpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.divididas).toBe(0);
      expect(r.aviso).toMatch(/não foi possível dividir/i);
    }
  });

  it("T-281: falha só no recálculo da hierarquia também vira aviso", async () => {
    adminRpcMock.mockImplementation((fn: string) =>
      Promise.resolve(
        fn === "obra_dividir_por_th"
          ? { data: [], error: null }
          : { data: null, error: { code: "XX000", message: "boom" } }
      )
    );
    const r = await importarObras(PROJETO_ID, { obras: [candidata()] });
    expect(r.ok && r.aviso).toMatch(/Recalcular a partir da malha/);
  });
});
