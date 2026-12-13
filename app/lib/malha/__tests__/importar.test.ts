import { describe, it, expect, vi, beforeEach } from "vitest";
import { importarMalhaSchema } from "../schema";
import { importarMarcos } from "../importar";

const getUserMock = vi.fn();
const rpcMock = vi.fn();
const isAdminMock = vi.fn();
const projetoSelectMock = vi.fn();
const upsertMock = vi.fn();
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
          return { select: () => ({ eq: () => ({ maybeSingle: () => projetoSelectMock() }) }) };
        }
        throw new Error(`tabela inesperada: ${table}`);
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: () => ({ upsert: upsertMock }), rpc: adminRpcMock }),
}));

const warnMock = vi.fn();
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: (...a: unknown[]) => warnMock(...a), info: vi.fn() },
}));

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const PROJETO_ID = "33333333-3333-3333-3333-333333333333";

function marco(over: Record<string, unknown> = {}) {
  return {
    linha: 1,
    rodovia: "BR-116/BA",
    uf: "BA",
    km: 422.5,
    rodovia_coincidente: null,
    km_coincidente: null,
    lon: -38.96,
    lat: -12.22,
    atributos: { km_snv: 422.871, trecho_snv: "116BBA0690", acostamento_atual: true },
    extras: { "Situação (SNV)": "Divergente (>100 m ou >150 m)" },
    ...over,
  };
}

describe("T-169 importarMalhaSchema — o servidor não confia no parser do navegador (§8)", () => {
  it("aceita lote bem formado", () => {
    expect(importarMalhaSchema.safeParse({ marcos: [marco()] }).success).toBe(true);
  });

  it.each([
    ["rodovia sem UF", { rodovia: "BR-116" }],
    ["UF diferente do sufixo", { uf: "PE" }],
    ["km negativo", { km: -1 }],
    ["latitude fora do mundo", { lat: -95 }],
    ["coincidente pela metade", { rodovia_coincidente: "BR-324/BA" }],
    ["atributo fora do padrão", { atributos: { inventado: "x" } }],
    ["atributo com tipo inválido", { atributos: { km_snv: { $gt: 1 } } }],
  ])("recusa %s", (_, over) => {
    expect(importarMalhaSchema.safeParse({ marcos: [marco(over)] }).success).toBe(false);
  });

  it("recusa lote vazio e lote acima de 1000 marcos", () => {
    expect(importarMalhaSchema.safeParse({ marcos: [] }).success).toBe(false);
    const muitos = Array.from({ length: 1001 }, (_, i) => marco({ km: i / 10 }));
    expect(importarMalhaSchema.safeParse({ marcos: muitos }).success).toBe(false);
  });

  it("recusa endereço repetido no mesmo lote (o upsert falharia no banco)", () => {
    expect(importarMalhaSchema.safeParse({ marcos: [marco(), marco({ linha: 2 })] }).success).toBe(false);
  });
});

