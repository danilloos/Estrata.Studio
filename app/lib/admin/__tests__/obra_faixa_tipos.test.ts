import { describe, it, expect, vi, beforeEach } from "vitest";
import { faixaObraFormSchema, obraWizardFormSchema, tipoObraClienteFormSchema } from "../schema";
import { adicionarFaixaObraAction, removerFaixaObraAction } from "../obra/faixa_actions";
import {
  criarTipoObraClienteAction,
  salvarTipoObraClienteAction,
  arquivarTipoObraClienteAction,
} from "../obra/tipo_actions";
import { criarObraComFaixaAction } from "../obra/actions";

const getUserMock = vi.fn();
const isAdminMock = vi.fn();
const obraSelectMock = vi.fn();
const faixaSelectMock = vi.fn();
const faixaListMock = vi.fn();
const tipoClienteSelectMock = vi.fn();
const loteSelectMock = vi.fn();
const projetoSelectMock = vi.fn();
const rodoviaNaMalhaMock = vi.fn();
const faixaInsertMock = vi.fn();
const tipoInsertMock = vi.fn();
const tipoUpdateEqMock = vi.fn();
const obraInsertResult = vi.fn();
const deleteEqMock = vi.fn();

let obraRow: Record<string, unknown> | null = null;

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: getUserMock },
      rpc: () => Promise.resolve({ data: false, error: null }),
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
        if (table === "obra") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => obraSelectMock() }) }) };
        }
        if (table === "obra_faixa") {
          return {
            select: () => ({
              eq: () => {
                // adicionarFaixaObraAction aguarda direto (lista de ordens);
                // removerFaixaObraAction encadeia .maybeSingle().
                const prom = faixaListMock() as Promise<unknown> & { maybeSingle?: typeof faixaSelectMock };
                prom.maybeSingle = faixaSelectMock;
                return prom;
              },
            }),
          };
        }
        if (table === "tipo_obra_cliente") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => tipoClienteSelectMock() }) }) };
        }
        if (table === "lote_concessao") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => loteSelectMock() }) }) };
        }
        if (table === "malha_marco") {
          // .select().eq(projeto).eq(coluna, rodovia).limit(1)
          return {
            select: () => ({
              eq: () => ({ eq: (coluna: string) => ({ limit: () => rodoviaNaMalhaMock(coluna) }) }),
            }),
          };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "obra_faixa") return { insert: faixaInsertMock, delete: () => ({ eq: deleteEqMock }) };
      if (table === "tipo_obra_cliente") {
        return { insert: tipoInsertMock, update: () => ({ eq: tipoUpdateEqMock }) };
      }
      if (table === "obra") {
        return {
          insert: (row: Record<string, unknown>) => {
            obraRow = row;
            return { select: () => ({ single: obraInsertResult }) };
          },
        };
      }
      throw new Error(`tabela admin inesperada: ${table}`);
    },
  }),
}));

const geometriaMock = vi.fn();
vi.mock("@/lib/malha/geometria", () => ({
  derivarGeometriaFaixa: (...a: unknown[]) => geometriaMock(...a),
}));

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";
const OBRA_ID = "44444444-4444-4444-4444-444444444444";
const FAIXA_ID = "55555555-5555-5555-5555-555555555555";
const LOTE_ID = "66666666-6666-6666-6666-666666666666";
const TIPO_CLIENTE_ID = "77777777-7777-7777-7777-777777777777";

const faixaValida = {
  obra_id: OBRA_ID,
  rodovia: "BR-116/BA",
  km_inicial: "10+000",
  km_final: "10+000",
  sentido: "",
};

describe("T-169 f6 faixaObraFormSchema", () => {
  it("aceita estaca com vírgula e intervalo PONTUAL (km_final = km_inicial)", () => {
    const r = faixaObraFormSchema.safeParse(faixaValida);
    expect(r.success && [r.data.km_inicial, r.data.km_final, r.data.sentido]).toEqual([10, 10, null]);
  });

  it("recusa km final antes do inicial (mas >= passa)", () => {
    expect(
      faixaObraFormSchema.safeParse({ ...faixaValida, km_inicial: "20+000", km_final: "10+000" }).success
    ).toBe(false);
    expect(
      faixaObraFormSchema.safeParse({ ...faixaValida, km_inicial: "10+000", km_final: "10,5" }).success
    ).toBe(true);
  });

  it("sentido com espaços é aparado", () => {
    const r = faixaObraFormSchema.safeParse({ ...faixaValida, sentido: "  Norte–Sul  " });
    expect(r.success && r.data.sentido).toBe("Norte–Sul");
  });
});

