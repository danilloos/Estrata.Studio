import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: {} as Record<string, (args: Record<string, unknown>) => unknown>,
  rpcCalls: [] as string[],
  tabelas: {} as Record<string, unknown>,
  inserts: [] as { tabela: string; linhas: unknown }[],
  updates: [] as { tabela: string; patch: Record<string, unknown> }[],
  adminUpdates: [] as { tabela: string; patch: Record<string, unknown> }[],
  txCalls: [] as string[],
  txSql: [] as { sql: string; values: unknown[] }[],
  /** Linhas devolvidas pelo `select` dentro da transação (camadas atuais + contagem de ensaios). */
  txSelect: [] as Record<string, unknown>[],
  bulk: [] as { rows: Record<string, unknown>[]; cols: string[] }[],
  /** `tx(objeto, ...colunas)` fora de insert em lote: o SET de um update linha a linha. */
  sets: [] as { row: Record<string, unknown>; cols: string[] }[],
  eqs: [] as { tabela: string; adm: boolean; col: string; val: unknown }[],
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
  selects: [] as { tabela: string; cols: string }[],
  sqlFalha: null as unknown,
  begin: 0,
  ranges: [] as { tabela: string; de: number; ate: number }[],
  teto: Infinity,
  ctx: { isTenantAdmin: false, isPlatformAdmin: false } as Record<string, boolean>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  autorizar: async () => ({ userId: "u1", tenantId: "t1", ...h.ctx }),
  podeAdministrar: (c: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));

function cadeia(tabela: string, adm: boolean) {
  const c: Record<string, unknown> = {};
  const volta = () => c;
  for (const m of ["order", "limit", "is"]) c[m] = volta;
  c.select = (cols: string) => {
    h.selects.push({ tabela, cols });
    return c;
  };
  for (const op of ["gte", "lte", "ilike"]) {
    c[op] = (col: string, val: unknown) => {
      h.filtros.push({ tabela, op, col, val });
      return c;
    };
  }
  c.eq = (col: string, val: unknown) => {
    h.eqs.push({ tabela, adm, col, val });
    return c;
  };
  c.insert = (linhas: unknown) => {
    h.inserts.push({ tabela, linhas });
    return c;
  };
  c.update = (patch: Record<string, unknown>) => {
    (adm ? h.adminUpdates : h.updates).push({ tabela, patch });
    return c;
  };
  let faixa: [number, number] | null = null;
  c.range = (de: number, ate: number) => {
    faixa = [de, ate];
    h.ranges.push({ tabela, de, ate });
    return c;
  };
  const resp = () => {
    const r = (tabela in h.tabelas ? h.tabelas[tabela] : { data: null, error: null }) as { data: unknown; error: unknown };
    // Com `range`, o "Data API" devolve só a faixa pedida (até `h.teto` linhas).
    if (faixa && Array.isArray(r.data)) {
      const [de, ate] = faixa;
      return { ...r, data: r.data.slice(de, Math.min(ate + 1, de + h.teto)) };
    }
    return r;
  };
  c.maybeSingle = async () => resp();
  c.single = async () => resp();
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(resp()).then(ok);
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => cadeia(t, false),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.rpcCalls.push(fn);
      return { data: h.rpc[fn] ? h.rpc[fn](args) : null, error: null };
    },
  }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: (t: string) => cadeia(t, true) }),
  adminSql: () => ({
    begin: async (fn: (tx: unknown) => Promise<void>) => {
      h.begin += 1;
      if (h.sqlFalha) throw h.sqlFalha;
      const tx = (...args: unknown[]) => {
        if (Array.isArray(args[0]) && "raw" in (args[0] as object)) {
          const sql = (args[0] as string[]).join("?").trim();
          h.txCalls.push(sql.split(" ")[0]);
          h.txSql.push({ sql, values: args.slice(1) });
          if (sql.startsWith("select")) return h.txSelect;
        } else if (Array.isArray(args[0])) {
          h.bulk.push({ rows: args[0] as Record<string, unknown>[], cols: args.slice(1) as string[] });
        } else if (args[0] && typeof args[0] === "object") {
          h.sets.push({ row: args[0] as Record<string, unknown>, cols: args.slice(1) as string[] });
        }
        return [];
      };
      await fn(tx);
    },
  }),
}));

import {
  resolverPosicao,
  createSondagem,
  salvarCamadas,
  salvarSpt,
  salvarNa,
  salvarManobras,
  conferirSondagem,
  excluirSondagem,
  updateSondagem,
  listUnidades,
  listSondagens,
} from "../queries";
import { SONDAGEM_FORM_SCHEMA, type CamadaForm } from "../schema";

const pt = (lng: number, lat: number) => ({ type: "Point", coordinates: [lng, lat] });

beforeEach(() => {
  h.rpc = {};
  h.rpcCalls = [];
  h.tabelas = {};
  h.inserts = [];
  h.updates = [];
  h.adminUpdates = [];
  h.txCalls = [];
  h.txSql = [];
  h.txSelect = [];
  h.bulk = [];
  h.sets = [];
  h.eqs = [];
  h.filtros = [];
  h.selects = [];
  h.sqlFalha = null;
  h.begin = 0;
  h.ranges = [];
  h.teto = Infinity;
  h.ctx = { isTenantAdmin: false, isPlatformAdmin: false };
});

describe("resolverPosicao", () => {
  it("km sem malha → erro de campo", async () => {
    const r = await resolverPosicao("p1", { modo: "km", rodovia: "BR-116/BA", km: 56.3 });
    expect(r).toEqual({ ok: false, campo: "posicao.km", erro: "Não há malha cadastrada neste intervalo" });
    // prova de que o mock do client interceptou a chamada
    expect(h.rpcCalls).toContain("sondagem_ponto_por_km");
  });

  it("km com malha → EWKT lng/lat na ordem certa", async () => {
    h.rpc.sondagem_ponto_por_km = () => pt(-41.5, -12.25);
    const r = await resolverPosicao("p1", { modo: "km", rodovia: "BR-116/BA", km: 56.3 });
    expect(r).toMatchObject({ ok: true, geom: "SRID=4326;POINT(-41.5 -12.25)", km: 56.3, km_origem: "informado" });
  });

  it("km com afastamento no último marco avisa que o deslocamento não foi aplicado", async () => {
    h.rpc.sondagem_ponto_por_km = () => pt(-41.5, -12.25); // mesmo ponto com e sem afastamento
    const r = await resolverPosicao("p1", { modo: "km", rodovia: "BR-116/BA", km: 99, lado: "LD", afastamento_m: 30 });
    expect(r.ok && r.avisos.join(" ")).toMatch(/afastamento lateral não foi aplicado/);
  });

  it("UTM corrompida → erro mencionando vírgula decimal", async () => {
    h.rpc.sondagem_utm_para_ponto = () => null;
    const r = await resolverPosicao("p1", {
      modo: "utm", utm_e: 90791327888, utm_n: 9078994.39, utm_fuso: 24, datum: "sirgas2000",
    });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.campo).toBe("posicao.utm_n");
    expect(!r.ok && r.erro).toMatch(/vírgula decimal/);
    expect(h.rpcCalls).toContain("sondagem_utm_para_ponto");
  });

  it("UTM longe da malha → salva sem km e avisa 1 km", async () => {
    h.rpc.sondagem_utm_para_ponto = () => pt(-41, -12);
    h.rpc.sondagem_km_por_ponto = () => [];
    const r = await resolverPosicao("p1", {
      modo: "utm", utm_e: 485284, utm_n: 9078994, utm_fuso: 24, datum: "sirgas2000",
    });
    expect(r).toMatchObject({ ok: true, km: null, rodovia: null, km_origem: null });
    expect(r.ok && r.avisos[0]).toMatch(/1 km/);
  });

  it("latlng perto da malha → km projetado", async () => {
    h.rpc.sondagem_km_por_ponto = () => [{ rodovia: "BR-116/BA", km: "12.345", distancia_eixo_m: "8.5" }];
    const r = await resolverPosicao("p1", { modo: "latlng", lat: -12, lng: -41 });
    expect(r).toMatchObject({ ok: true, rodovia: "BR-116/BA", km: 12.345, km_origem: "projetado", distancia_eixo_m: 8.5 });
  });

  it("latlng perto da malha → lado sai da projeção no eixo (mig 0103); valor desconhecido vira null", async () => {
    h.rpc.sondagem_km_por_ponto = () => [{ rodovia: "BR-116/BA", km: "12.345", distancia_eixo_m: "8.5", lado: "LD" }];
    const r = await resolverPosicao("p1", { modo: "latlng", lat: -12, lng: -41 });
    expect(r).toMatchObject({ ok: true, km_origem: "projetado", lado_projetado: "LD" });

    h.rpc.sondagem_km_por_ponto = () => [{ rodovia: "BR-116/BA", km: "12.345", distancia_eixo_m: "8.5", lado: "norte" }];
    const r2 = await resolverPosicao("p1", { modo: "latlng", lat: -12, lng: -41 });
    expect(r2).toMatchObject({ ok: true, lado_projetado: null });
  });

  it("km informado e coordenada divergentes 350 m → aviso e km_origem informado", async () => {
    h.rpc.sondagem_km_por_ponto = () => [{ rodovia: "BR-116/BA", km: 10, distancia_eixo_m: 5 }];
    // 0,00315° de latitude ≈ 350 m
    h.rpc.sondagem_ponto_por_km = () => pt(-41, -12 + 0.00315);
    const r = await resolverPosicao("p1", { modo: "latlng", lat: -12, lng: -41, rodovia: "BR-116/BA", km: 10 });
    expect(r).toMatchObject({ ok: true, km: 10, km_origem: "informado" });
    expect(r.ok && r.avisos[0]).toMatch(/divergem 3\d\d m/);
  });
});

