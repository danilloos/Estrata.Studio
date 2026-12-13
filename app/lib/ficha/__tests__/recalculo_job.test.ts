import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, any>;
let tabela: Row[] = [];
let usuarios: Row[] = [];
let erroNext: { code: string; message: string } | null = null;
let falhaUpdate: ((patch: Row) => boolean) | null = null;
let ctx: { userId: string; tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean } | null;
const conexoes: string[] = [];
const rpcs: { fn: string; args: Row }[] = [];
let rpcErro: { code: string; message: string } | null = null;
let rpcAntes: (() => void) | null = null;
let seq = 0;

/** Espelho em TS de `public.recalculo_job_marcar_rodando` (0121; DECISÃO-50) — o banco real é testado em db/tests (C325–C331). */
function marcarRodandoFake(id: string): boolean {
  const j = tabela.find((r) => r.id === id);
  if (!j || j.status !== "pendente") return false;
  const rodando = tabela.filter((r) => r.tenant_id === j.tenant_id && r.status === "rodando");
  const bloqueia = j.obra_id == null ? rodando.length > 0 : rodando.some((r) => r.obra_id == null || r.obra_id === j.obra_id);
  if (bloqueia) return false;
  Object.assign(j, { status: "rodando", iniciado_em: new Date().toISOString(), vivo_em: new Date().toISOString() });
  return true;
}

function fake(origem: string) {
  return {
    rpc: async (fn: string, args: Row) => {
      conexoes.push(origem);
      rpcs.push({ fn, args });
      if (rpcAntes) {
        const f = rpcAntes;
        rpcAntes = null;
        f();
      }
      if (rpcErro) return { data: null, error: rpcErro };
      return { data: marcarRodandoFake(args.p_job), error: null };
    },
    from: (_t: string) => {
      conexoes.push(origem);
      let op: "select" | "insert" | "update" = "select";
      let patch: Row = {};
      let novo: Row | null = null;
      const fil: ((r: Row) => boolean)[] = [];
      let ord: { c: string; asc: boolean } | null = null;
      let lim: number | null = null;
      let modo: "many" | "single" | "maybe" = "many";
      const b: any = {
        select: () => b,
        insert: (r: Row) => ((op = "insert"), (novo = r), b),
        update: (p: Row) => ((op = "update"), (patch = p), b),
        eq: (c: string, v: unknown) => (fil.push((r) => r[c] === v), b),
        in: (c: string, v: unknown[]) => (fil.push((r) => v.includes(r[c])), b),
        is: (c: string, v: unknown) => (fil.push((r) => r[c] === v), b),
        order: (c: string, o?: { ascending?: boolean }) => ((ord = { c, asc: o?.ascending !== false }), b),
        limit: (n: number) => ((lim = n), b),
        single: () => ((modo = "single"), b),
        maybeSingle: () => ((modo = "maybe"), b),
        then: (res: any, rej: any) => {
          if (erroNext) {
            const e = erroNext;
            erroNext = null;
            return Promise.resolve({ data: null, error: e }).then(res, rej);
          }
          if (op === "update" && falhaUpdate?.(patch)) {
            return Promise.resolve({ data: null, error: { code: "XX000", message: "update falhou" } }).then(res, rej);
          }
          let rows: Row[];
          if (_t === "app_user") {
            rows = usuarios.filter((r) => fil.every((f) => f(r)));
          } else if (op === "insert") {
            const r = { id: `job-${++seq}`, status: "pendente", recalculadas: 0, falhas: 0, erro: null, ...novo };
            tabela.push(r);
            rows = [r];
          } else {
            // Simula a RLS: a conexão do usuário só enxerga o próprio tenant; a do dono vê tudo.
            rows = tabela.filter((r) => fil.every((f) => f(r)) && (origem !== "usuario" || r.tenant_id === ctx?.tenantId));
            if (op === "update") rows.forEach((r) => Object.assign(r, patch));
            if (ord) rows = [...rows].sort((a, z) => (a[ord!.c] < z[ord!.c] ? -1 : 1) * (ord!.asc ? 1 : -1));
            if (lim !== null) rows = rows.slice(0, lim);
          }
          const data = modo === "many" ? rows : (rows[0] ?? null);
          return Promise.resolve({ data, error: null }).then(res, rej);
        },
      };
      return b;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => fake("usuario") }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => fake("dono") }));