describe("T-169 f6 adicionarFaixaObraAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    obraSelectMock.mockResolvedValue({ data: { id: OBRA_ID, projeto_id: PROJETO_ID } });
    faixaListMock.mockResolvedValue({ data: [{ ordem: 2 }], error: null });
    rodoviaNaMalhaMock.mockResolvedValue({ data: [{ id: "m1" }], error: null });
    geometriaMock.mockResolvedValue({
      linha: { type: "LineString", coordinates: [[-39, -9], [-39, -8]] },
      ponto: { type: "Point", coordinates: [-39, -9] },
      latitude: -9,
      longitude: -39,
    });
    faixaInsertMock.mockResolvedValue({ error: null });
    deleteEqMock.mockResolvedValue({ error: null });
  });

  it("grava com tenant do contexto, concessão da OBRA e ordem = máxima+1", async () => {
    const r = await adicionarFaixaObraAction(faixaValida);
    expect(r).toEqual({ ok: true });
    expect(faixaInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: TENANT_ID,
        projeto_id: PROJETO_ID,
        obra_id: OBRA_ID,
        ordem: 3,
        rodovia: "BR-116/BA",
        km_inicial: 10,
        km_final: 10,
        sentido: null,
        criado_por: USER_ID,
      })
    );
  });

  it("geometria NÃO vai no insert — é derivada pelos triggers da 0086 (§5)", async () => {
    await adicionarFaixaObraAction(faixaValida);
    expect(faixaInsertMock.mock.calls[0][0]).not.toHaveProperty("geom_linha");
  });

  it("faixa pontual (sem linha, com ponto) é aceita", async () => {
    geometriaMock.mockResolvedValue({
      linha: null,
      ponto: { type: "Point", coordinates: [-39, -9] },
      latitude: -9,
      longitude: -39,
    });
    expect(await adicionarFaixaObraAction(faixaValida)).toEqual({ ok: true });
  });

  it("intervalo sem marcos na malha vira erro de campo (§5)", async () => {
    geometriaMock.mockResolvedValue({ linha: null, ponto: null, latitude: null, longitude: null });
    const r = await adicionarFaixaObraAction(faixaValida);
    expect(r).toMatchObject({ ok: false, error: "Não há malha cadastrada neste intervalo." });
    expect(faixaInsertMock).not.toHaveBeenCalled();
  });

  it("não-admin é negado sem tocar no banco", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await adicionarFaixaObraAction(faixaValida)).ok).toBe(false);
    expect(faixaInsertMock).not.toHaveBeenCalled();
  });

  it("obra invisível pela RLS é negada", async () => {
    obraSelectMock.mockResolvedValue({ data: null });
    expect((await adicionarFaixaObraAction(faixaValida)).ok).toBe(false);
    expect(faixaInsertMock).not.toHaveBeenCalled();
  });

  it("rodovia fora da malha vira erro de campo", async () => {
    rodoviaNaMalhaMock.mockResolvedValue({ data: [], error: null });
    const r = await adicionarFaixaObraAction(faixaValida);
    expect(r).toMatchObject({ ok: false, fieldErrors: { rodovia: expect.any(String) } });
    expect(faixaInsertMock).not.toHaveBeenCalled();
  });

  it("remover: faixa invisível é negada; visível remove", async () => {
    faixaSelectMock.mockResolvedValue({ data: null });
    expect((await removerFaixaObraAction(FAIXA_ID)).ok).toBe(false);

    faixaSelectMock.mockResolvedValue({ data: { id: FAIXA_ID } });
    expect((await removerFaixaObraAction(FAIXA_ID)).ok).toBe(true);
    expect(deleteEqMock).toHaveBeenCalled();
  });
});