describe("resolverPosicao — km digitado junto com coordenada", () => {
  const latlng = { modo: "latlng" as const, lat: -12, lng: -41, rodovia: "BR-116/BA", km: 10 };

  it("coordenada a mais de 1 km da malha mantém o aviso mesmo com km digitado", async () => {
    h.rpc.sondagem_km_por_ponto = () => [];
    h.rpc.sondagem_ponto_por_km = () => pt(-41, -12);
    const r = await resolverPosicao("p1", latlng);
    expect(r).toMatchObject({ ok: true, km: 10, rodovia: "BR-116/BA", km_origem: "informado" });
    expect(r.ok && r.avisos.join(" ")).toMatch(/1 km da malha/);
  });

  it("km digitado sem malha não é gravado e avisa que sai do perfil", async () => {
    h.rpc.sondagem_km_por_ponto = () => [{ rodovia: "BR-116/BA", km: 10, distancia_eixo_m: 5 }];
    h.rpc.sondagem_ponto_por_km = () => null;
    const r = await resolverPosicao("p1", latlng);
    expect(r).toMatchObject({ ok: true, km: null, rodovia: null, km_origem: null });
    expect(r.ok && r.avisos.join(" ")).toMatch(/sem malha neste km.*perfil longitudinal/i);
  });

  it("concessão sem malha com km digitado: km nulo e os dois avisos", async () => {
    const r = await resolverPosicao("p1", latlng);
    expect(r).toMatchObject({ ok: true, km: null, rodovia: null, km_origem: null });
    expect(r.ok && r.avisos).toHaveLength(2);
    expect(r.ok && r.avisos.join(" ")).toMatch(/1 km da malha/);
  });
});

describe("createSondagem", () => {
  const form = (posicao: unknown, extra = {}) => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({ codigo: "SP-001", tipo: "spt", prof_final_m: "10", posicao, ...extra });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues));
    return r.data;
  };

  it("cota vazia + malha_cota_no_km → grava cota estimada com origem mdt", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    h.tabelas.sondagem = { data: { id: "s1" }, error: null };
    h.rpc.sondagem_ponto_por_km = () => pt(-41.5, -12.25);
    h.rpc.malha_cota_no_km = () => [{ cota_m: "212.5", fonte: "mdt" }];
    const r = await createSondagem("p1", form({ modo: "km", rodovia: "BR-116/BA", km: "56+300" }));
    expect(r).toEqual({ id: "s1", avisos: [] });
    const ins = h.inserts.find((i) => i.tabela === "sondagem")!.linhas as Record<string, unknown>;
    expect(ins).toMatchObject({
      tenant_id: "t1", projeto_id: "p1", criado_por: "u1", cota_boca_m: 212.5, cota_origem: "mdt",
      coord_origem: "malha", rodovia: "BR-116/BA", km: 56.3, geom: "SRID=4326;POINT(-41.5 -12.25)",
    });
  });

  it("concessão sem malha + latlng → salva só com a coordenada, km nulo e aviso", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    h.tabelas.sondagem = { data: { id: "s2" }, error: null };
    const r = await createSondagem("p1", form({ modo: "latlng", lat: "-12,5", lng: "-41,25" }));
    expect(r.id).toBe("s2");
    expect(r.avisos[0]).toMatch(/1 km/);
    const ins = h.inserts.find((i) => i.tabela === "sondagem")!.linhas as Record<string, unknown>;
    expect(ins).toMatchObject({ km: null, rodovia: null, coord_origem: "latlng", cota_boca_m: null, cota_origem: null });
    expect(ins.geom).toBe("SRID=4326;POINT(-41.25 -12.5)");
  });

  it("km sem malha → erro de campo e nada é gravado", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    const r = await createSondagem("p1", form({ modo: "km", rodovia: "BR-116/BA", km: "1" }));
    expect(r).toMatchObject({ error: "Não há malha cadastrada neste intervalo", campo: "posicao.km" });
    expect(h.inserts.find((i) => i.tabela === "sondagem")).toBeUndefined();
  });

  it("código duplicado vira mensagem em pt-BR", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    h.tabelas.sondagem = { data: null, error: { message: "duplicate key value", code: "23505" } };
    const r = await createSondagem("p1", form({ modo: "latlng", lat: "-12", lng: "-41" }));
    expect(r.error).toBe("Já existe uma sondagem com este código nesta concessão.");
  });
});

describe("salvarCamadas", () => {
  const camada = (de: number, ate: number): CamadaForm => ({ prof_de_m: de, prof_ate_m: ate, descricao: "Areia", lente: false });

  it("camadas sobrepostas são recusadas antes de gravar", async () => {
    h.tabelas.sondagem = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 5, id: "s1" }, error: null };
    const r = await salvarCamadas("s1", [camada(0, 2), camada(1, 3)]);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Camadas sobrepostas/);
    expect(h.begin).toBe(0);
  });

  it("membro que enxerga e atualiza a sondagem substitui as camadas pela conexão do dono", async () => {
    h.tabelas.sondagem = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 5, id: "s1" }, error: null };
    const r = await salvarCamadas("s1", [camada(0, 2), camada(2, 5)]);
    expect(r).toMatchObject({ ok: true, alterado: true });
    expect(h.updates.some((u) => u.tabela === "sondagem" && "atualizado_em" in u.patch)).toBe(true);
    expect(h.begin).toBe(1);
    // select = conteúdo atual (comparação R23) + guard das camadas (ids/ensaios/remessas); sem camada gravada, só insere
    expect(h.txCalls).toEqual(["select", "select", "insert"]);
  });

  it("sem permissão de update (RLS devolve 0 linhas) não escreve nada", async () => {
    // select do pai enxerga; o update pelo client RLS volta vazio
    let n = 0;
    h.tabelas = {
      get sondagem() {
        n += 1;
        return n === 1
          ? { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 5 }, error: null }
          : { data: null, error: null };
      },
    };
    const r = await salvarCamadas("s1", [camada(0, 2)]);
    expect(r.ok).toBe(false);
    expect(h.begin).toBe(0);
  });
});

describe("salvarCamadas — ids das camadas e ensaios ligados (T-193 ponte)", () => {
  const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1" }, error: null };
  const camada = (de: number, ate: number): CamadaForm => ({ prof_de_m: de, prof_ate_m: ate, descricao: "Areia", lente: false });
  // Como o postgres.js devolve: numeric como string, count(*) como string (bigint).
  const atual = (id: string, de: string, ate: string, ensaios: string) => ({ id, prof_de_m: de, prof_ate_m: ate, ensaios });

  it("camadas de intervalo inalterado mantêm o id; a nova recebe id próprio", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "2.00", "3"), atual("c-2", "2.00", "5.00", "0")];
    const r = await salvarCamadas("s1", [camada(0, 2), camada(2, 5), camada(5, 9)]);
    expect(r.ok).toBe(true);
    // As duas gravadas mantêm o id (atualizadas no lugar, por id); só a nova é inserida, com id próprio.
    const { rows, cols } = h.bulk[0];
    expect(cols).toContain("id");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(["c-1", "c-2"]).not.toContain(rows[0].id);
    const ids = h.txSql.filter((q) => q.sql.startsWith("update")).flatMap((q) => q.values);
    expect(ids).toEqual(expect.arrayContaining(["c-1", "c-2"]));
    expect(h.txCalls).not.toContain("delete");
  });

  it("o select do guard é escopado pelo sondagem_id e pelo projeto_id do pai (valores ligados no SQL)", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [];
    await salvarCamadas("s1", [camada(0, 1)]);
    // 1º select = conteúdo atual (R23); o guard das camadas é o que conta ensaios
    const sel = h.txSql.find((q) => q.sql.startsWith("select") && q.sql.includes("ensaio"))!;
    expect(sel.sql).toContain("c.sondagem_id = ?");
    expect(sel.sql).toContain("c.projeto_id = ?");
    expect(sel.values).toEqual(["s1", "p1"]);
  });

  it("ruído de ponto flutuante no intervalo (1.4999999 vs \"1.50\") ainda preserva o id", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "1.50", "2")];
    const r = await salvarCamadas("s1", [camada(0, 1.4999999)]);
    expect(r.ok).toBe(true);
    // Mantém a camada gravada (atualiza por id); não apaga nem reinsere.
    expect(h.txCalls).toEqual(["select", "select", "update"]);
    expect(h.txSql.at(-1)!.values).toContain("c-1");
    expect(h.bulk).toHaveLength(0);
  });

  it("remover camada COM ensaios é recusado, nomeando a camada e a contagem; nada é gravado", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "1.00", "0"), atual("c-2", "1.00", "2.45", "2")];
    const r = await salvarCamadas("s1", [camada(0, 1)]);
    expect(r).toEqual({
      ok: false,
      error: "A camada 1,00–2,45 m tem 2 ensaios ligados. Mova ou exclua os ensaios antes de alterar o intervalo.",
    });
    expect(h.txCalls).toEqual(["select", "select"]);
    expect(h.bulk).toHaveLength(0);
  });

  it("mudar o intervalo de camada com ensaios também é recusado (singular)", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "1.00", "2.45", "1")];
    const r = await salvarCamadas("s1", [camada(1, 3)]);
    expect(r.ok).toBe(false);
    expect(r.error).toBe("A camada 1,00–2,45 m tem 1 ensaio ligado. Mova ou exclua os ensaios antes de alterar o intervalo.");
  });

  it("remover camada SEM ensaios segue normalmente", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "1.00", "0"), atual("c-2", "1.00", "2.45", "0")];
    const r = await salvarCamadas("s1", [camada(0, 1)]);
    expect(r).toMatchObject({ ok: true, alterado: true });
    // c-2 sai (delete pelo id); c-1 segue (atualizada no lugar, sem reinserir).
    expect(h.txCalls).toEqual(["select", "select", "delete", "update"]);
    expect(h.txSql.find((q) => q.sql.startsWith("delete"))!.values).toContain("c-2");
    expect(h.bulk).toHaveLength(0);
  });

  it("outras filhas (SPT) não passam pela reconciliação nem ganham coluna id", async () => {
    h.tabelas.sondagem = pai;
    await salvarSpt("s1", [{ prof_m: 1, pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15 } as never]);
    expect(h.txCalls).toEqual(["select", "delete", "insert"]);
    expect(h.bulk[0].cols).not.toContain("id");
  });
});

