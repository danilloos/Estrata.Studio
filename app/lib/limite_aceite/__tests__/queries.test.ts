import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };

function makeChain(result: QueryResult) {
  const chain: Record<string, unknown> = {
    data: result.data,
    error: result.error,
    eq: () => chain,
    is: () => chain,
    order: () => chain,
    select: () => chain,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    update: () => chain,
    delete: () => Promise.resolve(result),
  };
  return chain as never;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result) as Record<string, unknown>;
      const insertChain = {
        ...(makeChain(result) as Record<string, unknown>),
        select: () => makeChain(result),
      };
      return { ...chain, insert: () => insertChain };
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const requireUserMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => requireUserMock(),
  ehSoLaboratorio: async () => false,
}));

import { getLimiteEfetivo, salvarLimiteAceite, listCalibracao, restaurarCampoLimite, listHistoricoLimite, getValoresBaseLimite } from "../queries";
import { LIMITE_PARAMETROS, ISC_EXPANSAO_NORMATIVO, LIMITE_NORMATIVO_DEFAULTS, SEM_TETO_PA_C } from "../schema";

const TENANT_ID = "tenant-1";
const USER_ID = "user-1";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

// S5.6 Ruling: sem herança entre campos — linha antiga sem o campo novo cai na norma.
describe("getLimiteEfetivo — campo novo ausente na linha cai na norma (S5.6)", () => {
  it("tenant {max_pct 0,25} sem basáltico → basáltico = norma 0,3", async () => {
    supabaseMock = buildSupabase({
      limite_aceite: { data: [{ tipo: "umidade_mistura", obra_id: null, valores: { max_pct: 0.25 } }], error: null },
    });
    expect(await getLimiteEfetivo("obra-1", "umidade_mistura")).toEqual({ max_pct: 0.25, max_pct_basaltico: 0.3 });
  });
});

describe("getLimiteEfetivo — média nunca mais frouxa que a individual no efetivo", () => {
  it("linha antiga {tolerancia_pct 0,2} sem média → média efetiva 0,2 (não a norma 0,3)", async () => {
    supabaseMock = buildSupabase({
      limite_aceite: { data: [{ tipo: "tolerancia_teor_contrato", obra_id: null, valores: { tolerancia_pct: 0.2 } }], error: null },
    });
    const r = await getLimiteEfetivo("obra-1", "tolerancia_teor_contrato");
    expect(r.tolerancia_media_pct).toBe(0.2);
  });
  it("obra {tol_percent 3} sob tenant com média 5 → média efetiva 3", async () => {
    supabaseMock = buildSupabase({
      limite_aceite: {
        data: [
          { tipo: "tolerancia_espessura", obra_id: null, valores: { tol_percent: 10, tol_media_percent: 5 } },
          { tipo: "tolerancia_espessura", obra_id: "obra-1", valores: { tol_percent: 3 } },
        ],
        error: null,
      },
    });
    const r = await getLimiteEfetivo("obra-1", "tolerancia_espessura");
    expect([r.tol_percent, r.tol_media_percent]).toEqual([3, 3]);
  });
});