describe("T-169 f6 obraWizardFormSchema — tipo XOR e faixa obrigatória", () => {
  const base = {
    nome: "Duplicação km 10–20",
    codigo: "",
    projeto_id: PROJETO_ID,
    status: "ativo",
    lote_concessao_id: "",
    tipo_catalogo: "duplicacao",
    tipo_cliente_id: "",
    ano_concessao: "3",
    faixa_rodovia: "BR-116/BA",
    faixa_km_inicial: "10+000",
    faixa_km_final: "20+000",
    faixa_sentido: "",
  };

  it("aceita com tipo do catálogo; aceita com tipo do cliente", () => {
    expect(obraWizardFormSchema.safeParse(base).success).toBe(true);
    expect(
      obraWizardFormSchema.safeParse({ ...base, tipo_catalogo: "", tipo_cliente_id: TIPO_CLIENTE_ID }).success
    ).toBe(true);
  });

  it("recusa com AMBOS os tipos e com NENHUM", () => {
    const r = obraWizardFormSchema.safeParse({ ...base, tipo_cliente_id: TIPO_CLIENTE_ID });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["tipo_catalogo"]);

    const r2 = obraWizardFormSchema.safeParse({ ...base, tipo_catalogo: "" });
    expect(r2.success).toBe(false);
  });

  it("ano: string numérica vira número; vazio vira null; 99 recusa", () => {
    const ok = obraWizardFormSchema.safeParse(base);
    expect(ok.success && ok.data.ano_concessao).toBe(3);
    const vazio = obraWizardFormSchema.safeParse({ ...base, ano_concessao: "" });
    expect(vazio.success && vazio.data.ano_concessao).toBeNull();
    expect(obraWizardFormSchema.safeParse({ ...base, ano_concessao: "99" }).success).toBe(false);
  });

  it("faixa pontual passa; faixa invertida recusa no campo", () => {
    const ponto = obraWizardFormSchema.safeParse({ ...base, tipo_catalogo: "praca_pedagio", faixa_km_final: "10+000" });
    expect(ponto.success).toBe(true);
    const r = obraWizardFormSchema.safeParse({ ...base, faixa_km_final: "5+000" });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["faixa_km_final"]);
  });
});

describe("T-169 f6 criarObraComFaixaAction", () => {
  const input = {
    nome: "Duplicação km 10–20",
    codigo: "",
    projeto_id: PROJETO_ID,
    status: "ativo",
    lote_concessao_id: LOTE_ID,
    tipo_catalogo: "duplicacao",
    tipo_cliente_id: "",
    ano_concessao: "3",
    faixa_rodovia: "BR-116/BA",
    faixa_km_inicial: "10+000",
    faixa_km_final: "20+000",
    faixa_sentido: "",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    obraRow = null;
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID } });
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: PROJETO_ID } });
    tipoClienteSelectMock.mockResolvedValue({ data: { id: TIPO_CLIENTE_ID } });
    obraInsertResult.mockResolvedValue({ data: { id: OBRA_ID }, error: null });
    faixaInsertMock.mockResolvedValue({ error: null });
    geometriaMock.mockResolvedValue({
      linha: { type: "LineString", coordinates: [[-39, -9], [-39, -8]] },
      ponto: { type: "Point", coordinates: [-39, -9] },
      latitude: -9,
      longitude: -39,
    });
  });

  it("grava obra com tipo do catálogo + faixa de ordem 1 na mesma action", async () => {
    const r = await criarObraComFaixaAction(input);
    expect(r).toEqual({ ok: true });
    expect(obraRow).toMatchObject({
      tenant_id: TENANT_ID,
      projeto_id: PROJETO_ID,
      nome: "Duplicação km 10–20",
      codigo: null,
      tipo_catalogo: "duplicacao",
      ano_concessao: 3,
    });
    expect(obraRow!.tipo_cliente_id).toBeUndefined();
    // T-208: obra cadastrada à mão mantém o nome digitado — nasce sem renomeação automática.
    expect(obraRow).not.toHaveProperty("nome_automatico");
    expect(faixaInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        obra_id: OBRA_ID,
        ordem: 1,
        rodovia: "BR-116/BA",
        km_inicial: 10,
        km_final: 20,
        criado_por: USER_ID,
      })
    );
  });

  it("tipo do cliente é conferido pela RLS — invisível vira erro de campo", async () => {
    tipoClienteSelectMock.mockResolvedValue({ data: null });
    const r = await criarObraComFaixaAction({ ...input, tipo_catalogo: "", tipo_cliente_id: TIPO_CLIENTE_ID });
    expect(r).toMatchObject({ ok: false, fieldErrors: { tipo_cliente_id: expect.any(String) } });
    expect(obraInsertResult).not.toHaveBeenCalled();
  });

  it("chave de catálogo inventada vira erro de campo sem consultar tipo do cliente", async () => {
    const r = await criarObraComFaixaAction({ ...input, tipo_catalogo: "inventado" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { tipo_catalogo: expect.any(String) } });
  });

  it("lote de outra concessão vira erro de campo (mesma trava do criarObraAction)", async () => {
    loteSelectMock.mockResolvedValue({ data: { id: LOTE_ID, projeto_id: "99999999-9999-9999-9999-999999999999" } });
    const r = await criarObraComFaixaAction(input);
    expect(r).toMatchObject({ ok: false, fieldErrors: { lote_concessao_id: expect.any(String) } });
  });

  it("código repetido (23505) vira erro de campo no código", async () => {
    obraInsertResult.mockResolvedValue({ data: null, error: { code: "23505", message: "dup" } });
    const r = await criarObraComFaixaAction({ ...input, codigo: "OB-1" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { codigo: "Código já em uso." } });
  });

  it("faixa falhando não perde a obra: pede para completar na listagem", async () => {
    faixaInsertMock.mockResolvedValue({ error: { code: "23503", message: "fk" } });
    const r = await criarObraComFaixaAction(input);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toContain('Obra "Duplicação km 10–20" criada');
  });

  it("não-admin é negado", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await criarObraComFaixaAction(input)).ok).toBe(false);
    expect(obraInsertResult).not.toHaveBeenCalled();
  });
});