describe("excluirSondagem", () => {
  it("não-admin é recusado e nada é gravado", async () => {
    const r = await excluirSondagem("s1");
    expect(r).toEqual({ ok: false, error: "Sem permissão para esta operação." });
    expect(h.adminUpdates).toHaveLength(0);
  });

  it("admin com sondagem visível grava excluido_em pelo admin client", async () => {
    h.ctx = { isTenantAdmin: true, isPlatformAdmin: false };
    h.tabelas.sondagem = { data: { id: "s1" }, error: null };
    const r = await excluirSondagem("s1");
    expect(r).toEqual({ ok: true });
    expect(h.adminUpdates[0].tabela).toBe("sondagem");
    expect(typeof h.adminUpdates[0].patch.excluido_em).toBe("string");
  });

  it("admin sem visibilidade da sondagem (outro tenant) não exclui", async () => {
    h.ctx = { isTenantAdmin: true, isPlatformAdmin: false };
    const r = await excluirSondagem("s9");
    expect(r.ok).toBe(false);
    expect(h.adminUpdates).toHaveLength(0);
  });

  it("testemunho em envio ao laboratório: a recusa do banco vira frase que diz o que fazer", async () => {
    h.ctx = { isTenantAdmin: true, isPlatformAdmin: false };
    h.tabelas.sondagem = { data: { id: "s1" }, error: { code: "23514", message: "Este testemunho está em um envio ao laboratório." } };
    expect(await excluirSondagem("s1")).toEqual({ ok: false, error: expect.stringMatching(/envio ao laboratório.*(retire|cancele)/i) });
  });
});

describe("substituirFilhas — colunas fixas por tabela", () => {
  const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1" }, error: null };
  const base = { prof_de_m: 0, prof_ate_m: 1, descricao: "A", lente: false };

  it("linha 0 sem cor e linha 1 com cor: mesmas colunas, ausentes viram null", async () => {
    h.tabelas.sondagem = pai;
    const r = await salvarCamadas("s1", [
      { ...base } as CamadaForm,
      { ...base, prof_de_m: 1, prof_ate_m: 2, cor: "marrom" } as CamadaForm,
    ]);
    expect(r.ok).toBe(true);
    const { rows, cols } = h.bulk[0];
    expect(cols).toContain("cor");
    expect(cols).toEqual(expect.arrayContaining(["tenant_id", "projeto_id", "sondagem_id", "unidade_id"]));
    expect(rows[0].cor).toBeNull();
    expect(rows[1].cor).toBe("marrom");
    for (const row of rows) for (const c of cols) expect(row[c]).not.toBeUndefined();
  });

  it("linha 0 com cor e linha 1 sem: o valor da linha 0 não vaza e a 1 vira null", async () => {
    h.tabelas.sondagem = pai;
    await salvarCamadas("s1", [
      { ...base, cor: "marrom" } as CamadaForm,
      { ...base, prof_de_m: 1, prof_ate_m: 2 } as CamadaForm,
    ]);
    const { rows, cols } = h.bulk[0];
    expect(cols).toContain("cor");
    expect(rows.map((r) => r.cor)).toEqual(["marrom", null]);
    for (const row of rows) for (const c of cols) expect(row[c]).not.toBeUndefined();
  });

  it("SPT: golpes ausentes numa linha viram null, colunas idênticas", async () => {
    h.tabelas.sondagem = pai;
    await salvarSpt("s1", [
      { prof_m: 1, pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15 } as never,
      { prof_m: 2, golpes_1: 3, pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15 } as never,
    ]);
    const { rows, cols } = h.bulk[0];
    expect(cols).toContain("golpes_1");
    expect(rows.map((r) => r.golpes_1)).toEqual([null, 3]);
  });

  it("apaga escopado por sondagem_id e projeto_id do pai lido sob RLS", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [{ id: "c-9", prof_de_m: "50.00", prof_ate_m: "60.00", ensaios: "0", remessas: "0" }];
    await salvarCamadas("s1", [{ ...base } as CamadaForm]);
    const del = h.txSql.find((q) => q.sql.startsWith("delete"))!;
    expect(del.sql).toMatch(/sondagem_id/);
    expect(del.sql).toMatch(/projeto_id/);
    expect(del.values).toEqual(expect.arrayContaining(["c-9", "s1", "p1"]));
  });
});

describe("FK composta → mensagem em pt-BR", () => {
  const form = () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      codigo: "SP-001", tipo: "spt", prof_final_m: "10",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
    });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues));
    return r.data;
  };

  it("furo de origem de outra concessão", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    h.tabelas.sondagem = {
      data: null,
      error: { code: "23503", message: 'violates foreign key constraint "sondagem_origem_fk"' },
    };
    const r = await createSondagem("p1", form());
    expect(r.error).toBe("Furo de origem não pertence a esta concessão.");
  });

  it("unidade geotécnica de outra concessão nas camadas (erro do postgres.js)", async () => {
    h.tabelas.sondagem = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 5, id: "s1" }, error: null };
    h.sqlFalha = Object.assign(new Error("violates foreign key constraint"), {
      code: "23503",
      constraint_name: "sondagem_camada_unidade_fk",
    });
    const r = await salvarCamadas("s1", [{ prof_de_m: 0, prof_ate_m: 1, descricao: "A", lente: false }]);
    expect(r.error).toBe("Unidade geotécnica não pertence a esta concessão.");
  });
});

describe("excluirSondagem — escopo da escrita pelo dono", () => {
  it("o soft-delete filtra por id, tenant_id e projeto_id da linha visível", async () => {
    h.ctx = { isTenantAdmin: true, isPlatformAdmin: false };
    h.tabelas.sondagem = { data: { id: "s1", tenant_id: "t1", projeto_id: "p1" }, error: null };
    await excluirSondagem("s1");
    const adm = h.eqs.filter((e) => e.adm && e.tabela === "sondagem").map((e) => [e.col, e.val]);
    expect(adm).toEqual(expect.arrayContaining([["id", "s1"], ["tenant_id", "t1"], ["projeto_id", "p1"]]));
  });
});

describe("conferida → rascunho ao editar", () => {
  const form = () => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      codigo: "SP-001", tipo: "spt", prof_final_m: "10",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
    });
    if (!r.success) throw new Error("form");
    return r.data;
  };
  const AVISO = "Sondagem voltou a rascunho: confira novamente.";

  it("updateSondagem de furo conferido grava status rascunho e avisa", async () => {
    h.tabelas.sondagem = { data: { id: "s1", projeto_id: "p1", status: "conferida" }, error: null };
    const r = await updateSondagem("s1", form());
    expect(r.ok).toBe(true);
    expect(r.avisos).toContain(AVISO);
    const up = h.updates.find((u) => u.tabela === "sondagem" && "codigo" in u.patch)!;
    expect(up.patch.status).toBe("rascunho");
  });

  it("updateSondagem de rascunho não mexe no status", async () => {
    h.tabelas.sondagem = { data: { id: "s1", projeto_id: "p1", status: "rascunho" }, error: null };
    const r = await updateSondagem("s1", form());
    expect(r.avisos).not.toContain(AVISO);
    const up = h.updates.find((u) => u.tabela === "sondagem" && "codigo" in u.patch)!;
    expect("status" in up.patch).toBe(false);
  });

  it("salvar filhas de furo conferido volta a rascunho na mesma transação", async () => {
    h.tabelas.sondagem = {
      data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 5, id: "s1", status: "conferida" },
      error: null,
    };
    const r = await salvarCamadas("s1", [{ prof_de_m: 0, prof_ate_m: 1, descricao: "A", lente: false }]);
    expect(r.ok).toBe(true);
    expect(r.avisos).toContain(AVISO);
    expect(h.begin).toBe(1);
    const up = h.txSql.find((q) => q.sql.startsWith("update"))!;
    expect(up.sql).toMatch(/status/);
    expect(up.values).toEqual(expect.arrayContaining(["s1", "p1"]));
  });
});