describe("getLimiteEfetivo — cascata com fallback normativo", () => {
  it("sem config → default normativo (parse zod)", async () => {
    supabaseMock = buildSupabase({ limite_aceite: { data: [], error: null } });
    const r = await getLimiteEfetivo("obra-1", "meta_gc");
    expect(r).toEqual({ min_percent: 97 });
  });

  it("override da obra vence default do tenant", async () => {
    supabaseMock = buildSupabase({
      limite_aceite: {
        data: [
          { tipo: "meta_gc", obra_id: null, valores: { min_percent: 98 } },
          { tipo: "meta_gc", obra_id: "obra-1", valores: { min_percent: 99 } },
        ],
        error: null,
      },
    });
    expect(await getLimiteEfetivo("obra-1", "meta_gc")).toEqual({ min_percent: 99 });
    expect(await getLimiteEfetivo("obra-2", "meta_gc")).toEqual({ min_percent: 98 });
  });

  it("DECISÃO-53 c: camadas norma ← tenant ← obra; campo ausente vem da camada de baixo", async () => {
    // linha do TENANT antiga, sem os campos novos de faixa_temperatura (salva antes da 0122)
    supabaseMock = buildSupabase({
      limite_aceite: {
        data: [
          { tipo: "faixa_temperatura", obra_id: null, valores: { aplicacao_tol_c: 4, ambiente_min_c: 10, trafego_max_c: 46, ambiente_min_fino_c: 18 } },
          { tipo: "faixa_temperatura", obra_id: "obra-1", valores: { aplicacao_tol_c: 3, ambiente_min_c: 10, trafego_max_c: 46 } },
        ],
        error: null,
      },
    });
    const obra = await getLimiteEfetivo("obra-1", "faixa_temperatura");
    expect(obra.aplicacao_tol_c).toBe(3); // obra
    expect(obra.ambiente_min_fino_c).toBe(18); // tenant, NÃO a norma (15)
    expect(obra.espessura_fina_cm).toBe(3); // norma
    const so = await getLimiteEfetivo("obra-2", "faixa_temperatura");
    expect(so.aplicacao_tol_c).toBe(4);
    expect(so.ambiente_min_fino_c).toBe(18);
  });

  it("DECISÃO-53 c/d: linha incompleta de temperatura_mistura completa pela norma (sem undefined)", async () => {
    supabaseMock = buildSupabase({
      limite_aceite: { data: [{ tipo: "temperatura_mistura", obra_id: null, valores: { compactacao_min_c: 150 } }], error: null },
    });
    const r = await getLimiteEfetivo("obra-1", "temperatura_mistura");
    expect(r).toEqual({ tol_c: 5, compactacao_min_c: 150, teto_sem_alvo_c: 177 });
  });

  it("T-91: tipo de 12 campos (volumetria_vam) sem config → default normativo completo", async () => {
    supabaseMock = buildSupabase({ limite_aceite: { data: [], error: null } });
    const r = await getLimiteEfetivo("obra-1", "volumetria_vam");
    // DNIT 031/2024-ES Tab. 5: VAM mínimo cresce com o Vv.
    expect(r).toEqual({
      tnm_9_5_vv3: 14,
      tnm_9_5_vv4: 15,
      tnm_9_5_vv5: 16,
      tnm_12_5_vv3: 13,
      tnm_12_5_vv4: 14,
      tnm_12_5_vv5: 15,
      tnm_19_vv3: 12,
      tnm_19_vv4: 13,
      tnm_19_vv5: 14,
      tnm_25_vv3: 11,
      tnm_25_vv4: 12,
      tnm_25_vv5: 13,
    });
  });
});

describe("salvarLimiteAceite — validação só-mais-restritivo (§9 P2)", () => {
  it("obra que frouxa a norma é recusada (T-227: a trava agora é o nível de cima)", async () => {
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;
    const r = await salvarLimiteAceite({
      obraId: "obra-1",
      tipo: "meta_gc",
      valores: { min_percent: 90 }, // < 97 → frouxou
      justificativa: "x",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors?.min_percent).toBeTruthy();
  });

  it("aceita limite que aperta e insere (novo escopo)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      limite_aceite: { data: { id: "lim-1" }, error: null },
    });
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 98 },
    });
    expect(r).toEqual({ ok: true, id: "lim-1" });
  });

  it("T-272 F6: 23514 do trigger do banco chega ao usuário como frase útil (não a genérica)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      limite_aceite: { data: null, error: { code: "23514", message: "qualquer texto do banco" } },
    });
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 98 },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/apertar/);
  });

  it("erro de banco sem classe conhecida mantém a frase genérica", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      limite_aceite: { data: null, error: { code: "XX000", message: "boom" } },
    });
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 98 },
    });
    expect(r).toEqual({ ok: false, error: "Falha ao salvar o limite." });
  });

  it("valor igual à norma é permitido (restaurar default)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      limite_aceite: { data: { id: "lim-2" }, error: null },
    });
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "tolerancia_teor",
      valores: { pp_ate_20_rap: 0.7, pp_20_30_rap: 0.4, pp_acima_30_rap: 0.3 },
    });
    expect(r.ok).toBe(true);
  });

  it("rejeita valor inválido no zod antes da regra", async () => {
    supabaseMock = buildSupabase({});
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 150 }, // > 100 falha no zod max
    });
    expect(r.ok).toBe(false);
  });

  it("T-187: faixa_temperatura com pa_ligante_c=55 não é 'frouxo' (escolha de ligante, não tolerância)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      limite_aceite: { data: { id: "lim-ft" }, error: null },
    });
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "faixa_temperatura",
      valores: { aplicacao_tol_c: 5, ambiente_min_c: 10, trafego_max_c: 46, pa_ligante_c: 55 },
    });
    expect(r).toEqual({ ok: true, id: "lim-ft" });
  });

  it("T-187: pa_ligante_c fora de 46–90 °C falha no zod", async () => {
    supabaseMock = buildSupabase({});
    const r = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "faixa_temperatura",
      valores: { aplicacao_tol_c: 5, ambiente_min_c: 10, trafego_max_c: 46, pa_ligante_c: 95 },
    });
    expect(r.ok).toBe(false);
  });
});