describe("T-169 f6 tipo_obra_cliente actions (§3.3)", () => {
  const tipo = { codigo: "viaduto_urbano", nome: "Viaduto urbano", familia: "melhorias" };

  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    tipoClienteSelectMock.mockResolvedValue({ data: { id: TIPO_CLIENTE_ID } });
    tipoInsertMock.mockResolvedValue({ error: null });
    tipoUpdateEqMock.mockResolvedValue({ error: null });
  });

  it("criar: grava com tenant do contexto", async () => {
    const r = await criarTipoObraClienteAction(tipo);
    expect(r).toEqual({ ok: true });
    expect(tipoInsertMock).toHaveBeenCalledWith({
      tenant_id: TENANT_ID,
      codigo: "viaduto_urbano",
      nome: "Viaduto urbano",
      familia: "melhorias",
    });
  });

  it("criar: colisão com catálogo fixo é barrada ANTES do banco", async () => {
    const r = await criarTipoObraClienteAction({ ...tipo, codigo: "duplicacao" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { codigo: expect.stringContaining("catálogo") } });
    expect(tipoInsertMock).not.toHaveBeenCalled();
  });

  it("criar: código repetido no tenant (23505) vira erro de campo", async () => {
    tipoInsertMock.mockResolvedValue({ error: { code: "23505", message: "dup" } });
    const r = await criarTipoObraClienteAction(tipo);
    expect(r).toMatchObject({ ok: false, fieldErrors: { codigo: expect.any(String) } });
  });

  it("salvar: alvo invisível é negado; visível atualiza", async () => {
    tipoClienteSelectMock.mockResolvedValue({ data: null });
    expect((await salvarTipoObraClienteAction(TIPO_CLIENTE_ID, tipo)).ok).toBe(false);

    tipoClienteSelectMock.mockResolvedValue({ data: { id: TIPO_CLIENTE_ID } });
    expect((await salvarTipoObraClienteAction(TIPO_CLIENTE_ID, tipo)).ok).toBe(true);
    expect(tipoUpdateEqMock).toHaveBeenCalled();
  });

  it("arquivar grava excluido_em (soft-delete, nunca DELETE)", async () => {
    const r = await arquivarTipoObraClienteAction(TIPO_CLIENTE_ID);
    expect(r).toEqual({ ok: true });
    expect(tipoUpdateEqMock).toHaveBeenCalled();
  });

  it("não-admin é negado em todas", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    expect((await criarTipoObraClienteAction(tipo)).ok).toBe(false);
    expect((await salvarTipoObraClienteAction(TIPO_CLIENTE_ID, tipo)).ok).toBe(false);
    expect((await arquivarTipoObraClienteAction(TIPO_CLIENTE_ID)).ok).toBe(false);
  });
});