describe("conferida só volta a rascunho quando o conteúdo gravado muda (R23)", () => {
  const AVISO = "Sondagem voltou a rascunho: confira novamente.";
  const form = (extra: Record<string, unknown> = {}) => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      codigo: "SP-001", tipo: "spt", prof_final_m: "10", executora: "Geo Bahia", data_inicio: "2026-03-02",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
      ...extra,
    });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues));
    return r.data;
  };
  /** Como o Data API devolve a linha: numeric como texto, geom em GeoJSON, colunas extras. */
  const gravada = (over: Record<string, unknown> = {}) => ({
    data: {
      id: "s1", projeto_id: "p1", tenant_id: "t1", status: "conferida", codigo: "SP-001", tipo: "spt",
      prof_final_m: "10.00", executora: "Geo Bahia", data_inicio: "2026-03-02", rodovia: null, km: null,
      lado: null, afastamento_m: null, geom: { type: "Point", coordinates: [-41, -12] }, coord_origem: "latlng",
      utm_e: null, utm_n: null, utm_fuso: null, datum: null, km_origem: null, distancia_eixo_m: null,
      cota_boca_m: null, cota_origem: null, estaca: null, estaqueamento: null, km_snv: null, datum_inferido: false,
      origem_dado: "concessao", origem_ref: null, data_documento: null,
      criado_em: "2026-03-05T10:00:00Z", ...over,
    },
    error: null,
  });
  const gravouPai = () => h.updates.some((u) => u.tabela === "sondagem" && ("codigo" in u.patch || "status" in u.patch));

  it("pai idêntico: não grava, segue conferida e sem aviso de rascunho (mas passa pela trava de escrita)", async () => {
    h.tabelas.sondagem = gravada();
    const r = await updateSondagem("s1", form());
    expect(r.ok).toBe(true);
    expect(r.alterado).toBe(false);
    expect(r.avisos).not.toContain(AVISO);
    expect(gravouPai()).toBe(false);
    expect(h.updates.some((u) => u.tabela === "sondagem" && "atualizado_em" in u.patch)).toBe(true);
  });

  it("pai idêntico mas sem permissão de escrita (RLS devolve 0 linhas no toque): recusa", async () => {
    let n = 0;
    h.tabelas = {
      get sondagem() {
        n += 1;
        return n === 1 ? gravada() : { data: null, error: null };
      },
    };
    const r = await updateSondagem("s1", form());
    expect(r.ok).toBe(false);
  });

  it("um campo diferente ainda volta a rascunho", async () => {
    h.tabelas.sondagem = gravada({ executora: "Outra" });
    const r = await updateSondagem("s1", form());
    expect(r.alterado).toBe(true);
    expect(r.avisos).toContain(AVISO);
    expect(h.updates.find((u) => u.tabela === "sondagem" && "codigo" in u.patch)!.patch.status).toBe("rascunho");
  });

  it("posição resolvida diferente (geom) também conta como mudança", async () => {
    h.tabelas.sondagem = gravada({ geom: { type: "Point", coordinates: [-41.001, -12] } });
    expect((await updateSondagem("s1", form())).avisos).toContain(AVISO);
  });

  describe("arredondamento decimal do Postgres (nunca falso idêntico)", () => {
    it.each([
      ["2.50", "2.5", false], ["10.45", "10,45", false], ["2.50", "2.504", false],
      ["2.50", "2.505", true], ["1.10", "1.15", true], ["0.28", "0.285", true],
    ])("pai: gravado %s, digitado %s → alterado=%s", async (gravado, digitado, alterado) => {
      h.tabelas.sondagem = gravada({ prof_final_m: gravado });
      const r = await updateSondagem("s1", form({ prof_final_m: digitado }));
      expect(r.alterado).toBe(alterado);
      expect(gravouPai()).toBe(alterado);
    });

    it.each([["-2.500", "-2.5", false], ["-2.500", "-2.5005", true]])(
      "cota negativa: gravado %s, digitado %s → alterado=%s",
      async (gravado, digitado, alterado) => {
        h.tabelas.sondagem = gravada({ cota_boca_m: gravado, cota_origem: "levantamento_rn" });
        const r = await updateSondagem("s1", form({ cota_boca_m: digitado, cota_origem: "levantamento_rn" }));
        expect(r.alterado).toBe(alterado);
      }
    );

    it.each([["12.50", 12.5, false], ["12.50", 12.505, true], ["1.10", 1.15, true]])(
      "filha (camadas): umidade gravada %s, enviada %s → alterado=%s",
      async (gravado, enviado, alterado) => {
        h.tabelas.sondagem = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1", status: "conferida" }, error: null };
        h.txSelect = [{ prof_de_m: "0.00", prof_ate_m: "2.00", descricao: "Areia", cor: null, consistencia_compacidade: null, origem: null,
          funcao_pavimento: null, material_pavimento: null, unidade_id: null, lente: "false", amostra_codigo: null, hrb: null,
          sucs: null, mct: null, umidade_pct: gravado, observacao: null }];
        const r = await salvarCamadas("s1", [{ prof_de_m: 0, prof_ate_m: 2, descricao: "Areia", umidade_pct: enviado, lente: false }]);
        expect(r.ok && r.alterado).toBe(alterado);
      }
    );
  });

  const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1", status: "conferida" }, error: null };
  const semEscrita = () => {
    expect(h.txCalls).toEqual(["select"]);
    expect(h.bulk).toHaveLength(0);
  };

  it("camadas idênticas (outra ordem, numeric como texto): nada apagado/inserido, segue conferida", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [
      { prof_de_m: "2.00", prof_ate_m: "9.00", descricao: "Argila", cor: "marrom", consistencia_compacidade: null, origem: null,
        funcao_pavimento: null, material_pavimento: null, unidade_id: null, lente: "false", amostra_codigo: null, hrb: null,
        sucs: null, mct: null, umidade_pct: "12.50", observacao: null },
      { prof_de_m: "0.00", prof_ate_m: "2.00", descricao: "Areia", cor: null, consistencia_compacidade: null, origem: null,
        funcao_pavimento: null, material_pavimento: null, unidade_id: null, lente: "false", amostra_codigo: null, hrb: null,
        sucs: null, mct: null, umidade_pct: null, observacao: null },
    ];
    const r = await salvarCamadas("s1", [
      { prof_de_m: 0, prof_ate_m: 2, descricao: "Areia", lente: false },
      { prof_de_m: 2, prof_ate_m: 9, descricao: "Argila", cor: "marrom", umidade_pct: 12.5, lente: false },
    ]);
    expect(r).toMatchObject({ ok: true, alterado: false });
    semEscrita();
  });

  it("SPT idêntico: nada apagado/inserido", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [{ prof_m: "1.00", golpes_1: "3", golpes_2: "4", golpes_3: "5", pen_1_cm: "15.0", pen_2_cm: "15.0", pen_3_cm: "15.0", amostra_codigo: null, metodo_avanco: null }];
    const r = await salvarSpt("s1", [{ prof_m: 1, golpes_1: 3, golpes_2: 4, golpes_3: 5, pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15 }]);
    expect(r).toEqual({ ok: true, alterado: false });
    semEscrita();
  });

  it("NA idêntico (hora HH:MM contra HH:MM:SS do banco): nada apagado/inserido", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [{ tipo: "24h", data: "2026-03-03", hora: "08:30:00", nao_encontrado: "false", prof_na_m: "3.20", prof_furo_m: "10.00" }];
    const r = await salvarNa("s1", [{ tipo: "24h", data: "2026-03-03", hora: "08:30", nao_encontrado: false, prof_na_m: 3.2, prof_furo_m: 10 }]);
    expect(r).toEqual({ ok: true, alterado: false });
    semEscrita();
  });

  it("manobras idênticas: nada apagado/inserido", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [{ prof_de_m: "10.00", prof_ate_m: "11.50", diametro: "NX", recuperacao_pct: "90.0", rqd_pct: "75.0", grau_alteracao: null, grau_fraturamento: null, observacao: null }];
    const r = await salvarManobras("s1", [{ prof_de_m: 10, prof_ate_m: 11.5, diametro: "NX", recuperacao_pct: 90, rqd_pct: 75 }]);
    expect(r).toEqual({ ok: true, alterado: false });
    semEscrita();
  });

  it("filha com um campo diferente: substitui e volta a rascunho", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [{ prof_m: "1.00", golpes_1: "3", golpes_2: "4", golpes_3: "5", pen_1_cm: "15.0", pen_2_cm: "15.0", pen_3_cm: "15.0", amostra_codigo: null, metodo_avanco: null }];
    const r = await salvarSpt("s1", [{ prof_m: 1, golpes_1: 3, golpes_2: 4, golpes_3: 6, pen_1_cm: 15, pen_2_cm: 15, pen_3_cm: 15 }]);
    expect(r).toEqual({ ok: true, alterado: true, avisos: [AVISO] });
    expect(h.txCalls).toEqual(["select", "delete", "insert", "update"]);
  });
});