/**
 * T-134 — regressão do `.is("obra_id", obraId)`.
 *
 * `is` do PostgREST só aceita `null`/`true`/`false`. Com um UUID o filtro
 * **nunca casa, silenciosamente** (sem exceção) — então a 2ª gravação de um
 * override de obra caía no ramo de INSERT e colidia com o unique index
 * `ux_limite_aceite_escopo_tipo` (mig 0044): limite por obra era criável mas
 * não editável.
 *
 * O `buildSupabase` do topo deste arquivo NÃO reproduz isso — seu `eq`/`is`
 * são no-ops que ignoram os argumentos. Por isso aqui vai uma tabela fake em
 * memória que **modela a semântica real do `.is()`**: valor não-booleano/não-
 * null marca a query como inválida e nenhuma linha casa.
 *
 * Testa comportamento (a 2ª gravação atualiza a mesma linha), não qual método
 * foi chamado. Fake e abordagem vindos do PR #39, que diagnosticou o mesmo bug
 * em paralelo — adotados aqui por serem mais fortes que a versão original
 * desta task, que assertava o operador (detalhe de implementação).
 */
function createFakePostgrest(appUserRow: { tenant_id: string } | null) {
  const limiteRows: Array<Record<string, unknown>> = [];
  let nextId = 1;

  function limiteTable() {
    const predicates: Array<(r: Record<string, unknown>) => boolean> = [];
    let invalid = false;
    let mode: "select" | "update" = "select";
    let updatePayload: Record<string, unknown> = {};

    const chain = {
      eq(col: string, val: unknown) {
        if (mode === "update") {
          const idx = limiteRows.findIndex((r) => r.id === val);
          if (idx >= 0) limiteRows[idx] = { ...limiteRows[idx], ...updatePayload };
          return Promise.resolve({ error: null });
        }
        predicates.push((r) => r[col] === val);
        return chain;
      },
      is(col: string, val: unknown) {
        // A regra que o código de produção precisa respeitar.
        if (val === null || val === true || val === false) {
          predicates.push((r) => r[col] === val);
        } else {
          invalid = true;
        }
        return chain;
      },
      select() {
        return chain;
      },
      update(payload: Record<string, unknown>) {
        mode = "update";
        updatePayload = payload;
        return chain;
      },
      insert(payload: Record<string, unknown>) {
        const row = { id: `lim-${nextId++}`, ...payload };
        limiteRows.push(row);
        return {
          select: () => ({
            single: () => Promise.resolve({ data: { id: row.id }, error: null }),
          }),
        };
      },
      maybeSingle() {
        if (invalid) return Promise.resolve({ data: null, error: null });
        const match = limiteRows.find((r) => predicates.every((p) => p(r)));
        return Promise.resolve({ data: match ?? null, error: null });
      },
    };
    return chain;
  }

  return {
    rows: limiteRows,
    from(table: string) {
      if (table === "app_user") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: appUserRow, error: null }),
            }),
          }),
        };
      }
      if (table === "limite_aceite") return limiteTable();
      throw new Error(`tabela inesperada: ${table}`);
    },
  };
}