const recalcMock = vi.fn();
const emailMock = vi.fn();
vi.mock("@/lib/ficha/recalculo", () => ({ recalcularFichasAbertas: (a: unknown) => recalcMock(a) }));
vi.mock("@/lib/notifications/templates", () => ({ notificarRecalculoConcluido: (a: unknown) => emailMock(a) }));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => ctx,
  podeAdministrar: (c: any) => Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));

import {
  RECALCULO_JOB_STATUS,
  RECALCULO_JOB_TIMEOUT_MIN,
  criarJobRecalculo,
  jobsPendentesProntos,
  filaPendenteDoUsuario,
  registrarBatimento,
  marcarRodando,
  concluirJob,
  falharJob,
  listarJobsRecentes,
  processarFilaRecalculo,
} from "../recalculo_job";

const T = "tenant-a";
const OBRA = "obra-1";

beforeEach(() => {
  tabela = [];
  usuarios = [{ id: "u1", email: "ana@x.com" }];
  recalcMock.mockReset().mockResolvedValue({ recalculadas: 3, falhas: 1 });
  emailMock.mockReset().mockResolvedValue(undefined);
  erroNext = null;
  falhaUpdate = null;
  conexoes.length = 0;
  rpcs.length = 0;
  rpcErro = null;
  rpcAntes = null;
  seq = 0;
  ctx = { userId: "u1", tenantId: T, isTenantAdmin: true, isPlatformAdmin: false };
});

describe("constantes", () => {
  it("status e timeout", () => {
    expect([...RECALCULO_JOB_STATUS]).toEqual(["pendente", "rodando", "concluido", "falhou", "interrompido"]);
    expect(RECALCULO_JOB_TIMEOUT_MIN).toBe(15);
  });
});

describe("criarJobRecalculo", () => {
  it("cria pendente pela conexão do usuário com tenant e solicitante", async () => {
    const r = await criarJobRecalculo({ obraId: OBRA, tipo: "meta_gc" });
    expect(r).toMatchObject({ ok: true });
    expect(tabela).toHaveLength(1);
    expect(tabela[0]).toMatchObject({ tenant_id: T, obra_id: OBRA, tipo: "meta_gc", solicitado_por: "u1", status: "pendente" });
    expect(conexoes).not.toContain("dono");
  });

  it("escopo cliente = obra_id null", async () => {
    await criarJobRecalculo({ obraId: null, tipo: "meta_gc" });
    expect(tabela[0].obra_id).toBeNull();
  });

  it("recusa quem não administra, sem tocar no banco", async () => {
    ctx = { userId: "u1", tenantId: T, isTenantAdmin: false, isPlatformAdmin: false };
    const r = await criarJobRecalculo({ obraId: OBRA, tipo: "meta_gc" });
    expect(r).toMatchObject({ ok: false });
    expect(tabela).toHaveLength(0);
  });

  it("erro de RLS vira frase, não texto cru", async () => {
    erroNext = { code: "42501", message: "new row violates row-level security policy" };
    const r = await criarJobRecalculo({ obraId: OBRA, tipo: "meta_gc" });
    expect(r).toMatchObject({ ok: false });
    expect((r as { erro: string }).erro).not.toMatch(/row-level/);
  });
});