describe("updateSondagem — troca de tipo que deixaria filhas órfãs (R17)", () => {
  const form = (tipo: string) => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      codigo: "SP-001", tipo, prof_final_m: "10",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
    });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues));
    return r.data;
  };
  const pai = () => ({ data: { id: "s1", projeto_id: "p1", status: "rascunho" }, error: null });
  const gravouPai = () => h.updates.some((u) => u.tabela === "sondagem" && "codigo" in u.patch);

  it.each([
    ["trado", "sondagem_spt", 12, "Este furo tem 12 cravações SPT gravadas. Apague-as antes de mudar o tipo para Trado."],
    ["spt", "sondagem_manobra", 3, "Este furo tem 3 manobras gravadas. Apague-as antes de mudar o tipo para SPT (percussão)."],
    ["pavimento", "sondagem_na", 1, "Este furo tem 1 leitura de nível d'água gravada. Apague-a antes de mudar o tipo para Sondagem de pavimento."],
  ])("%s com linhas em %s é recusado por campo tipo, sem gravar", async (tipo, tabela, n, msg) => {
    h.tabelas.sondagem = pai();
    h.tabelas[tabela] = { data: null, count: n, error: null };
    const r = await updateSondagem("s1", form(tipo));
    expect(r).toEqual({ ok: false, error: msg, campo: "tipo", avisos: [] });
    expect(gravouPai()).toBe(false);
    // contagem pelo client RLS, escopada ao furo
    expect(h.eqs).toContainEqual({ tabela, adm: false, col: "sondagem_id", val: "s1" });
  });

  it("sem linhas nas listas que somem, a troca é aceita", async () => {
    h.tabelas.sondagem = pai();
    h.tabelas.sondagem_spt = { data: null, count: 0, error: null };
    const r = await updateSondagem("s1", form("trado"));
    expect(r.ok).toBe(true);
    expect(gravouPai()).toBe(true);
  });

  it("linhas em lista que o tipo novo mantém não bloqueiam", async () => {
    h.tabelas.sondagem = pai();
    h.tabelas.sondagem_spt = { data: null, count: 9, error: null };
    h.tabelas.sondagem_na = { data: null, count: 2, error: null };
    expect((await updateSondagem("s1", form("mista"))).ok).toBe(true);
  });

  it("erro ao contar → recusa sem gravar", async () => {
    h.tabelas.sondagem = pai();
    h.tabelas.sondagem_spt = { data: null, count: null, error: { message: "boom" } };
    const r = await updateSondagem("s1", form("trado"));
    expect(r.ok).toBe(false);
    expect(gravouPai()).toBe(false);
  });
});

describe("updateSondagem — troca de tipo com dado de janela ou de testemunho", () => {
  const form = (tipo: string) => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      codigo: "SP-001", tipo, prof_final_m: "10",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
    });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues));
    return r.data;
  };
  const pai = (extra: Record<string, unknown> = {}) => ({
    data: { id: "s1", projeto_id: "p1", status: "rascunho", tipo: "pavimento", ...extra },
    error: null,
  });
  const gravouPai = () => h.updates.some((u) => u.tabela === "sondagem" && "codigo" in u.patch);

  it("pavimento com janela gravada não vira trado: recusa por campo tipo, sem gravar", async () => {
    h.tabelas.sondagem = pai({ janela_comprimento_cm: 50 });
    const r = await updateSondagem("s1", form("trado"));
    expect(r).toEqual({
      ok: false,
      error: "Este furo tem dados da janela de pavimento (dimensões ou defeitos). Apague-os antes de mudar o tipo para Trado.",
      campo: "tipo",
      avisos: [],
    });
    expect(gravouPai()).toBe(false);
  });

  it("janela com defeitos (lista) também conta", async () => {
    h.tabelas.sondagem = pai({ janela_defeitos: ["TTC"] });
    const r = await updateSondagem("s1", form("trado"));
    expect(r.ok).toBe(false);
    expect(r.campo).toBe("tipo");
  });

  it("testemunho com extração gravada não vira pavimento", async () => {
    h.tabelas.sondagem = pai({ tipo: "testemunho" });
    h.tabelas.testemunho_dado = { data: null, count: 1, error: null };
    const r = await updateSondagem("s1", form("pavimento"));
    expect(r.ok).toBe(false);
    expect(r.campo).toBe("tipo");
    expect(r.error).toContain("extração do testemunho");
    expect(gravouPai()).toBe(false);
    expect(h.eqs).toContainEqual({ tabela: "testemunho_dado", adm: false, col: "sondagem_id", val: "s1" });
  });

  it("camada com material por código barra a saída do par pavimento/testemunho", async () => {
    h.tabelas.sondagem = pai();
    h.tabelas.sondagem_camada = { data: [{ material_pavimento_cod: "brita_graduada", estados_pavimento: null }], error: null };
    const r = await updateSondagem("s1", form("trado"));
    expect(r.ok).toBe(false);
    expect(r.error).toContain("material ou estado de pavimento nas camadas");
  });

  it("testemunho para pavimento com camada preenchida e sem extração: aceita", async () => {
    h.tabelas.sondagem = pai({ tipo: "testemunho", pav_faixa: "faixa_1" });
    h.tabelas.sondagem_camada = { data: [{ material_pavimento_cod: "brita_graduada", estados_pavimento: ["sem_alteracao_visivel"] }], error: null };
    h.tabelas.testemunho_dado = { data: null, count: 0, error: null };
    const r = await updateSondagem("s1", form("pavimento"));
    expect(r.ok).toBe(true);
    expect(gravouPai()).toBe(true);
  });

  it("pavimento não vira testemunho, mesmo sem dado nenhum: o banco trocaria o código do furo", async () => {
    h.tabelas.sondagem = pai();
    h.tabelas.sondagem_camada = { data: [], error: null };
    const r = await updateSondagem("s1", form("testemunho"));
    expect(r).toMatchObject({ ok: false, campo: "tipo", error: expect.stringContaining("Cadastre um testemunho novo") });
    expect(gravouPai()).toBe(false);
  });

  it("sem troca de tipo não consulta camadas nem testemunho_dado", async () => {
    h.tabelas.sondagem = pai({ janela_comprimento_cm: 50 });
    await updateSondagem("s1", form("pavimento"));
    expect(h.selects.some((s) => s.tabela === "testemunho_dado")).toBe(false);
  });

  it("erro ao verificar os dados → recusa sem gravar", async () => {
    h.tabelas.sondagem = pai({ tipo: "testemunho" });
    h.tabelas.testemunho_dado = { data: null, count: null, error: { message: "boom" } };
    const r = await updateSondagem("s1", form("pavimento"));
    expect(r.ok).toBe(false);
    expect(gravouPai()).toBe(false);
  });
});