describe("T-134: salvarLimiteAceite — 2ª gravação edita, não duplica", () => {
  it("override de OBRA reaproveita a linha existente (o caso que o bug quebrava)", async () => {
    // Arrange
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;

    // Act
    const primeira = await salvarLimiteAceite({
      obraId: "obra-1",
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 98 },
    });
    const segunda = await salvarLimiteAceite({
      obraId: "obra-1",
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 99 },
    });

    // Assert
    expect(primeira.ok).toBe(true);
    expect(segunda.ok).toBe(true);
    if (primeira.ok && segunda.ok) expect(segunda.id).toBe(primeira.id);
  });

  it("default do TENANT (obraId null) também reaproveita — nunca foi afetado, guarda contra regressão", async () => {
    // Arrange
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;

    // Act
    const primeira = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 98 },
    });
    const segunda = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 99 },
    });

    // Assert
    expect(primeira.ok).toBe(true);
    expect(segunda.ok).toBe(true);
    if (primeira.ok && segunda.ok) expect(segunda.id).toBe(primeira.id);
  });

  it("escopos distintos (obra vs tenant) não se confundem", async () => {
    // Arrange
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;

    // Act
    const doTenant = await salvarLimiteAceite({
      obraId: null,
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 98 },
    });
    const daObra = await salvarLimiteAceite({
      obraId: "obra-1",
      justificativa: "Justificativa de teste",
      tipo: "meta_gc",
      valores: { min_percent: 99 },
    });

    // Assert — linhas diferentes, o override não sobrescreveu o default
    expect(doTenant.ok).toBe(true);
    expect(daObra.ok).toBe(true);
    if (doTenant.ok && daObra.ok) expect(daObra.id).not.toBe(doTenant.id);
  });
});

/**
 * T-227 S1.4 — calibração: só o tenant afrouxa a norma; a obra só aperta o
 * valor efetivo do tenant. Toda gravação exige justificativa.
 */