describe("jobsPendentesProntos (DECISÃO-50: só do solicitante, só o que pode rodar agora)", () => {
  const minutosAtras = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const ids = async () => (await jobsPendentesProntos(T, "u1")).map((j) => j.id);
  const OBRA2 = "obra-2";

  it("devolve os pendentes do cliente do mais antigo ao mais novo, de qualquer escopo", async () => {
    tabela.push(
      { id: "b", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" },
      { id: "a", tenant_id: T, obra_id: null, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-01" },
      { id: "x", tenant_id: "tenant-b", obra_id: null, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-00" }
    );
    expect(await ids()).toEqual(["a", "b"]);
    expect(conexoes.every((c) => c === "dono")).toBe(true);
  });

  it("rodando de OUTRA obra não bloqueia o pendente desta obra", async () => {
    tabela.push(
      { id: "r", tenant_id: T, obra_id: OBRA2, status: "rodando", iniciado_em: minutosAtras(1), criado_em: "2026-01-01" },
      { id: "p", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await ids()).toEqual(["p"]);
  });

  it("rodando de escopo cliente bloqueia os de obra", async () => {
    tabela.push(
      { id: "r", tenant_id: T, obra_id: null, status: "rodando", iniciado_em: minutosAtras(1), criado_em: "2026-01-01" },
      { id: "p", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await ids()).toEqual([]);
  });

  it("qualquer rodando no tenant bloqueia o de escopo cliente", async () => {
    tabela.push(
      { id: "r", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(1), criado_em: "2026-01-01" },
      { id: "p", tenant_id: T, obra_id: null, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await ids()).toEqual([]);
  });

  it("rodando na MESMA obra bloqueia; rodando em outro tenant não", async () => {
    tabela.push(
      { id: "r", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(1), criado_em: "2026-01-01" },
      { id: "rb", tenant_id: "tenant-b", obra_id: null, status: "rodando", iniciado_em: minutosAtras(1), criado_em: "2026-01-01" },
      { id: "p", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" },
      { id: "q", tenant_id: T, obra_id: OBRA2, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-03" }
    );
    expect(await ids()).toEqual(["q"]);
  });

  it("só devolve job do solicitante informado", async () => {
    tabela.push(
      { id: "alheio", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u2", criado_em: "2026-01-01" },
      { id: "meu", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await ids()).toEqual(["meu"]);
    expect(await jobsPendentesProntos(T, "u3")).toEqual([]);
  });

  it("rodando travado vira interrompido e libera o pendente atrás dele (fila nunca presa)", async () => {
    tabela.push(
      { id: "morto", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(RECALCULO_JOB_TIMEOUT_MIN + 5), criado_em: "2026-01-01" },
      { id: "b", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await ids()).toEqual(["b"]);
    expect(tabela.find((r) => r.id === "morto")?.status).toBe("interrompido");
  });

  it("rodando velho mas com batimento recente continua vivo", async () => {
    tabela.push(
      { id: "longo", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(40), vivo_em: minutosAtras(1), criado_em: "2026-01-01" },
      { id: "b", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await ids()).toEqual([]);
    expect(tabela.find((r) => r.id === "longo")?.status).toBe("rodando");
  });
});

describe("precisaDisparo (fila presa, DECISÃO-49 d)", () => {
  it("há pendente do usuário e nenhum rodando vivo: devolve tenant e usuário", async () => {
    tabela.push({ id: "p", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" });
    expect(await filaPendenteDoUsuario()).toEqual({ tenantId: T, userId: "u1" });
  });
  it("rodando vivo que bloqueia o pendente: null", async () => {
    tabela.push(
      { id: "r", tenant_id: T, obra_id: null, status: "rodando", iniciado_em: new Date().toISOString() },
      { id: "p", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" }
    );
    expect(await filaPendenteDoUsuario()).toBeNull();
  });
  it("sem pendente ou sem permissão: null", async () => {
    expect(await filaPendenteDoUsuario()).toBeNull();
    tabela.push({ id: "p", tenant_id: T, obra_id: OBRA, status: "pendente", solicitado_por: "u1", criado_em: "2026-01-02" });
    ctx = { userId: "u1", tenantId: T, isTenantAdmin: false, isPlatformAdmin: false };
    expect(await filaPendenteDoUsuario()).toBeNull();
  });
});

describe("transições (conexão do dono)", () => {
  beforeEach(() => {
    tabela.push({ id: "j", tenant_id: T, obra_id: OBRA, status: "pendente", recalculadas: 0, falhas: 0 });
  });

  it("marcarRodando chama a função do banco pela conexão do dono e devolve o booleano", async () => {
    expect(await marcarRodando("j")).toBe(true);
    expect(rpcs).toEqual([{ fn: "recalculo_job_marcar_rodando", args: { p_job: "j" } }]);
    expect(tabela[0].status).toBe("rodando");
    expect(conexoes).toEqual(["dono"]);
  });

  it("marcarRodando devolve false quando a função recusa (trava de cliente/obra)", async () => {
    tabela.push({ id: "k", tenant_id: T, obra_id: null, status: "rodando", iniciado_em: new Date().toISOString() });
    expect(await marcarRodando("j")).toBe(false);
    expect(tabela[0].status).toBe("pendente");
  });

  it("marcarRodando devolve false se a chamada ao banco falhar", async () => {
    rpcErro = { code: "XX000", message: "boom" };
    expect(await marcarRodando("j")).toBe(false);
    expect(tabela[0].status).toBe("pendente");
  });

  it("concluirJob grava contagens e concluido_em", async () => {
    tabela[0].status = "rodando";
    await concluirJob("j", { recalculadas: 7, falhas: 2 });
    expect(tabela[0]).toMatchObject({ status: "concluido", recalculadas: 7, falhas: 2 });
    expect(typeof tabela[0].concluido_em).toBe("string");
    expect(conexoes).toEqual(["dono"]);
  });

  it("marcarRodando grava o primeiro batimento", async () => {
    await marcarRodando("j");
    expect(typeof tabela[0].vivo_em).toBe("string");
  });

  it("concluirJob e falharJob só escrevem sobre rodando (não sobrescrevem interrompido)", async () => {
    tabela[0].status = "interrompido";
    await concluirJob("j", { recalculadas: 7, falhas: 2 });
    expect(tabela[0].status).toBe("interrompido");
    await falharJob("j", "boom");
    expect(tabela[0].status).toBe("interrompido");
  });

  it("registrarBatimento grava vivo_em e total só em job rodando", async () => {
    tabela[0].status = "rodando";
    await registrarBatimento("j", 42);
    expect(tabela[0].total).toBe(42);
    expect(typeof tabela[0].vivo_em).toBe("string");
    tabela[0].status = "interrompido";
    await registrarBatimento("j", 7);
    expect(tabela[0].total).toBe(42);
  });

  it("falharJob grava erro e concluido_em", async () => {
    tabela[0].status = "rodando";
    await falharJob("j", "boom");
    expect(tabela[0]).toMatchObject({ status: "falhou", erro: "boom" });
    expect(typeof tabela[0].concluido_em).toBe("string");
  });
});

describe("listarJobsRecentes", () => {
  const minutosAtras = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

  it("marca interrompido o rodando mais velho que o timeout, antes de devolver", async () => {
    tabela.push(
      { id: "velho", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(RECALCULO_JOB_TIMEOUT_MIN + 1), criado_em: "2026-01-01" },
      { id: "novo", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(1), criado_em: "2026-01-02" }
    );
    const lista = await listarJobsRecentes(OBRA);
    const porId = Object.fromEntries(lista.map((j) => [j.id, j.status]));
    expect(porId).toEqual({ velho: "interrompido", novo: "rodando" });
    expect(tabela.find((r) => r.id === "velho")?.status).toBe("interrompido");
    expect(tabela.find((r) => r.id === "velho")?.concluido_em).toBeTruthy();
  });

  it("rodando com batimento recente não é marcado, mesmo iniciado há muito tempo", async () => {
    tabela.push({ id: "longo", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(60), vivo_em: minutosAtras(2), criado_em: "2026-01-01" });
    await listarJobsRecentes(OBRA);
    expect(tabela[0].status).toBe("rodando");
  });

  it("não marca job travado de outro tenant (a leitura dos travados respeita a RLS)", async () => {
    tabela.push(
      { id: "meu", tenant_id: T, obra_id: OBRA, status: "rodando", iniciado_em: minutosAtras(RECALCULO_JOB_TIMEOUT_MIN + 5), criado_em: "2026-01-01" },
      { id: "alheio", tenant_id: "tenant-b", obra_id: "obra-b", status: "rodando", iniciado_em: minutosAtras(RECALCULO_JOB_TIMEOUT_MIN + 5), criado_em: "2026-01-01" }
    );
    await listarJobsRecentes(OBRA);
    expect(tabela.find((r) => r.id === "meu")?.status).toBe("interrompido");
    expect(tabela.find((r) => r.id === "alheio")?.status).toBe("rodando");
  });

  it("filtra pelo escopo e ordena do mais novo para o mais antigo", async () => {
    tabela.push(
      { id: "x", tenant_id: T, obra_id: OBRA, status: "concluido", criado_em: "2026-01-01" },
      { id: "y", tenant_id: T, obra_id: OBRA, status: "concluido", criado_em: "2026-01-03" },
      { id: "z", tenant_id: T, obra_id: null, status: "concluido", criado_em: "2026-01-02" }
    );
    expect((await listarJobsRecentes(OBRA)).map((j) => j.id)).toEqual(["y", "x"]);
    expect((await listarJobsRecentes(null)).map((j) => j.id)).toEqual(["z"]);
  });
});

describe("processarFilaRecalculo (S2.5.2 + DECISÃO-49)", () => {
  const job = (o: Row) => ({
    id: `j${++seq}`, tenant_id: T, obra_id: OBRA, tipo: "meta_gc", status: "pendente", recalculadas: 0, falhas: 0,
    erro: null, solicitado_por: "u1", criado_em: `2026-11-30T10:0${seq}:00Z`, iniciado_em: null, concluido_em: null, ...o,
  });

  it("roda o pendente, grava contagens e envia o e-mail a quem pediu", async () => {
    tabela.push(job({}));
    await processarFilaRecalculo(T, "u1");
    expect(recalcMock).toHaveBeenCalledWith(expect.objectContaining({ obraId: OBRA, tipo: "meta_gc" }));
    expect(tabela[0]).toMatchObject({ status: "concluido", recalculadas: 3, falhas: 1 });
    expect(emailMock).toHaveBeenCalledWith(
      expect.objectContaining({ para: "ana@x.com", tipo: "meta_gc", recalculadas: 3, falhas: 1, status: "concluido" })
    );
  });

  it("processa a fila em ordem, um de cada vez", async () => {
    tabela.push(job({ tipo: "meta_gc" }), job({ tipo: "dui_rrt" }));
    await processarFilaRecalculo(T, "u1");
    expect(recalcMock.mock.calls.map((c) => c[0].tipo)).toEqual(["meta_gc", "dui_rrt"]);
    expect(tabela.every((j) => j.status === "concluido")).toBe(true);
  });

  it("não fica preso atrás de pendente de outra obra que não pode rodar: pula e roda o seguinte", async () => {
    tabela.push(
      job({ status: "rodando", obra_id: "obra-9", solicitado_por: "u2", iniciado_em: new Date().toISOString() }),
      job({ obra_id: "obra-9" }), // mais antigo, mas a obra-9 já roda
      job({ obra_id: OBRA })
    );
    await processarFilaRecalculo(T, "u1");
    expect(recalcMock).toHaveBeenCalledTimes(1);
    expect(recalcMock).toHaveBeenCalledWith(expect.objectContaining({ obraId: OBRA }));
    expect(tabela[1].status).toBe("pendente");
    expect(tabela[2].status).toBe("concluido");
  });

  it("obras diferentes do mesmo cliente: quem perde a corrida em marcarRodando segue para o próximo", async () => {
    tabela.push(job({ obra_id: OBRA }), job({ obra_id: "obra-2" }));
    // outro processador pega o primeiro entre a leitura e a marcação
    const original = tabela[0];
    rpcAntes = () => Object.assign(original, { status: "rodando", iniciado_em: new Date().toISOString() });
    await processarFilaRecalculo(T, "u1");
    expect(recalcMock).toHaveBeenCalledTimes(1);
    expect(recalcMock).toHaveBeenCalledWith(expect.objectContaining({ obraId: "obra-2" }));
  });

  it("já há rodando vivo no cliente (outro escopo): não faz nada", async () => {
    tabela.push(job({ status: "rodando", obra_id: null, iniciado_em: new Date().toISOString() }), job({}));
    await processarFilaRecalculo(T, "u1");
    expect(recalcMock).not.toHaveBeenCalled();
    expect(tabela[1].status).toBe("pendente");
  });

  it("fila presa: rodando morto é interrompido e o pendente atrás dele roda", async () => {
    const velho = new Date(Date.now() - (RECALCULO_JOB_TIMEOUT_MIN + 5) * 60_000).toISOString();
    tabela.push(job({ status: "rodando", iniciado_em: velho }), job({}));
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0].status).toBe("interrompido");
    expect(tabela[1].status).toBe("concluido");
  });

  it("só processa jobs de quem disparou; os de outros ficam pendentes", async () => {
    tabela.push(job({ solicitado_por: "u2" }), job({ solicitado_por: "u1" }));
    await processarFilaRecalculo(T, "u1");
    expect(recalcMock).toHaveBeenCalledTimes(1);
    expect(tabela[0].status).toBe("pendente");
    expect(tabela[1].status).toBe("concluido");
  });

  it("grava total e batimento a partir do progresso do recálculo", async () => {
    tabela.push(job({}));
    recalcMock.mockImplementationOnce(async (a: { aoProgresso: (f: number, t: number) => Promise<void> }) => {
      await a.aoProgresso(0, 12);
      expect(tabela[0]).toMatchObject({ status: "rodando", total: 12 });
      expect(typeof tabela[0].vivo_em).toBe("string");
      return { recalculadas: 1, falhas: 0 };
    });
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0].status).toBe("concluido");
  });

  it("falha do recálculo grava falhou com a mensagem, avisa por e-mail com o erro e segue a fila", async () => {
    tabela.push(job({}), job({ tipo: "dui_rrt" }));
    recalcMock.mockRejectedValueOnce(new Error("boom"));
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0]).toMatchObject({ status: "falhou", erro: "boom" });
    expect(tabela[1].status).toBe("concluido");
    expect(emailMock.mock.calls[0][0]).toMatchObject({ status: "falhou", erro: "boom" });
  });

  it("falha no e-mail não muda o status do job", async () => {
    tabela.push(job({}));
    emailMock.mockRejectedValue(new Error("resend fora"));
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0].status).toBe("concluido");
  });

  it("erro ao gravar concluido não vira falhou nem e-mail de falha: o recálculo terminou", async () => {
    tabela.push(job({}));
    falhaUpdate = (p) => p.status === "concluido";
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0].status).not.toBe("falhou");
    expect(emailMock).toHaveBeenCalledTimes(1);
    expect(emailMock.mock.calls[0][0]).toMatchObject({ status: "concluido", recalculadas: 3 });
  });

  it("erro ao gravar falhou não derruba o laço; o job sem batimento é interrompido depois e a fila segue", async () => {
    tabela.push(job({}), job({ tipo: "dui_rrt" }));
    recalcMock.mockRejectedValueOnce(new Error("boom"));
    falhaUpdate = (p) => p.status === "falhou";
    await expect(processarFilaRecalculo(T, "u1")).resolves.toBeUndefined();
    expect(emailMock.mock.calls[0][0]).toMatchObject({ status: "falhou", erro: "boom" });
    expect(tabela[0].status).toBe("rodando");
    // sem batimento por mais que o timeout: a próxima passada (tela ou action) libera e roda o seguinte
    tabela[0].vivo_em = new Date(Date.now() - (RECALCULO_JOB_TIMEOUT_MIN + 1) * 60_000).toISOString();
    falhaUpdate = null;
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0].status).toBe("interrompido");
    expect(tabela[1].status).toBe("concluido");
  });

  it("sem e-mail do solicitante: conclui sem enviar", async () => {
    usuarios = [];
    tabela.push(job({}));
    await processarFilaRecalculo(T, "u1");
    expect(tabela[0].status).toBe("concluido");
    expect(emailMock).not.toHaveBeenCalled();
  });
});