describe("camadas de pavimento: colunas novas, letra do testemunho e comparação de listas (migration 0224/0225)", () => {
  const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1", status: "rascunho" }, error: null };
  const camada = (de: number, ate: number, extra: Record<string, unknown> = {}) =>
    ({ prof_de_m: de, prof_ate_m: ate, descricao: "Base", lente: false, ...extra }) as CamadaForm;

  it("grava material por código, tipo, estados e marcas visuais", async () => {
    h.tabelas.sondagem = pai;
    await salvarCamadas("s1", [
      camada(0, 0.2, {
        funcao_pavimento: "base",
        material_pavimento_cod: "outro",
        tipo_camada_outro: "granular",
        estados_pavimento: ["contaminada_por_finos", "outro"],
        estado_outro_texto: "mancha de óleo",
        estados_visuais: ["contaminada_por_finos"],
      }),
    ]);
    const { rows, cols } = h.bulk[0];
    expect(cols).toEqual(
      expect.arrayContaining(["material_pavimento_cod", "tipo_camada_outro", "estados_pavimento", "estado_outro_texto", "estados_visuais"])
    );
    expect(rows[0].estados_pavimento).toEqual(["contaminada_por_finos", "outro"]);
    expect(rows[0].estado_outro_texto).toBe("mancha de óleo");
  });

  it("camada que mantém o intervalo mantém a letra (CP-0001-A); a nova entra sem letra e depois das que têm", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [{ id: "c-1", prof_de_m: "0.00", prof_ate_m: "0.20", ensaios: "0", sufixo: "B" }];
    await salvarCamadas("s1", [camada(0.2, 0.5), camada(0, 0.2)]);
    // c-1 (letra B) é atualizada no lugar e a letra não vai no comando; a camada nova é inserida sem letra (o banco dá a próxima).
    const { rows, cols } = h.bulk[0];
    expect(cols).not.toContain("sufixo");
    expect(rows).toHaveLength(1);
    expect(rows[0].prof_de_m).toBe(0.2);
    expect(h.sets.every((s) => !s.cols.includes("sufixo"))).toBe(true);
    expect(h.txSql.find((q) => q.sql.startsWith("update"))!.values).toContain("c-1");
  });

  it("mesma lista de estados em outra ordem não conta como mudança", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [
      { prof_de_m: "0.00", prof_ate_m: "0.20", descricao: "Base", lente: false, estados_pavimento: ["mal_compactada", "contaminada_por_finos"] },
    ];
    const r = await salvarCamadas("s1", [camada(0, 0.2, { estados_pavimento: ["contaminada_por_finos", "mal_compactada"] })]);
    expect(r).toMatchObject({ ok: true, alterado: false });
    expect(h.bulk).toHaveLength(0);
  });

  describe("planilha sem as colunas novas (manter)", () => {
    const MANTER = ["material_pavimento_cod", "tipo_camada_outro", "estados_pavimento", "estado_outro_texto", "estados_visuais"] as const;
    const gravada = {
      id: "c-1", prof_de_m: "0.00", prof_ate_m: "0.20", ensaios: "0", remessas: "0", sufixo: null, descricao: "Base", lente: false,
      material_pavimento: "Escória", material_pavimento_cod: "outro", tipo_camada_outro: "granular",
      estados_pavimento: ["contaminada_por_finos"], estado_outro_texto: null, estados_visuais: ["contaminada_por_finos"],
    };

    it("a mesma lista não conta como mudança e não apaga material nem estados", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [gravada];
      const r = await salvarCamadas("s1", [camada(0, 0.2)], MANTER);
      expect(r).toMatchObject({ ok: true, alterado: false });
      expect(h.sets).toHaveLength(0);
    });

    it("muda a descrição e mantém o resto; o texto do material Outro também fica", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [gravada];
      await salvarCamadas("s1", [camada(0, 0.2, { descricao: "Base refeita" })], MANTER);
      expect(h.sets[0].row).toMatchObject({
        descricao: "Base refeita", material_pavimento: "Escória", material_pavimento_cod: "outro", tipo_camada_outro: "granular",
        estados_pavimento: ["contaminada_por_finos"], estados_visuais: ["contaminada_por_finos"],
      });
    });

    it("intervalo mudado: recusa em vez de perder o material e o estado gravados", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [gravada];
      const r = await salvarCamadas("s1", [camada(0, 0.25)], MANTER);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/0,00–0,20 m.*planilha-modelo atual/);
      expect(h.sets).toHaveLength(0);
    });

    it("camada sem material nem estado gravado troca de intervalo como sempre", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [{ ...gravada, material_pavimento_cod: null, tipo_camada_outro: null, estados_pavimento: [], estados_visuais: null }];
      expect(await salvarCamadas("s1", [camada(0, 0.25)], MANTER)).toMatchObject({ ok: true });
    });

    it("função mudada que não aceita o estado mantido: recusa com o intervalo", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [gravada];
      const r = await salvarCamadas("s1", [camada(0, 0.2, { funcao_pavimento: "subleito" })], MANTER);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/0,00–0,20 m.*Contaminada por finos|0,00–0,20 m.*contaminada_por_finos/);
      expect(h.sets).toHaveLength(0);
    });

    it("sem o pedido de manter, o vazio apaga, como no formulário", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [gravada];
      await salvarCamadas("s1", [camada(0, 0.2)]);
      expect(h.sets[0].row).toMatchObject({ material_pavimento_cod: null, estados_pavimento: null });
    });
  });

  it("lista de estados diferente conta como mudança", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [
      { prof_de_m: "0.00", prof_ate_m: "0.20", descricao: "Base", lente: false, estados_pavimento: ["mal_compactada"] },
    ];
    const r = await salvarCamadas("s1", [camada(0, 0.2, { estados_pavimento: ["mal_compactada", "desagregada"] })]);
    expect(r.ok && r.alterado).toBe(true);
  });
});

describe("updateSondagem — lista de defeitos da janela na comparação do pai", () => {
  it("mesma lista em outra ordem: pai idêntico, não grava", async () => {
    h.tabelas.sondagem = {
      data: {
        id: "s1", projeto_id: "p1", tenant_id: "t1", status: "rascunho", codigo: "SP-001", tipo: "pavimento",
        prof_final_m: "10.00", geom: { type: "Point", coordinates: [-41, -12] }, coord_origem: "latlng",
        origem_dado: "concessao", datum_inferido: false, janela_defeitos: ["FI", "TTC"],
      },
      error: null,
    };
    const r = SONDAGEM_FORM_SCHEMA.parse({
      codigo: "SP-001", tipo: "pavimento", prof_final_m: "10",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
      janela_defeitos: ["TTC", "FI"],
    });
    const out = await updateSondagem("s1", r);
    expect(out.alterado).toBe(false);
  });
});

describe("mensagens das travas de pavimento/testemunho no banco (23514 levantado por função)", () => {
  const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1", status: "rascunho" }, error: null };
  const camada = { prof_de_m: 0, prof_ate_m: 1, descricao: "A", lente: false } as CamadaForm;

  it("texto que o banco levantou por regra de negócio chega ao usuário", async () => {
    h.tabelas.sondagem = pai;
    h.sqlFalha = { code: "23514", message: "O testemunho já usa todas as letras de A a Z." };
    const r = await salvarCamadas("s1", [camada]);
    expect(r).toEqual({ ok: false, error: "O testemunho já usa todas as letras de A a Z." });
  });

  it("violação de CHECK comum (texto do Postgres) continua com a frase genérica", async () => {
    h.tabelas.sondagem = pai;
    h.sqlFalha = { code: "23514", message: 'new row for relation "sondagem_camada" violates check constraint "x"' };
    const r = await salvarCamadas("s1", [camada]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).not.toContain("violates");
  });

  it("23514 com frase em português que NÃO é regra desta funcionalidade não é repassado ao usuário", async () => {
    h.tabelas.sondagem = pai;
    h.sqlFalha = { code: "23514", message: "texto interno qualquer do banco, com detalhe de tabela sondagem_camada" };
    const r = await salvarCamadas("s1", [camada]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).not.toContain("texto interno");
  });

  it.each([
    "O código do testemunho é gerado pelo sistema e não muda.",
    "A letra da peça do testemunho não muda depois de gravada.",
    "Para conferir faltam: via, faixa.",
    "Para marcar como extraído, anexe a foto do testemunho na pista.",
    "Este código de testemunho já foi usado por outro testemunho.",
    "Este código de testemunho foi anulado e não pode ser usado.",
    "Este código de testemunho está reservado para uma etiqueta. Use outro código.",
  ])("regra levantada por esta funcionalidade é repassada: %s", async (msg) => {
    h.tabelas.sondagem = pai;
    h.sqlFalha = { code: "23514", message: msg };
    const r = await salvarCamadas("s1", [camada]);
    expect(r).toEqual({ ok: false, error: msg });
  });
});