describe("T-227 S1.4: salvarLimiteAceite — calibração por nível", () => {
  const J = "Contrato aditivo 12";

  it("tenant grava valor MAIS FROUXO que a norma com justificativa e grava a justificativa", async () => {
    const fake = createFakePostgrest({ tenant_id: TENANT_ID });
    supabaseMock = fake as never;
    const r = await salvarLimiteAceite({
      obraId: null, tipo: "meta_gc", valores: { min_percent: 90 }, justificativa: J,
    });
    expect(r.ok).toBe(true);
    expect(fake.rows[0].justificativa).toBe(J);
  });

  it("update também leva a justificativa nova", async () => {
    const fake = createFakePostgrest({ tenant_id: TENANT_ID });
    supabaseMock = fake as never;
    await salvarLimiteAceite({ obraId: null, tipo: "meta_gc", valores: { min_percent: 90 }, justificativa: J });
    await salvarLimiteAceite({ obraId: null, tipo: "meta_gc", valores: { min_percent: 91 }, justificativa: "Outra" });
    expect(fake.rows).toHaveLength(1);
    expect(fake.rows[0].justificativa).toBe("Outra");
  });

  it("obra mais frouxa que o efetivo do tenant é recusada com fieldErrors no campo", async () => {
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;
    await salvarLimiteAceite({ obraId: null, tipo: "meta_gc", valores: { min_percent: 95 }, justificativa: J });
    const r = await salvarLimiteAceite({
      obraId: "obra-1", tipo: "meta_gc", valores: { min_percent: 90 }, justificativa: J,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fieldErrors?.min_percent).toBe("A obra só pode apertar o limite do cliente, nunca afrouxar.");
    }
  });

  it("falha ao ler o limite do tenant recusa a gravação da obra (não cai para a norma)", async () => {
    const fake = createFakePostgrest({ tenant_id: TENANT_ID });
    let primeira = true;
    supabaseMock = {
      ...fake,
      from(table: string) {
        const t = fake.from(table) as Record<string, unknown>;
        if (table !== "limite_aceite" || !primeira) return t;
        primeira = false;
        const falha = {
          select: () => falha,
          eq: () => falha,
          is: () => falha,
          maybeSingle: () => Promise.resolve({ data: null, error: { message: "boom", code: "08006" } }),
        };
        return falha;
      },
    } as never;
    const r = await salvarLimiteAceite({
      // 98 aperta a norma (97): com a leitura falhando, cair para a norma aceitaria sem conferir o tenant.
      obraId: "obra-1", tipo: "meta_gc", valores: { min_percent: 98 }, justificativa: J,
    });
    expect(r.ok).toBe(false);
    expect(fake.rows).toHaveLength(0);
  });

  it("obra mais frouxa que a norma mas mais apertada que um tenant afrouxado é aceita", async () => {
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;
    await salvarLimiteAceite({ obraId: null, tipo: "meta_gc", valores: { min_percent: 90 }, justificativa: J });
    const r = await salvarLimiteAceite({
      obraId: "obra-1", tipo: "meta_gc", valores: { min_percent: 95 }, justificativa: J,
    });
    expect(r.ok).toBe(true);
  });

  it("obra mais apertada que o tenant é aceita; sem linha de tenant a referência é a norma", async () => {
    supabaseMock = createFakePostgrest({ tenant_id: TENANT_ID }) as never;
    const semTenantFrouxo = await salvarLimiteAceite({
      obraId: "obra-2", tipo: "meta_gc", valores: { min_percent: 90 }, justificativa: J,
    });
    expect(semTenantFrouxo.ok).toBe(false);
    await salvarLimiteAceite({ obraId: null, tipo: "meta_gc", valores: { min_percent: 98 }, justificativa: J });
    const r = await salvarLimiteAceite({
      obraId: "obra-1", tipo: "meta_gc", valores: { min_percent: 99 }, justificativa: J,
    });
    expect(r.ok).toBe(true);
  });

  it.each(["", "   "])("justificativa %j é recusada com fieldErrors.justificativa, sem ir ao banco", async (j) => {
    supabaseMock = buildSupabase({});
    requireUserMock.mockClear();
    const r = await salvarLimiteAceite({
      obraId: null, tipo: "meta_gc", valores: { min_percent: 98 }, justificativa: j,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors?.justificativa).toBeTruthy();
    expect(requireUserMock).not.toHaveBeenCalled();
  });
});

/**
 * T-227 S2.2 — leitura e restauração da tabela "Calibração de fichas"
 * (DECISÃO-47). Fake com estado para ver o que foi gravado.
 */
type FakeRow = Record<string, unknown>;
const fakeDb: { limite_aceite: FakeRow[]; auditoria: FakeRow[] } = { limite_aceite: [], auditoria: [] };
const fakeOps: Array<{ op: string; payload?: FakeRow; id?: unknown }> = [];

function fakeTable(table: "limite_aceite" | "auditoria") {
  const filtros: Array<(r: FakeRow) => boolean> = [];
  let mode: "select" | "update" | "delete" = "select";
  let payload: FakeRow | undefined;
  let max = Infinity;
  const aplicar = () => fakeDb[table].filter((r) => filtros.every((f) => f(r))).slice(0, max);
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (c: string, v: unknown) => (filtros.push((r) => r[c] === v), b),
    is: (c: string, v: unknown) => (filtros.push((r) => (r[c] ?? null) === v), b),
    or: () => b,
    order: () => b,
    limit: (n: number) => ((max = n), b),
    update: (p: FakeRow) => ((mode = "update"), (payload = p), b),
    delete: () => ((mode = "delete"), b),
    insert: (p: FakeRow) => {
      fakeOps.push({ op: "insert", payload: p });
      fakeDb[table].push({ id: "novo", ...p });
      return { select: () => ({ single: async () => ({ data: { id: "novo" }, error: null }) }) };
    },
    maybeSingle: async () => ({ data: aplicar()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown) => {
      const alvo = aplicar();
      if (mode === "update") fakeOps.push({ op: "update", payload, id: alvo[0]?.id });
      if (mode === "delete") {
        fakeOps.push({ op: "delete", id: alvo[0]?.id });
        fakeDb[table] = fakeDb[table].filter((r) => !alvo.includes(r));
        return res({ data: null, error: null });
      }
      return res({ data: alvo, error: null });
    },
  };
  return b;
}

function usarFakeDb() {
  supabaseMock = {
    from: (t: string) =>
      t === "app_user"
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { tenant_id: TENANT_ID }, error: null }) }) }) }
        : fakeTable(t as "limite_aceite" | "auditoria"),
  } as never;
}

const linhaLim = (obra_id: string | null, tipo: string, valores: FakeRow): FakeRow => ({
  id: `${tipo}-${obra_id ?? "cli"}`, tenant_id: TENANT_ID, obra_id, tipo, valores,
  contrato_ref: null, criado_em: "", atualizado_em: "",
});