describe("T-169 importarMarcos — autorização e gravação", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: { id: USER_ID } } });
    rpcMock.mockResolvedValue({ data: false, error: null });
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: true } });
    projetoSelectMock.mockResolvedValue({ data: { id: PROJETO_ID, tenant_id: TENANT_ID } });
    upsertMock.mockResolvedValue({ error: null });
    adminRpcMock.mockResolvedValue({ data: 0, error: null });
  });

  it("sem sessão → 401, sem tocar no banco", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    expect(r).toMatchObject({ ok: false, status: 401 });
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("não-admin → 403", async () => {
    isAdminMock.mockResolvedValue({ data: { is_tenant_admin: false } });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("concessão invisível pela RLS (outro tenant) → 403", async () => {
    projetoSelectMock.mockResolvedValue({ data: null });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it("id de concessão malformado → 400", async () => {
    const r = await importarMarcos("nao-e-uuid", { marcos: [marco()] });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("corpo inválido → 400 com a linha do marco", async () => {
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco({ linha: 37, uf: "PE" })] });
    expect(r).toMatchObject({ ok: false, status: 400 });
    if (!r.ok) expect(r.erro).toMatch(/linha 37/);
  });

  it("grava por upsert na chave natural, com tenant da concessão e geometria EWKT", async () => {
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    expect(r).toEqual({ ok: true, gravados: 1, obrasRenomeadas: 0 });
    const [linhas, opcoes] = upsertMock.mock.calls[0];
    expect(opcoes).toEqual({ onConflict: "projeto_id,rodovia,km" });
    expect(linhas[0]).toMatchObject({
      tenant_id: TENANT_ID,
      projeto_id: PROJETO_ID,
      rodovia: "BR-116/BA",
      km: 422.5,
      geom: "SRID=4326;POINT(-38.96 -12.22)",
      atributos: { km_snv: 422.871 },
    });
    expect(linhas[0]).not.toHaveProperty("linha");
  });

  it("T-208: lote que não é o último não renomeia nada (final ausente ou false)", async () => {
    adminRpcMock.mockResolvedValue({ data: 3, error: null });
    const r1 = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    const r2 = await importarMarcos(PROJETO_ID, { marcos: [marco()], final: false });
    expect(adminRpcMock).not.toHaveBeenCalled();
    expect(r1).toEqual({ ok: true, gravados: 1, obrasRenomeadas: 0 });
    expect(r2).toEqual({ ok: true, gravados: 1, obrasRenomeadas: 0 });
  });

  it("T-208: último lote (final: true) renomeia as obras automáticas da concessão, uma vez, e devolve quantas", async () => {
    adminRpcMock.mockResolvedValue({ data: 3, error: null });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()], final: true });
    // T-281: depois da renomeação, uma segunda chamada atualiza os trechos homogêneos.
    expect(adminRpcMock).toHaveBeenCalledTimes(2);
    expect(adminRpcMock).toHaveBeenNthCalledWith(1, "obra_renomear_automaticas", { p_projeto: PROJETO_ID });
    expect(adminRpcMock).toHaveBeenNthCalledWith(2, "obra_hierarquia_recalcular", { p_projeto: PROJETO_ID });
    expect(r).toEqual({ ok: true, gravados: 1, obrasRenomeadas: 3 });
  });

  it("T-208: falha da renomeação não desfaz a importação — avisa no log e devolve 0", async () => {
    adminRpcMock.mockImplementation((nome: string) =>
      Promise.resolve(nome === "obra_renomear_automaticas" ? { data: null, error: { message: "boom" } } : { data: 1, error: null })
    );
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()], final: true });
    expect(r).toEqual({ ok: true, gravados: 1, obrasRenomeadas: 0 });
    expect(warnMock).toHaveBeenCalled();
  });

  it("T-281: falha ao atualizar os trechos homogêneos vira aviso no resultado, sem desfazer a importação", async () => {
    adminRpcMock.mockImplementation((nome: string) =>
      Promise.resolve(nome === "obra_hierarquia_recalcular" ? { data: null, error: { message: "boom" } } : { data: 3, error: null })
    );
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()], final: true });
    expect(r).toEqual({
      ok: true,
      gravados: 1,
      obrasRenomeadas: 3,
      aviso: 'A malha foi importada, mas os trechos homogêneos não foram atualizados. Abra Trechos homogêneos e use "Recalcular a partir da malha".',
    });
  });

  it("T-281: hierarquia atualizada → sem aviso no resultado", async () => {
    adminRpcMock.mockResolvedValue({ data: 3, error: null });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()], final: true });
    expect(r).not.toHaveProperty("aviso");
  });

  it("endereço coincidente já usado por outro marco (23505) → 400 legível", async () => {
    upsertMock.mockResolvedValue({ error: { code: "23505", message: "duplicate key" } });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("falha inesperada do banco → 500 sem vazar a mensagem do Postgres", async () => {
    upsertMock.mockResolvedValue({ error: { code: "XX000", message: "segredo interno" } });
    const r = await importarMarcos(PROJETO_ID, { marcos: [marco()] });
    expect(r).toMatchObject({ ok: false, status: 500 });
    if (!r.ok) expect(r.erro).not.toMatch(/segredo/);
  });
});