describe("salvarCamadas — camadas já gravadas são atualizadas no lugar (remessa do testemunho, 0225)", () => {
  const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 9, id: "s1", status: "rascunho" }, error: null };
  const camada = (de: number, ate: number, extra: Record<string, unknown> = {}) =>
    ({ prof_de_m: de, prof_ate_m: ate, descricao: "Nova", lente: false, ...extra }) as CamadaForm;
  const atual = (id: string, de: string, ate: string, extra: Record<string, unknown> = {}) => ({
    id, prof_de_m: de, prof_ate_m: ate, ensaios: "0", remessas: "0", sufixo: "A", descricao: "Antiga", lente: false, ...extra,
  });

  it("camada que já existe é atualizada (update por id, sem tocar na letra); nada é apagado nem reinserido", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { remessas: "1" })];
    const r = await salvarCamadas("s1", [camada(0, 0.2)]);
    expect(r).toMatchObject({ ok: true, alterado: true });
    expect(h.txCalls).toEqual(["select", "select", "update"]);
    expect(h.bulk).toHaveLength(0);
    expect(h.sets[0].row.descricao).toBe("Nova");
    expect(h.sets[0].cols).not.toContain("sufixo");
    expect(h.sets[0].cols).not.toContain("id");
    expect(h.txSql.at(-1)!.values).toContain("c-1");
  });

  it("camada nova entra por insert, sem letra no comando (o banco dá a próxima); a que existe segue intacta", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { descricao: "Nova" })];
    const r = await salvarCamadas("s1", [camada(0, 0.2), camada(0.2, 0.5)]);
    expect(r.ok).toBe(true);
    expect(h.txCalls).toEqual(["select", "select", "insert"]);
    expect(h.bulk[0].rows).toHaveLength(1);
    expect(h.bulk[0].rows[0].prof_de_m).toBe(0.2);
    expect(h.bulk[0].cols).not.toContain("sufixo");
  });

  it("camada tirada do formulário, sem ensaio nem remessa, é apagada só ela, pelo id", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { descricao: "Nova" }), atual("c-2", "0.20", "0.50")];
    const r = await salvarCamadas("s1", [camada(0, 0.2)]);
    expect(r.ok).toBe(true);
    expect(h.txCalls).toEqual(["select", "select", "delete"]);
    expect(h.txSql.at(-1)!.values).toContain("c-2");
    expect(h.bulk).toHaveLength(0);
  });

  it("camada que já está numa remessa não pode ser removida: frase legível e nada gravado", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { descricao: "Nova" }), atual("c-2", "0.20", "0.50", { remessas: "1" })];
    const r = await salvarCamadas("s1", [camada(0, 0.2)]);
    expect(r).toEqual({ ok: false, error: "Esta camada já está em um envio ao laboratório e não pode ser removida." });
    expect(h.txCalls).toEqual(["select", "select"]);
  });

  it("formulário que traz o id casa por ele, mesmo com o intervalo mudado: atualiza a camada, não remove", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { remessas: "1" })];
    const r = await salvarCamadas("s1", [camada(0, 0.3, { id: "c-1" })]);
    expect(r.ok).toBe(true);
    expect(h.txCalls).toEqual(["select", "select", "update", "insert"]);
    expect(h.sets[0].row.prof_ate_m).toBe(0.3);
  });

  it("camada em envio com a profundidade corrigida guarda o antes, o depois, a letra e quem corrigiu, na mesma transação (0246)", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { remessas: "1", sufixo: "B" })];
    expect((await salvarCamadas("s1", [camada(0, 0.3, { id: "c-1" })])).ok).toBe(true);
    expect(h.txSql.at(-1)!.sql).toContain("insert into public.testemunho_evento");
    expect(h.begin).toBe(1);
    expect(h.bulk.at(-1)!.rows).toEqual([
      { tenant_id: "t1", projeto_id: "p1", sondagem_id: "s1", tipo: "profundidade", camada_id: "c-1", sufixo: "B", de_antes: 0, ate_antes: 0.2, de_depois: 0, ate_depois: 0.3, por: "u1" },
    ]);
  });

  it("camada fora de envio, ou em envio sem mudar a profundidade, não gera histórico", async () => {
    h.tabelas.sondagem = pai;
    h.txSelect = [atual("c-1", "0.00", "0.20", { remessas: "0" })];
    await salvarCamadas("s1", [camada(0, 0.3, { id: "c-1" })]);
    h.txSelect = [atual("c-1", "0.00", "0.20", { remessas: "1" })];
    await salvarCamadas("s1", [camada(0, 0.2, { id: "c-1" })]);
    expect(h.txSql.some((x) => x.sql.includes("testemunho_evento"))).toBe(false);
  });

  it("rede de proteção: 23503 da chave da remessa vira a mesma frase legível", async () => {
    h.tabelas.sondagem = pai;
    h.sqlFalha = {
      code: "23503",
      constraint_name: "testemunho_remessa_item_peca_fk",
      message: 'update or delete on table "sondagem_camada" violates foreign key constraint "testemunho_remessa_item_peca_fk" on table "testemunho_remessa_item"',
    };
    const r = await salvarCamadas("s1", [camada(0, 0.2)]);
    expect(r).toEqual({ ok: false, error: "Esta camada já está em um envio ao laboratório e não pode ser removida." });
  });
});

describe("listUnidades", () => {
  it("lista o catálogo da concessão com hachura, ordem, grupo e cor pelo client RLS", async () => {
    const u = { id: "u1", codigo: "aterro", nome: "Aterro", ordem: 2, grupo: "aterro", cor_hex: "#a0a0a0", hachura: "cruzado" };
    h.tabelas.sondagem_unidade = { data: [u], error: null };
    const r = await listUnidades("p1");
    expect(r).toEqual([u]);
    const cols = h.selects.find((x) => x.tabela === "sondagem_unidade")!.cols.split(",").map((c) => c.trim());
    expect(cols).toEqual(expect.arrayContaining(["id", "codigo", "nome", "ordem", "grupo", "cor_hex", "hachura"]));
    expect(h.eqs).toContainEqual({ tabela: "sondagem_unidade", adm: false, col: "projeto_id", val: "p1" });
  });

  it("erro de leitura vira lista vazia", async () => {
    h.tabelas.sondagem_unidade = { data: null, error: { message: "boom" } };
    expect(await listUnidades("p1")).toEqual([]);
  });
});

describe("listSondagens — filtros (§7)", () => {
  it("período em data_inicio e executora por trecho, sem diferenciar maiúsculas", async () => {
    h.tabelas.sondagem = { data: [], error: null };
    await listSondagens("p1", { dataDe: "2026-03-01", dataAte: "2026-03-31", executora: "geo_bahia%" });
    expect(h.filtros).toEqual(
      expect.arrayContaining([
        { tabela: "sondagem", op: "gte", col: "data_inicio", val: "2026-03-01" },
        { tabela: "sondagem", op: "lte", col: "data_inicio", val: "2026-03-31" },
        // curingas digitados valem como texto, não como padrão
        { tabela: "sondagem", op: "ilike", col: "executora", val: "%geo\\_bahia\\%%" },
      ])
    );
    expect(h.eqs).toContainEqual({ tabela: "sondagem", adm: false, col: "projeto_id", val: "p1" });
  });

  it("origem do dado filtra por igualdade (T-195)", async () => {
    h.tabelas.sondagem = { data: [], error: null };
    await listSondagens("p1", { origemDado: "acervo_dnit" });
    expect(h.eqs).toContainEqual({ tabela: "sondagem", adm: false, col: "origem_dado", val: "acervo_dnit" });
  });

  it("lê todas as páginas até a vazia (servidor com teto de linhas) e devolve ok", async () => {
    h.teto = 2;
    const linhas = Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, codigo: `SP-${i}`, geom: null }));
    h.tabelas.sondagem = { data: linhas, error: null };
    const r = await listSondagens("p1");
    expect(r.ok && r.sondagens.map((s) => s.codigo)).toEqual(["SP-0", "SP-1", "SP-2", "SP-3", "SP-4"]);
    expect(h.ranges.map((x) => x.de)).toEqual([0, 2, 4, 5]);
  });

  it("erro de leitura volta como falha, nunca como lista vazia", async () => {
    h.tabelas.sondagem = { data: null, error: { message: "boom" } };
    const r = await listSondagens("p1");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/Não foi possível carregar/);
  });

  it("sem filtro de data/executora não acrescenta condição", async () => {
    h.tabelas.sondagem = { data: [], error: null };
    await listSondagens("p1", { tipo: "spt" });
    expect(h.filtros.filter((f) => f.col === "data_inicio" || f.col === "executora")).toEqual([]);
  });
});