describe("T-227 S2.2 — listCalibracao", () => {
  beforeEach(() => {
    fakeDb.limite_aceite = [];
    fakeDb.auditoria = [];
    fakeOps.length = 0;
    usarFakeDb();
  });

  it("devolve uma linha por LIMITE_PARAMETROS, nível norma sem config", async () => {
    const r = await listCalibracao(null);
    expect(r).toHaveLength(LIMITE_PARAMETROS.length);
    expect(r.find((x) => x.tipo === "meta_gc")).toMatchObject({
      campo: "min_percent", fe_code: "FE22", valorNorma: 97, valorEfetivo: 97, nivel: "norma",
    });
  });

  it("escopo cliente: valor do cliente diferente da norma vira nível cliente", async () => {
    fakeDb.limite_aceite = [linhaLim(null, "meta_gc", { min_percent: 98 })];
    const gc = (await listCalibracao(null)).find((x) => x.tipo === "meta_gc")!;
    expect(gc).toMatchObject({ valorNorma: 97, valorEfetivo: 98, nivel: "cliente" });
  });

  it("escopo obra: obra vence; igual ao de cima = nível de cima; sem linha herda", async () => {
    fakeDb.limite_aceite = [
      linhaLim(null, "meta_gc", { min_percent: 98 }),
      linhaLim("o1", "meta_gc", { min_percent: 99 }),
      linhaLim(null, "dui_rrt", { rrt_min_percent: 75 }),
      linhaLim("o1", "dui_rrt", { rrt_min_percent: 75 }),
    ];
    const r = await listCalibracao("o1");
    expect(r.find((x) => x.tipo === "meta_gc")).toMatchObject({ valorEfetivo: 99, nivel: "obra" });
    expect(r.find((x) => x.tipo === "dui_rrt")).toMatchObject({ valorEfetivo: 75, nivel: "cliente" });
    expect(r.find((x) => x.tipo === "rt_minima")).toMatchObject({ nivel: "norma" });
  });
});

describe("T-227 S2.2 — restaurarCampoLimite", () => {
  beforeEach(() => {
    fakeDb.limite_aceite = [];
    fakeOps.length = 0;
    usarFakeDb();
  });

  it("escopo cliente: restaura o campo à norma com justificativa automática", async () => {
    fakeDb.limite_aceite = [linhaLim(null, "isc_expansao", { ...ISC_EXPANSAO_NORMATIVO, base_isc_min: 90, reforco_isc_min: 25 })];
    const r = await restaurarCampoLimite({ obraId: null, tipo: "isc_expansao", campo: "base_isc_min" });
    expect(r.ok).toBe(true);
    const up = fakeOps.find((o) => o.op === "update")!;
    expect((up.payload!.valores as FakeRow).base_isc_min).toBe(60);
    expect((up.payload!.valores as FakeRow).reforco_isc_min).toBe(25);
    expect(up.payload!.justificativa).toBe("restaurado ao padrão de norma");
  });

  it("apaga a linha do tipo quando todos os campos ficam iguais ao nível de cima", async () => {
    fakeDb.limite_aceite = [linhaLim(null, "meta_gc", { min_percent: 98 })];
    const r = await restaurarCampoLimite({ obraId: null, tipo: "meta_gc", campo: "min_percent" });
    expect(r.ok).toBe(true);
    expect(fakeOps.some((o) => o.op === "delete")).toBe(true);
    expect(fakeOps.some((o) => o.op === "update")).toBe(false);
  });

  it("escopo obra: restaura ao valor do cliente", async () => {
    fakeDb.limite_aceite = [
      linhaLim(null, "isc_expansao", { ...ISC_EXPANSAO_NORMATIVO, base_isc_min: 90, reforco_isc_min: 20 }),
      linhaLim("o1", "isc_expansao", { ...ISC_EXPANSAO_NORMATIVO, base_isc_min: 95, reforco_isc_min: 25 }),
    ];
    await restaurarCampoLimite({ obraId: "o1", tipo: "isc_expansao", campo: "base_isc_min" });
    const up = fakeOps.find((o) => o.op === "update")!;
    expect((up.payload!.valores as FakeRow).base_isc_min).toBe(90);
    expect(up.payload!.justificativa).toBe("restaurado ao padrão de cliente");
  });

  it("sem linha no escopo não grava nada", async () => {
    const r = await restaurarCampoLimite({ obraId: null, tipo: "meta_gc", campo: "min_percent" });
    expect(r.ok).toBe(true);
    expect(fakeOps).toHaveLength(0);
  });

  describe("PA máx do CAP 50/70 (DECISÃO-63: default 1000 = sem teto)", () => {
    const CAP = LIMITE_NORMATIVO_DEFAULTS.cap_50_70;

    it("calibração mostra 1000 como valor de norma e efetivo", async () => {
      const r = await listCalibracao(null);
      expect(r.find((x) => x.tipo === "cap_50_70" && x.campo === "pa_max_c")).toMatchObject({
        valorNorma: SEM_TETO_PA_C, valorEfetivo: SEM_TETO_PA_C, nivel: "norma",
      });
    });

    it("tenant define 54 pelo caminho do painel (base + campo) e restaura ao padrão", async () => {
      const base = await getValoresBaseLimite(null, "cap_50_70");
      expect(base.pa_max_c).toBe(SEM_TETO_PA_C);
      const salvo = await salvarLimiteAceite({ obraId: null, tipo: "cap_50_70", valores: { ...base, pa_max_c: 54 }, justificativa: "116" });
      expect(salvo.ok).toBe(true);
      const r = await restaurarCampoLimite({ obraId: null, tipo: "cap_50_70", campo: "pa_max_c" });
      expect(r.ok).toBe(true);
      expect(fakeOps.some((o) => o.op === "delete")).toBe(true);
    });

    it("obra que sobe pa_min acima do pa_max herdado do tenant é recusada", async () => {
      fakeDb.limite_aceite = [linhaLim(null, "cap_50_70", { ...CAP, pa_max_c: 54 })];
      const base = await getValoresBaseLimite("o1", "cap_50_70");
      expect(base.pa_max_c).toBe(54);
      const r = await salvarLimiteAceite({ obraId: "o1", tipo: "cap_50_70", valores: { ...base, pa_min_c: 60 }, justificativa: "x" });
      expect(r.ok).toBe(false);
      expect(fakeOps.some((o) => o.op === "insert" || o.op === "update")).toBe(false);
    });

    it("restaurar pa_max_c na obra apaga o override (herda de novo), sem gravar cópia", async () => {
      fakeDb.limite_aceite = [
        linhaLim(null, "cap_50_70", { ...CAP, pa_max_c: 54 }),
        linhaLim("o1", "cap_50_70", { ...CAP, pa_max_c: 50 }),
      ];
      const r = await restaurarCampoLimite({ obraId: "o1", tipo: "cap_50_70", campo: "pa_max_c" });
      expect(r.ok).toBe(true);
      expect(fakeOps.some((o) => o.op === "delete")).toBe(true);
      expect(fakeOps.some((o) => o.op === "update" || o.op === "insert")).toBe(false);
    });
  });
});