describe("testemunho — código reservado ou gerado e local no pavimento", () => {
  const form = (extra: Record<string, unknown> = {}) => {
    const r = SONDAGEM_FORM_SCHEMA.safeParse({
      tipo: "testemunho", prof_final_m: "0,3",
      posicao: { modo: "latlng", lat: "-12", lng: "-41" },
      ...extra,
    });
    if (!r.success) throw new Error(JSON.stringify(r.error.issues));
    return r.data;
  };
  const tenant = () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
  };
  const insSondagem = () => h.inserts.find((i) => i.tabela === "sondagem")!.linhas as Record<string, unknown>;
  const patchPai = () => h.updates.find((u) => u.tabela === "sondagem" && "tipo" in u.patch)!.patch;

  it("sem código: não manda o campo (o banco gera) e devolve o código que o banco gravou", async () => {
    tenant();
    h.tabelas.sondagem = { data: { id: "s1", codigo: "CP-0012" }, error: null };
    const r = await createSondagem("p1", form({ codigo: "" }));
    expect(r).toMatchObject({ id: "s1", codigo: "CP-0012" });
    expect("codigo" in insSondagem()).toBe(false);
    expect(h.selects.find((s) => s.tabela === "sondagem")!.cols).toContain("codigo");
  });

  it("com código reservado: manda o código escolhido", async () => {
    tenant();
    h.tabelas.sondagem = { data: { id: "s1", codigo: "CP-0007" }, error: null };
    const r = await createSondagem("p1", form({ codigo: "CP-0007" }));
    expect(insSondagem().codigo).toBe("CP-0007");
    expect(r.codigo).toBe("CP-0007");
  });

  it("código já usado: a regra do banco chega à tela com a frase do banco", async () => {
    tenant();
    const msg = "Este código de testemunho já está em uso por outro furo.";
    h.tabelas.sondagem = { data: null, error: { message: msg, code: "23514" } };
    const r = await createSondagem("p1", form({ codigo: "CP-0007" }));
    expect(r.error).toBe(msg);
  });

  it("local no pavimento informado vai no insert", async () => {
    tenant();
    h.tabelas.sondagem = { data: { id: "s1", codigo: "CP-0001" }, error: null };
    await createSondagem(
      "p1",
      form({ pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente" })
    );
    expect(insSondagem()).toMatchObject({
      pav_pista: "principal", pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente",
    });
  });

  it("editar furo que já tem local e janela sem enviar esses campos NÃO os apaga", async () => {
    h.tabelas.sondagem = {
      data: { id: "s1", projeto_id: "p1", status: "rascunho", tipo: "pavimento", pav_faixa: "faixa_1", janela_comprimento_cm: 50 },
      error: null,
    };
    const r = await updateSondagem("s1", form({ tipo: "pavimento", codigo: "PV-1" }));
    expect(r.ok).toBe(true);
    const p = patchPai();
    for (const k of ["pav_pista", "pav_tipo_pista", "pav_faixa", "pav_sentido", "janela_comprimento_cm", "janela_largura_cm", "janela_defeitos"]) {
      expect(k in p).toBe(false);
    }
  });

  describe("corrigir a profundidade de camadas já gravadas", () => {
    const pai = { data: { tenant_id: "t1", projeto_id: "p1", prof_final_m: 0.3, id: "s1" }, error: null };
    const atual = (id: string, de: string, ate: string) => ({ id, prof_de_m: de, prof_ate_m: ate, ensaios: "0", remessas: "1", sufixo: "A" });
    const camada = (id: string, de: number, ate: number): CamadaForm => ({ id, prof_de_m: de, prof_ate_m: ate, descricao: "CBUQ", lente: false });

    it("mantém o id (e a letra) mesmo com o intervalo mudado, sem apagar nem reinserir", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [atual("c-1", "0.00", "0.10"), atual("c-2", "0.10", "0.30")];
      const r = await salvarCamadas("s1", [camada("c-1", 0, 0.12), camada("c-2", 0.12, 0.3)]);
      expect(r.ok).toBe(true);
      expect(h.txCalls).not.toContain("delete");
      expect(h.txSql.some((q) => q.sql.includes("insert into public.sondagem_camada"))).toBe(false);
      const ids = h.txSql.filter((q) => q.sql.startsWith("update")).flatMap((q) => q.values);
      expect(ids).toEqual(expect.arrayContaining(["c-1", "c-2"]));
    });

    it("encolhe antes de esticar: a divisa que anda não deixa duas camadas sobrepostas no meio do caminho", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [atual("c-1", "0.00", "0.10"), atual("c-2", "0.10", "0.30")];
      await salvarCamadas("s1", [camada("c-1", 0, 0.12), camada("c-2", 0.12, 0.3)]);
      // c-2 encolhe (0,12–0,30, que não encosta em c-1) antes de c-1 esticar.
      expect(h.sets.map((s) => [s.row.prof_de_m, s.row.prof_ate_m])).toEqual([[0.12, 0.3], [0, 0.12]]);
    });

    it("camadas trocadas de lugar: uma sai para um lugar provisório, abaixo de todas, e volta", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [atual("c-1", "0.00", "0.10"), atual("c-2", "0.10", "0.20")];
      const r = await salvarCamadas("s1", [camada("c-1", 0.1, 0.2), camada("c-2", 0, 0.1)]);
      expect(r.ok).toBe(true);
      expect(h.sets).toHaveLength(3);
      expect(h.sets[0].cols).toEqual(["prof_de_m", "prof_ate_m"]);
      expect(Number(h.sets[0].row.prof_de_m)).toBeGreaterThan(0.2);
      expect(h.sets.slice(1).map((s) => Number(s.row.prof_de_m)).sort()).toEqual([0, 0.1]);
    });

    it("devolve o id de cada camada na ordem do formulário, inclusive o da nova", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [atual("c-1", "0.00", "0.10")];
      const nova: CamadaForm = { prof_de_m: 0.1, prof_ate_m: 0.3, descricao: "Brita", lente: false };
      const r = await salvarCamadas("s1", [nova, camada("c-1", 0, 0.1)]);
      expect(r.camadaIds).toEqual([h.bulk[0].rows[0].id, "c-1"]);
    });

    it("lista igual à gravada também devolve os ids (formulário que ainda não os conhecia)", async () => {
      h.tabelas.sondagem = pai;
      h.txSelect = [{ ...atual("c-1", "0.00", "0.10"), descricao: "CBUQ", lente: false }];
      const r = await salvarCamadas("s1", [{ prof_de_m: 0, prof_ate_m: 0.1, descricao: "CBUQ", lente: false }]);
      expect(r).toMatchObject({ ok: true, alterado: false, camadaIds: ["c-1"] });
    });
  });

  it("código reservado recusado pelo banco: o erro vai para o campo do código", async () => {
    tenant();
    const msg = "Este código de testemunho já foi usado por outro testemunho.";
    h.tabelas.sondagem = { data: null, error: { code: "23514", message: msg } };
    expect(await createSondagem("p1", form({ codigo: "CP-0002" }))).toMatchObject({ error: msg, campo: "codigo" });
  });

  it("editar testemunho não manda código vazio (a coluna é obrigatória)", async () => {
    h.tabelas.sondagem = { data: { id: "s1", projeto_id: "p1", status: "rascunho", tipo: "testemunho", codigo: "CP-0001" }, error: null };
    h.tabelas.testemunho_dado = { data: null, count: 0, error: null };
    await updateSondagem("s1", form({ codigo: "" }));
    expect("codigo" in patchPai()).toBe(false);
  });
});

describe("lado do furo por coordenada", () => {
  const latlng = { modo: "latlng" as const, lat: -12, lng: -41 };
  const eixo = (lado: string, rodovia = "BR-116/BA") => () => [{ rodovia, km: 10, distancia_eixo_m: 5, lado }];

  it("km digitado junto da coordenada mantém o lado calculado, só na mesma rodovia", async () => {
    h.rpc.sondagem_ponto_por_km = () => pt(-41, -12);
    h.rpc.sondagem_km_por_ponto = eixo("LE");
    expect(await resolverPosicao("p1", { ...latlng, rodovia: "BR-116/BA", km: 10 })).toMatchObject({ km_origem: "informado", lado_projetado: "LE" });
    h.rpc.sondagem_km_por_ponto = eixo("LE", "BR-324/BA");
    expect(await resolverPosicao("p1", { ...latlng, rodovia: "BR-116/BA", km: 10 })).toMatchObject({ km_origem: "informado", lado_projetado: null });
  });

  it("com km digitado, o lado calculado só é gravado na janela e no testemunho", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    h.tabelas.sondagem = { data: { id: "s1" }, error: null };
    h.rpc.sondagem_ponto_por_km = () => pt(-41, -12);
    h.rpc.sondagem_km_por_ponto = eixo("LE");
    const posicao = { modo: "latlng", lat: "-12", lng: "-41", rodovia: "BR-116/BA", km: "10" };
    for (const tipo of ["pavimento", "spt"]) await createSondagem("p1", SONDAGEM_FORM_SCHEMA.parse({ codigo: "F-01", tipo, prof_final_m: "1", posicao }));
    expect(h.inserts.filter((i) => i.tabela === "sondagem").map((i) => (i.linhas as unknown as { lado: string | null }).lado)).toEqual(["LE", null]);
  });

  it("o lado digitado vale sobre o calculado, com aviso quando os dois são opostos", async () => {
    h.tabelas.app_user = { data: { tenant_id: "t1" }, error: null };
    h.tabelas.sondagem = { data: { id: "s1" }, error: null };
    h.rpc.sondagem_km_por_ponto = eixo("LE");
    const form = SONDAGEM_FORM_SCHEMA.parse({ codigo: "PP-01", tipo: "pavimento", prof_final_m: "1", posicao: { modo: "latlng", lat: "-12", lng: "-41", lado: "LD" } });
    const r = await createSondagem("p1", form);
    expect(h.inserts.find((i) => i.tabela === "sondagem")!.linhas).toMatchObject({ lado: "LD" });
    expect(r.avisos.join(" ")).toMatch(/lado informado \(LD\).*coordenada \(LE\)/i);
  });
});

describe("conferirSondagem da janela", () => {
  const JANELA = {
    id: "s1", tipo: "pavimento", prof_final_m: "0.5", rodovia: "BR-999/BA", km: "20.05", lado: "LD", pav_pista: "principal", pav_tipo_pista: "dupla",
    pav_faixa: "faixa_1", pav_sentido: "crescente", janela_comprimento_cm: 60, janela_largura_cm: 40, janela_defeitos: ["P"],
  };
  beforeEach(() => {
    h.tabelas.sondagem_camada = { data: [{ prof_de_m: "0", prof_ate_m: "0.5" }], error: null };
  });

  it("sem foto não confere e não grava; com foto confere", async () => {
    h.tabelas.sondagem = { data: JANELA, error: null };
    h.tabelas.sondagem_anexo = { data: [{ tipo: "boletim_pdf" }], error: null };
    expect(await conferirSondagem("s1")).toEqual({ ok: false, motivos: ["Anexe uma foto da janela."] });
    expect(h.updates).toEqual([]);
    h.tabelas.sondagem_anexo = { data: [{ tipo: "boletim_pdf" }, { tipo: "foto" }], error: null };
    expect(await conferirSondagem("s1")).toEqual({ ok: true });
    expect(h.updates).toEqual([{ tabela: "sondagem", patch: { status: "conferida" } }]);
  });

  it("furo de outro tipo segue só com o PDF e as camadas", async () => {
    h.tabelas.sondagem = { data: { id: "s1", tipo: "spt", prof_final_m: "0.5" }, error: null };
    h.tabelas.sondagem_anexo = { data: [{ tipo: "boletim_pdf" }], error: null };
    expect(await conferirSondagem("s1")).toEqual({ ok: true });
  });
});