describe("T-227 S2.2 — listHistoricoLimite", () => {
  beforeEach(() => {
    fakeDb.auditoria = [];
    usarFakeDb();
  });

  it("filtra por tipo e escopo, mais recente primeiro, no máximo 20", async () => {
    fakeDb.auditoria = Array.from({ length: 25 }, (_, i) => ({
      id: `a${i}`, entidade_tipo: "limite_aceite", acao: "UPDATE", user_id: "u1",
      ts: `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00Z`,
      antes: { tipo: "meta_gc", obra_id: null, valores: { min_percent: 97 } },
      depois: { tipo: "meta_gc", obra_id: null, valores: { min_percent: 98 }, justificativa: `j${i}` },
    }));
    fakeDb.auditoria.push({
      id: "outra", entidade_tipo: "limite_aceite", acao: "INSERT", user_id: "u1", ts: "2026-12-01T00:00:00Z",
      antes: null, depois: { tipo: "meta_gc", obra_id: "o1", valores: { min_percent: 99 }, justificativa: "obra" },
    });
    fakeDb.auditoria.push({
      id: "outro_tipo", entidade_tipo: "limite_aceite", acao: "INSERT", user_id: "u1", ts: "2026-12-02T00:00:00Z",
      antes: null, depois: { tipo: "dui_rrt", obra_id: null, valores: { rrt_min_percent: 75 }, justificativa: "x" },
    });
    const h = await listHistoricoLimite("meta_gc", null);
    expect(h).toHaveLength(20);
    expect(h[0]).toMatchObject({ id: "a24", justificativa: "j24", valoresDepois: { min_percent: 98 } });
    expect(h.some((x) => x.id === "outra" || x.id === "outro_tipo")).toBe(false);
    const ho = await listHistoricoLimite("meta_gc", "o1");
    expect(ho.map((x) => x.id)).toEqual(["outra"]);
  });
});
